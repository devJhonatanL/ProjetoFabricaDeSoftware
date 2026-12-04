import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { dataValida, deColunaDate, hojeNoFuso, horaNoFuso, intervaloDoPeriodo } from '../common/datas.js';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { erroDeGatilho } from '../common/erros-banco.js';
import { mensagem } from '../common/mensagens.js';
import { opcao, opcional, textoObrigatorio, validar } from '../common/validacao.js';
import { PrismaService } from '../database/prisma.service.js';
import type { status_os } from '../generated/prisma/enums.js';
import { OsCompleta, OsResumo, OrdensServicoRepositorio } from './ordens-servico.repositorio.js';

const ID = /^[1-9][0-9]{0,17}$/;
const NUMERO_OS = /^OS-\d{4}-\d{4,7}$/;
export const STATUS_OS = [
  'ABERTA',
  'AGENDADA',
  'EM_ATENDIMENTO',
  'CONCLUIDA',
  'CANCELADA',
] as const;
/** UC-12: a solicitação só pode ser editada antes do início do atendimento. */
const ESTADOS_EDITAVEIS: status_os[] = ['ABERTA', 'AGENDADA'];

const campoSolicitacao = {
  servicoSolicitado: textoObrigatorio(60),
  descricao: textoObrigatorio(1000),
};

const schemaAbertura = z.object({
  // Cliente ausente: MSGE-01 (UC-10, FE-01).
  clienteId: z
    .union([z.string(), z.number()], { error: 'MSGE-01' })
    .transform(String)
    .refine((valor) => ID.test(valor), 'MSGE-01')
    .transform((valor) => BigInt(valor)),
  // Contratação ausente: MSGE-19 (UC-10, FE-02).
  servicoContratadoId: z
    .union([z.string(), z.number()], { error: 'MSGE-19' })
    .transform(String)
    .refine((valor) => ID.test(valor), 'MSGE-19')
    .transform((valor) => BigInt(valor)),
  ...campoSolicitacao,
});

const schemaSolicitacao = z.object(campoSolicitacao);

const data = () => opcional(z.string().refine(dataValida, 'MSGE-14'));
const schemaFiltro = z.object({
  numero: opcional(z.string().max(15, 'MSGE-30')),
  clienteId: opcional(z.string().regex(ID, 'MSGE-32').transform((valor) => BigInt(valor))),
  cliente: opcional(z.string().max(150, 'MSGE-30')),
  tecnicoId: opcional(z.string().regex(ID, 'MSGE-32').transform((valor) => BigInt(valor))),
  status: opcional(opcao(STATUS_OS)),
  dataInicial: data(),
  dataFinal: data(),
  pagina: opcional(z.coerce.number().int().min(1, 'MSGE-32')).default(1),
  tamanho: opcional(z.coerce.number().int().min(1, 'MSGE-32').max(100, 'MSGE-32')).default(20),
});

export interface OsItemLista {
  numero: string;
  status: string;
  prioridade: string | null;
  dataAbertura: string;
  servicoSolicitado: string;
  enderecoAtendimento: string;
  cliente: { id: string; nomeOuRazaoSocial: string };
  tecnico: { id: string; nome: string } | null;
}

function itemLista(os: OsResumo): OsItemLista {
  return {
    numero: os.numero,
    status: os.status,
    prioridade: os.prioridade,
    dataAbertura: os.data_abertura.toISOString(),
    servicoSolicitado: os.servico_solicitado,
    enderecoAtendimento: os.endereco_atendimento,
    cliente: { id: os.cliente.id.toString(), nomeOuRazaoSocial: os.cliente.nome_ou_razao_social },
    tecnico: os.agendamento
      ? { id: os.agendamento.funcionario.id.toString(), nome: os.agendamento.funcionario.nome }
      : null,
  };
}

/**
 * Detalhe da OS (UC-11): solicitação, agenda, execução e histórico com
 * usuário e data. Para o Técnico, os dados do cliente ficam limitados ao
 * necessário para o atendimento (nome e telefone; o endereço é o da OS).
 */
