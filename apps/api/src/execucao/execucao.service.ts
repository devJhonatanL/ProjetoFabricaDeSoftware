import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AgendamentoRepositorio } from '../agendamento/agendamento.repositorio.js';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { dataValida, instanteNoFuso } from '../common/datas.js';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { CodigoMensagem, mensagem } from '../common/mensagens.js';
import { opcional, textoObrigatorio, validar } from '../common/validacao.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { perfil_acesso, status_os } from '../generated/prisma/enums.js';
import { OrdensServicoRepositorio } from '../ordens-servico/ordens-servico.repositorio.js';
import { ExecucaoRepositorio, Material } from './execucao.repositorio.js';

type Transacao = Prisma.TransactionClient;

const NUMERO_OS = /^OS-\d{4}-\d{4,7}$/;
/** Quantidade positiva com até 8 dígitos inteiros e 2 decimais (NUMERIC(10,2)); aceita vírgula. */
const QUANTIDADE = /^\d{1,8}([.,]\d{1,2})?$/;
const LIMITE_HISTORICO = 500;

const textoOpcional = (maximo: number) =>
  opcional(z.string().trim().max(maximo, 'MSGE-30')).transform((valor) => valor || null);
const dataOpcional = () => opcional(z.string().refine(dataValida, 'MSGE-16'));
const HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
const horaOpcional = () => opcional(z.string().regex(HORARIO, 'MSGE-16'));

/** UC-15: todos os campos são opcionais; resultado e data só serão exigidos na conclusão. */
const schemaExecucao = z.object({
  atividades: textoOpcional(2000),
  observacoes: textoOpcional(500),
  resultado: textoOpcional(1000),
  dataConclusao: dataOpcional(),
  horaConclusao: horaOpcional(),
  materiais: opcional(z.array(z.unknown(), { error: 'MSGE-20' }).max(100, 'MSGE-30')),
});

/** UC-18: resultado e data podem vir no pedido ou já estar gravados na execução. */
const schemaConclusao = z.object({
  resultado: textoOpcional(1000),
  dataConclusao: dataOpcional(),
  horaConclusao: horaOpcional(),
});

const schemaCancelamento = z.object({ justificativa: textoObrigatorio(LIMITE_HISTORICO) });

/** MSGE-20 junto ao item: descrição obrigatória e quantidade maior que zero; unidade opcional. */
function validarMateriais(bruto: unknown): { materiais: Material[]; erros: ItemErro[] } {
  const lista = Array.isArray(bruto) ? bruto : [];
  const materiais: Material[] = [];
  const erros: ItemErro[] = [];
  lista.forEach((item, i) => {
    const campo = `materiais.${i}`;
    const registro = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const descricao = typeof registro['descricao'] === 'string' ? registro['descricao'].trim() : '';
    const valor = registro['quantidade'];
    const textoQtd = typeof valor === 'number' || typeof valor === 'string' ? String(valor).trim() : '';
    const unidade = typeof registro['unidade'] === 'string' ? registro['unidade'].trim() : '';
    const quantidade = QUANTIDADE.test(textoQtd) ? Number(textoQtd.replace(',', '.')) : NaN;

    if (!descricao || !(quantidade > 0)) {
      erros.push(itemErro('MSGE-20', campo));
    } else if (descricao.length > 120 || unidade.length > 20) {
      erros.push(itemErro('MSGE-30', campo));
    } else {
      materiais.push({ descricao, quantidade: quantidade.toFixed(2), unidade: unidade || null });
    }
  });
  return { materiais, erros };
}

interface Regra {
  /** Estados de origem aceitos; fora deles: MSGE-15. */
  origens: status_os[];
  destino: status_os;
  /** Perfis que executam a transição; o Técnico só na OS atribuída a ele. */
  perfis: perfil_acesso[];
}

function sucesso(codigo: CodigoMensagem) {
  return { codigo, mensagem: mensagem(codigo) };
}

const transicaoInvalida = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-15');
/** Tolerância para relógios de aparelho um pouco adiantados em relação ao servidor. */
const TOLERANCIA_FUTURO_MS = 5 * 60_000;

