import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { dataValida, deColunaDate, instanteNoFuso, paraColunaDate } from '../common/datas.js';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { mensagem } from '../common/mensagens.js';
import { opcao, opcional, textoObrigatorio, validar } from '../common/validacao.js';
import { PrismaService } from '../database/prisma.service.js';
import type { prioridade_os } from '../generated/prisma/enums.js';
import { OrdensServicoRepositorio } from '../ordens-servico/ordens-servico.repositorio.js';
import { AgendamentoRepositorio, DadosVisita } from './agendamento.repositorio.js';

const ID = /^[1-9][0-9]{0,17}$/;
const NUMERO_OS = /^OS-\d{4}-\d{4,7}$/;
const HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
export const PRIORIDADES = ['BAIXA', 'MEDIA', 'ALTA'] as const;
const ROTULO_PRIORIDADE: Record<prioridade_os, string> = { BAIXA: 'Baixa', MEDIA: 'Média', ALTA: 'Alta' };
/** Coluna historico_status.motivo_ou_observacoes (VARCHAR 500). */
const LIMITE_HISTORICO = 500;

/** Campos da Tabela 59. Ausentes ou em formato inválido: MSGE-01. */
const camposVisita = {
  tecnicoId: z
    .union([z.string(), z.number()], { error: 'MSGE-01' })
    .transform(String)
    .refine((valor) => ID.test(valor), 'MSGE-01')
    .transform((valor) => BigInt(valor)),
  dataVisita: z.string({ error: 'MSGE-01' }).refine(dataValida, 'MSGE-01'),
  horarioVisita: z.string({ error: 'MSGE-01' }).regex(HORARIO, 'MSGE-01'),
  // Obrigatória (decisão do responsável, 29/11/2026; a Tabela 59 marcava "Não").
  prioridade: z.preprocess((valor) => (valor === '' || valor === null ? undefined : valor), opcao(PRIORIDADES)),
  observacoes: opcional(z.string().trim().max(500, 'MSGE-30')),
};

const schemaAgendamento = z.object(camposVisita);
// O motivo é limitado para que motivo + valores anteriores caibam no histórico sem truncar.
const schemaReagendamento = z.object({ ...camposVisita, motivo: textoObrigatorio(300) });

type DadosAgendamento = z.output<typeof schemaAgendamento>;

function visita(dados: DadosAgendamento): DadosVisita {
  return {
    tecnico_id: dados.tecnicoId,
    data_visita: paraColunaDate(dados.dataVisita),
    // Coluna TIME: só a hora importa; a data fixa evita conversão de fuso.
    horario_visita: new Date(`1970-01-01T${dados.horarioVisita}:00Z`),
    observacoes: dados.observacoes || null,
  };
}

function formatarData(data: Date): string {
  const [ano, mes, dia] = deColunaDate(data).split('-');
  return `${dia}/${mes}/${ano}`;
}

const origemInvalida = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-15');

/**
 * RF-05 / UC-13: agendar OS Aberta (Aberta → Agendada) e reagendar a mesma
 * visita enquanto Agendada. Cada operação grava agenda, OS e histórico na
 * mesma transação, com a linha da OS bloqueada contra pedidos simultâneos.
 */