function detalhe(os: OsCompleta, paraTecnico: boolean) {
  const cliente = os.cliente;
  const plano = os.servico_contratado.plano;
  return {
    numero: os.numero,
    status: os.status,
    prioridade: os.prioridade,
    dataAbertura: os.data_abertura.toISOString(),
    servicoSolicitado: os.servico_solicitado,
    descricao: os.descricao,
    enderecoAtendimento: os.endereco_atendimento,
    justificativaCancelamento: os.justificativa_cancelamento,
    cliente: paraTecnico
      ? { nomeOuRazaoSocial: cliente.nome_ou_razao_social, telefone: cliente.telefone }
      : {
          id: cliente.id.toString(),
          tipoPessoa: cliente.tipo_pessoa,
          nomeOuRazaoSocial: cliente.nome_ou_razao_social,
          cpfOuCnpj: cliente.cpf_ou_cnpj,
          telefone: cliente.telefone,
          email: cliente.email,
        },
    contratacao: {
      id: os.servico_contratado.id.toString(),
      plano: { id: plano.id.toString(), nome: plano.nome },
      tipoServico: { id: plano.tipo_servico.id.toString(), nome: plano.tipo_servico.nome },
    },
    agendamento: os.agendamento
      ? {
          tecnico: { id: os.agendamento.funcionario.id.toString(), nome: os.agendamento.funcionario.nome },
          dataVisita: deColunaDate(os.agendamento.data_visita),
          horarioVisita: os.agendamento.horario_visita.toISOString().slice(11, 16),
          observacoes: os.agendamento.observacoes,
        }
      : null,
    execucao: os.execucao
      ? {
          inicio: os.execucao.inicio.toISOString(),
          atividades: os.execucao.atividades,
          observacoes: os.execucao.observacoes,
          resultado: os.execucao.resultado,
          dataConclusao: os.execucao.data_conclusao ? hojeNoFuso(os.execucao.data_conclusao) : null,
          horaConclusao: os.execucao.data_conclusao ? horaNoFuso(os.execucao.data_conclusao) : null,
          materiais: os.execucao.material_utilizado.map((m) => ({
            descricao: m.descricao,
            quantidade: m.quantidade.toString(),
            unidade: m.unidade,
          })),
        }
      : null,
    historico: os.historico_status.map((h) => ({
      statusAnterior: h.status_anterior,
      statusNovo: h.status_novo,
      dataHora: h.data_hora.toISOString(),
      funcionario: { id: h.funcionario.id.toString(), nome: h.funcionario.nome },
      motivoOuObservacoes: h.motivo_ou_observacoes,
    })),
  };
}

export type OsDetalhe = ReturnType<typeof detalhe>;

const contratacaoInvalida = () => ErroApi.validacao([itemErro('MSGE-19', 'servicoContratadoId')]);