/**
 * Conclusão com data e hora (decisão do responsável, 30/11/2026): as duas vêm
 * juntas; só uma delas → MSGE-16 no campo que falta.
 */
function instanteConclusao(dados: { dataConclusao?: string; horaConclusao?: string }): Date | undefined {
  const { dataConclusao: data, horaConclusao: hora } = dados;
  if (!data && !hora) return undefined;
  if (!data || !hora) throw ErroApi.validacao([itemErro('MSGE-16', data ? 'horaConclusao' : 'dataConclusao')]);
  return instanteNoFuso(data, hora);
}

/** Entre o início do atendimento (no mesmo minuto vale) e agora: antes → MSGE-36; futura → MSGE-37. */
function conferirConclusao(instante: Date, inicio: Date | undefined): void {
  if (instante.getTime() > Date.now() + TOLERANCIA_FUTURO_MS) throw ErroApi.validacao([itemErro('MSGE-37', 'dataConclusao')]);
  if (inicio && instante.getTime() < Math.floor(inicio.getTime() / 60_000) * 60_000) {
    throw ErroApi.validacao([itemErro('MSGE-36', 'dataConclusao')]);
  }
}

const dadosDeConclusao = (faltando: ('resultado' | 'dataConclusao')[]) =>
  ErroApi.validacao(faltando.map((campo) => itemErro('MSGE-16', campo)));

/**
 * RF-05: UC-14, UC-15, UC-18 e UC-20 (o fluxo de aprovação, UC-16, UC-17 e UC-19,
 * foi retirado por decisão do responsável em 30/11/2026). Cada transição confere perfil e atribuição, bloqueia
 * a linha da OS (pedidos simultâneos em série), revalida o estado de origem
 * e grava dados, novo estado e histórico na mesma transação.
 */