@Injectable()
export class AgendamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repositorio: AgendamentoRepositorio,
    private readonly ordens: OrdensServicoRepositorio,
  ) {}

  /** Técnicos ativos que podem receber uma visita (lista do formulário). */
  async tecnicosDisponiveis() {
    const tecnicos = await this.repositorio.listarTecnicosAptos();
    return { itens: tecnicos.map((t) => ({ id: t.id.toString(), nome: t.nome })) };
  }

  async agendar(numero: string, corpo: unknown, autor: UsuarioSessao) {
    await this.garantirOs(numero);
    const dados = await this.validar(schemaAgendamento, corpo);

    await this.prisma.$transaction(async (tx) => {
      const status = await this.repositorio.bloquearOs(numero, tx);
      if (status !== 'ABERTA') throw origemInvalida();
      await this.repositorio.criarVisita(numero, visita(dados), tx);
      await this.repositorio.atualizarOs(numero, { status: 'AGENDADA', prioridade: dados.prioridade ?? null }, tx);
      await this.ordens.registrarHistorico(
        {
          ordem_servico_numero: numero,
          funcionario_id: autor.funcionarioId,
          status_anterior: 'ABERTA',
          status_novo: 'AGENDADA',
        },
        tx,
      );
    });
    return { codigo: 'MSGS-08' as const, mensagem: mensagem('MSGS-08') };
  }

  /**
   * UC-13, FA-01: altera a mesma visita (sem criar outra), mantém Agendada e
   * registra no histórico o motivo e os valores anteriores.
   */
  async reagendar(numero: string, corpo: unknown, autor: UsuarioSessao) {
    await this.garantirOs(numero);
    const dados = await this.validar(schemaReagendamento, corpo);

    await this.prisma.$transaction(async (tx) => {
      const status = await this.repositorio.bloquearOs(numero, tx);
      if (status !== 'AGENDADA') throw origemInvalida();
      const anterior = await this.repositorio.buscarVisita(numero, tx);
      const os = await this.repositorio.buscarPrioridade(numero, tx);
      if (!anterior || !os) throw origemInvalida();

      const registro =
        `Reagendamento. Motivo: ${dados.motivo}. ` +
        `Anterior: técnico ${anterior.funcionario.nome} (código ${anterior.funcionario.codigo_interno}), ` +
        `${formatarData(anterior.data_visita)} às ${anterior.horario_visita.toISOString().slice(11, 16)}, ` +
        `prioridade ${os.prioridade ? ROTULO_PRIORIDADE[os.prioridade] : 'não definida'}.`;
      // Nunca truncar silenciosamente o histórico.
      if (registro.length > LIMITE_HISTORICO) {
        throw ErroApi.validacao([itemErro('MSGE-30', 'motivo')]);
      }

      await this.repositorio.atualizarVisita(numero, visita(dados), tx);
      await this.repositorio.atualizarOs(numero, { prioridade: dados.prioridade ?? null }, tx);
      await this.ordens.registrarHistorico(
        {
          ordem_servico_numero: numero,
          funcionario_id: autor.funcionarioId,
          status_anterior: 'AGENDADA',
          status_novo: 'AGENDADA',
          motivo_ou_observacoes: registro,
        },
        tx,
      );
    });
    return { codigo: 'MSGS-07' as const, mensagem: mensagem('MSGS-07') };
  }

  private async garantirOs(numero: string): Promise<void> {
    if (!NUMERO_OS.test(numero) || !(await this.repositorio.osExiste(numero))) throw ErroApi.naoEncontrado();
  }

  /** Valida os campos e o técnico (MSGE-24), devolvendo todos os erros juntos. */
  private async validar<T extends z.ZodType<DadosAgendamento>>(schema: T, corpo: unknown): Promise<z.output<T>> {
    let dados: z.output<T> | undefined;
    let erros: ItemErro[] = [];
    try {
      dados = validar(schema, corpo);
    } catch (erro) {
      if (!(erro instanceof ErroApi)) throw erro;
      erros = (erro.getResponse() as { erros?: ItemErro[] }).erros ?? [];
    }

    const bruto = (corpo ?? {}) as Record<string, unknown>;
    const valor = bruto['tecnicoId'];
    const texto = typeof valor === 'string' || typeof valor === 'number' ? String(valor) : '';
    // Técnico inexistente, inativo ou sem perfil Técnico: MSGE-24.
    if (ID.test(texto) && !(await this.repositorio.buscarTecnicoApto(BigInt(texto)))) {
      erros = [...erros.filter((e) => e.campo !== 'tecnicoId'), itemErro('MSGE-24', 'tecnicoId')];
    }

    // Visita no passado (ajuste do responsável, 30/11/2026): data e hora a partir de agora.
    if (dados && instanteNoFuso(dados.dataVisita, dados.horarioVisita).getTime() < Date.now()) {
      erros = [...erros, itemErro('MSGE-35', 'dataVisita')];
    }

    if (erros.length > 0 || !dados) throw ErroApi.validacao(erros);
    return dados;
  }
}