/** RF-04: UC-10 (abrir), UC-11 (consultar OS e histórico) e UC-12 (editar solicitação). */
@Injectable()
export class OrdensServicoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repositorio: OrdensServicoRepositorio,
  ) {}

  /**
   * UC-10. Valida cliente, contratação ativa do próprio cliente e solicitação;
   * gera o número, copia o endereço de instalação e grava a OS em Aberta com o
   * histórico inicial na mesma transação (falha em qualquer passo desfaz tudo).
   */
  async abrir(corpo: unknown, autor: UsuarioSessao) {
    const dados = await this.validarAbertura(corpo);

    try {
      const numero = await this.prisma.$transaction(async (tx) => {
        const contratacao = await this.repositorio.buscarContratacao(dados.servicoContratadoId, tx);
        if (!contratacao) throw contratacaoInvalida();
        const numeroGerado = await this.repositorio.proximoNumero(tx);
        await this.repositorio.criar(
          {
            numero: numeroGerado,
            cliente_id: dados.clienteId,
            servico_contratado_id: dados.servicoContratadoId,
            servico_solicitado: dados.servicoSolicitado,
            descricao: dados.descricao,
            // Cópia: alterações futuras na contratação não mudam esta OS (Ata 13).
            endereco_atendimento: contratacao.endereco_instalacao,
          },
          tx,
        );
        await this.repositorio.registrarHistorico(
          {
            ordem_servico_numero: numeroGerado,
            funcionario_id: autor.funcionarioId,
            status_anterior: null,
            status_novo: 'ABERTA',
          },
          tx,
        );
        return numeroGerado;
      });
      return { codigo: 'MSGS-05' as const, mensagem: mensagem('MSGS-05'), numero };
    } catch (erro) {
      // Contratação inativada ou trocada entre a validação e a gravação:
      // o gatilho (MSGE-19) e a FK composta barram no banco.
      if (erroDeGatilho(erro, 'MSGE-19') || erroDeGatilho(erro, 'fk_os_contratacao_do_cliente')) {
        throw contratacaoInvalida();
      }
      throw erro;
    }
  }

  /** UC-11: filtros por número, cliente, técnico, status e período de abertura. */
  async listar(consulta: unknown, usuario: UsuarioSessao) {
    const filtro = validar(schemaFiltro, consulta);
    if (filtro.dataInicial && filtro.dataFinal && filtro.dataInicial > filtro.dataFinal) {
      throw ErroApi.validacao([itemErro('MSGE-14', 'dataInicial')]);
    }
    const periodo =
      filtro.dataInicial || filtro.dataFinal
        ? intervaloDoPeriodo(filtro.dataInicial ?? '1900-01-01', filtro.dataFinal ?? '2999-12-31')
        : undefined;

    // O Técnico só enxerga as OS atribuídas a ele, qualquer que seja o filtro enviado.
    const tecnicoId = usuario.perfil === 'TECNICO' ? usuario.funcionarioId : filtro.tecnicoId;
    if (usuario.perfil === 'TECNICO' && filtro.tecnicoId && filtro.tecnicoId !== usuario.funcionarioId) {
      return this.respostaLista([], 0, filtro.pagina, filtro.tamanho);
    }

    const { itens, total } = await this.repositorio.listar(
      {
        numero: filtro.numero,
        clienteId: filtro.clienteId,
        cliente: filtro.cliente,
        tecnicoId,
        status: filtro.status,
        periodo,
      },
      filtro.pagina,
      filtro.tamanho,
    );
    return this.respostaLista(itens.map(itemLista), total, filtro.pagina, filtro.tamanho);
  }

  private respostaLista(itens: OsItemLista[], total: number, pagina: number, tamanho: number) {
    const base = { itens, total, pagina, tamanho };
    return itens.length > 0 ? base : { ...base, codigo: 'MSGE-27' as const, mensagem: mensagem('MSGE-27') };
  }

  /**
   * UC-11, passo 4. Técnico só vê OS atribuídas a ele: qualquer outra (ou
   * inexistente) responde MSGE-07, para não revelar quais números existem.
   */
  async obter(numero: string, usuario: UsuarioSessao): Promise<OsDetalhe> {
    const paraTecnico = usuario.perfil === 'TECNICO';
    const os = NUMERO_OS.test(numero) ? await this.repositorio.buscar(numero) : null;
    if (paraTecnico && os?.agendamento?.tecnico_id !== usuario.funcionarioId) throw ErroApi.semPermissao();
    if (!os) throw ErroApi.naoEncontrado();
    return detalhe(os, paraTecnico);
  }

  async historico(numero: string, usuario: UsuarioSessao) {
    return { historico: (await this.obter(numero, usuario)).historico };
  }

  /**
   * UC-12: altera só serviço solicitado e descrição, preservando número,
   * vínculos, status e histórico. Em atendimento ou estado posterior: MSGE-07.
   */
  async editarSolicitacao(numero: string, corpo: unknown) {
    const dados = validar(schemaSolicitacao, corpo);
    if (!NUMERO_OS.test(numero) || !(await this.repositorio.buscar(numero))) throw ErroApi.naoEncontrado();

    const alteradas = await this.repositorio.atualizarSolicitacao(numero, ESTADOS_EDITAVEIS, {
      servico_solicitado: dados.servicoSolicitado,
      descricao: dados.descricao,
    });
    if (alteradas === 0) throw new ErroApi(HttpStatus.FORBIDDEN, 'MSGE-07');
    return { codigo: 'MSGS-02' as const, mensagem: mensagem('MSGS-02') };
  }

  /** Valida os campos e as regras de vínculo, devolvendo todos os erros juntos. */
  private async validarAbertura(corpo: unknown) {
    let dados: z.output<typeof schemaAbertura> | undefined;
    let erros: ItemErro[] = [];
    try {
      dados = validar(schemaAbertura, corpo);
    } catch (erro) {
      if (!(erro instanceof ErroApi)) throw erro;
      erros = (erro.getResponse() as { erros?: ItemErro[] }).erros ?? [];
    }

    const bruto = (corpo ?? {}) as Record<string, unknown>;
    const texto = (valor: unknown) => (typeof valor === 'string' || typeof valor === 'number' ? String(valor) : '');
    const clienteTexto = texto(bruto['clienteId']);
    const contratacaoTexto = texto(bruto['servicoContratadoId']);

    if (ID.test(clienteTexto) && !(await this.repositorio.clienteExiste(BigInt(clienteTexto)))) {
      erros = [...erros.filter((e) => e.campo !== 'clienteId'), itemErro('MSGE-01', 'clienteId')];
    }
    // Contratação inexistente, inativa ou de outro cliente: MSGE-19 (Ata 13).
    if (ID.test(contratacaoTexto)) {
      const contratacao = await this.repositorio.buscarContratacao(BigInt(contratacaoTexto));
      const valida =
        contratacao !== null &&
        contratacao.status === 'ATIVO' &&
        (!ID.test(clienteTexto) || contratacao.cliente_id === BigInt(clienteTexto));
      if (!valida) {
        erros = [...erros.filter((e) => e.campo !== 'servicoContratadoId'), itemErro('MSGE-19', 'servicoContratadoId')];
      }
    }

    if (erros.length > 0 || !dados) throw ErroApi.validacao(erros);
    return dados;
  }
}