@Injectable()
export class ExecucaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repositorio: ExecucaoRepositorio,
    private readonly agenda: AgendamentoRepositorio,
    private readonly ordens: OrdensServicoRepositorio,
  ) {}

  /** UC-14: Agendada → Em Atendimento, registrando o início da execução. */
  iniciar(numero: string, usuario: UsuarioSessao) {
    return this.transicao(
      numero,
      usuario,
      { origens: ['AGENDADA'], destino: 'EM_ATENDIMENTO', perfis: ['ADMINISTRADOR', 'TECNICO'] },
      async (tx) => {
        await this.repositorio.criarExecucao(numero, tx);
        return null;
      },
      'MSGS-02',
    );
  }

  /** UC-15: grava atividades, materiais, observações, resultado e data sem mudar o status. */
  async registrarExecucao(numero: string, corpo: unknown, usuario: UsuarioSessao) {
    await this.garantirAcesso(numero, usuario, ['ADMINISTRADOR', 'TECNICO']);
    const dados = validar(schemaExecucao, corpo, (bruto) => validarMateriais(bruto['materiais']).erros);
    const { materiais } = validarMateriais(dados.materiais);
    const conclusao = instanteConclusao(dados);

    await this.prisma.$transaction(async (tx) => {
      const status = await this.agenda.bloquearOs(numero, tx);
      if (status !== 'EM_ATENDIMENTO') throw transicaoInvalida();
      if (conclusao) conferirConclusao(conclusao, (await this.repositorio.buscarExecucao(numero, tx))?.inicio);
      const execucao = await this.repositorio.atualizarExecucao(
        numero,
        {
          atividades: dados.atividades,
          observacoes: dados.observacoes,
          resultado: dados.resultado,
          data_conclusao: conclusao ?? null,
        },
        tx,
      );
      // Registro de materiais, sem movimentação de estoque (fora do escopo).
      await this.repositorio.substituirMateriais(execucao.id, materiais, tx);
    });
    return sucesso('MSGS-02');
  }

  /** UC-18: conclusão direta de Em Atendimento; exige resultado e data (MSGE-16). */
  async concluir(numero: string, corpo: unknown, usuario: UsuarioSessao) {
    await this.garantirAcesso(numero, usuario, ['ADMINISTRADOR', 'TECNICO']);
    const informado = validar(schemaConclusao, corpo);
    const instante = instanteConclusao(informado);
    return this.transicao(
      numero,
      usuario,
      { origens: ['EM_ATENDIMENTO'], destino: 'CONCLUIDA', perfis: ['ADMINISTRADOR', 'TECNICO'] },
      async (tx) => {
        const execucao = await this.repositorio.buscarExecucao(numero, tx);
        if (instante) conferirConclusao(instante, execucao?.inicio);
        const resultado = informado.resultado ?? execucao?.resultado ?? null;
        const data = instante ?? execucao?.data_conclusao ?? null;
        const faltando = [...(resultado ? [] : (['resultado'] as const)), ...(data ? [] : (['dataConclusao'] as const))];
        if (faltando.length > 0) throw dadosDeConclusao(faltando);
        await this.repositorio.atualizarExecucao(numero, { resultado, data_conclusao: data }, tx);
        return null;
      },
      'MSGS-06',
    );
  }

  /**
   * UC-20: cancelamento com justificativa. Aberta/Agendada: Administrador ou
   * Atendente; Em Atendimento: Administrador ou Supervisor técnico;
   * Concluída/Cancelada: MSGE-15 (estados finais).
   */
  async cancelar(numero: string, corpo: unknown, usuario: UsuarioSessao) {
    await this.garantirAcesso(numero, usuario, ['ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO']);
    const { justificativa } = validar(schemaCancelamento, corpo);

    await this.prisma.$transaction(async (tx) => {
      const status = await this.agenda.bloquearOs(numero, tx);
      if (!status || status === 'CONCLUIDA' || status === 'CANCELADA') throw transicaoInvalida();
      const permitidos: perfil_acesso[] =
        status === 'ABERTA' || status === 'AGENDADA'
          ? ['ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO']
          : ['ADMINISTRADOR', 'SUPERVISOR_TECNICO'];
      if (!permitidos.includes(usuario.perfil)) throw ErroApi.semPermissao();

      await this.repositorio.atualizarOs(numero, { status: 'CANCELADA', justificativa_cancelamento: justificativa }, tx);
      await this.historico(numero, usuario, status, 'CANCELADA', justificativa, tx);
    });
    return sucesso('MSGS-02');
  }

  /**
   * Confere perfil e, para o Técnico, a atribuição. OS inexistente ou não
   * atribuída responde MSGE-07 ao Técnico (não revela quais números existem).
   */
  private async garantirAcesso(numero: string, usuario: UsuarioSessao, perfis: perfil_acesso[]): Promise<void> {
    if (!perfis.includes(usuario.perfil)) throw ErroApi.semPermissao();
    const os = NUMERO_OS.test(numero) ? await this.repositorio.buscarOsResumo(numero) : null;
    if (usuario.perfil === 'TECNICO' && os?.agendamento?.tecnico_id !== usuario.funcionarioId) {
      throw ErroApi.semPermissao();
    }
    if (!os) throw ErroApi.naoEncontrado();
  }

  private async transicao(
    numero: string,
    usuario: UsuarioSessao,
    regra: Regra,
    aplicar: (tx: Transacao) => Promise<string | null>,
    codigo: CodigoMensagem,
  ) {
    await this.garantirAcesso(numero, usuario, regra.perfis);
    await this.prisma.$transaction(async (tx) => {
      const status = await this.agenda.bloquearOs(numero, tx);
      if (!status || !regra.origens.includes(status)) throw transicaoInvalida();
      const textoHistorico = await aplicar(tx);
      await this.repositorio.atualizarOs(numero, { status: regra.destino }, tx);
      await this.historico(numero, usuario, status, regra.destino, textoHistorico, tx);
    });
    return sucesso(codigo);
  }

  private async historico(
    numero: string,
    usuario: UsuarioSessao,
    anterior: status_os,
    novo: status_os,
    texto: string | null,
    tx: Transacao,
  ): Promise<void> {
    // Nunca truncar o histórico (os limites dos campos garantem que cabe).
    if (texto && texto.length > LIMITE_HISTORICO) throw ErroApi.validacao([itemErro('MSGE-30', 'motivo')]);
    await this.ordens.registrarHistorico(
      {
        ordem_servico_numero: numero,
        funcionario_id: usuario.funcionarioId,
        status_anterior: anterior,
        status_novo: novo,
        motivo_ou_observacoes: texto,
      },
      tx,
    );
  }
}
