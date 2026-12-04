import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { erroDeGatilho } from '../common/erros-banco.js';
import { CodigoMensagem, mensagem } from '../common/mensagens.js';
import { opcao, opcional, validar } from '../common/validacao.js';
import { ContratacaoCompleta, ContratacoesRepositorio } from './contratacoes.repositorio.js';

const ID = /^[1-9][0-9]{0,17}$/;
const STATUS = ['ATIVO', 'INATIVO'] as const;

/** Cliente ou plano ausente/inválido: MSGE-17 (UC-08, FE-01). */
const idObrigatorio = () =>
  z
    .union([z.string(), z.number()], { error: 'MSGE-17' })
    .transform(String)
    .refine((valor) => ID.test(valor), 'MSGE-17')
    .transform((valor) => BigInt(valor));

const schemaContratacao = z.object({
  clienteId: idObrigatorio(),
  planoId: idObrigatorio(),
  // Endereço de instalação ausente: MSGE-10 (UC-08, FE-01).
  enderecoInstalacao: z
    .string({ error: 'MSGE-10' })
    .trim()
    .min(1, 'MSGE-10')
    .max(250, 'MSGE-30'),
});

const schemaStatus = z.object({ status: opcao(STATUS) });
const schemaFiltro = z.object({
  clienteId: opcional(z.string().regex(ID, 'MSGE-32').transform((valor) => BigInt(valor))),
  busca: opcional(z.string().max(254, 'MSGE-30')),
  status: opcional(opcao(STATUS)),
});

export interface ContratacaoResposta {
  id: string;
  cliente: { id: string; nomeOuRazaoSocial: string; cpfOuCnpj: string; status: string };
  plano: { id: string; nome: string };
  /** Derivado do plano (UC-08, passo 2): não é escolhido na contratação. */
  tipoServico: { id: string; nome: string };
  enderecoInstalacao: string;
  status: string;
  /** Com OS vinculada, cliente e plano não podem mais ser trocados (RN-08, MSGE-18). */
  possuiOrdensServico: boolean;
}

function paraResposta(c: ContratacaoCompleta): ContratacaoResposta {
  return {
    id: c.id.toString(),
    cliente: {
      id: c.cliente.id.toString(),
      nomeOuRazaoSocial: c.cliente.nome_ou_razao_social,
      cpfOuCnpj: c.cliente.cpf_ou_cnpj,
      status: c.cliente.status,
    },
    plano: { id: c.plano.id.toString(), nome: c.plano.nome },
    tipoServico: { id: c.plano.tipo_servico.id.toString(), nome: c.plano.tipo_servico.nome },
    enderecoInstalacao: c.endereco_instalacao,
    status: c.status,
    possuiOrdensServico: c._count.ordem_servico > 0,
  };
}

function sucesso(codigo: CodigoMensagem, id?: bigint) {
  return { codigo, mensagem: mensagem(codigo), ...(id ? { id: id.toString() } : {}) };
}

const trocaBloqueada = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-18');

/** RF-07: UC-08 (manter) e UC-09 (consultar) serviços contratados. */
@Injectable()
export class ContratacoesService {
  constructor(private readonly repositorio: ContratacoesRepositorio) {}

  async listar(consulta: unknown) {
    const filtro = validar(schemaFiltro, consulta);
    const itens = (await this.repositorio.listar(filtro)).map(paraResposta);
    return itens.length > 0
      ? { itens }
      : { itens, codigo: 'MSGE-27' as const, mensagem: mensagem('MSGE-27') };
  }

  async obter(id: bigint): Promise<ContratacaoResposta> {
    const contratacao = await this.repositorio.buscar(id);
    if (!contratacao) throw ErroApi.naoEncontrado();
    return paraResposta(contratacao);
  }

  /** Um cliente pode ter várias contratações, inclusive do mesmo plano (VA-01). */
  async criar(corpo: unknown) {
    const dados = await this.validarDados(corpo);
    const criada = await this.repositorio.criar({
      cliente_id: dados.clienteId,
      plano_id: dados.planoId,
      endereco_instalacao: dados.enderecoInstalacao,
    });
    return sucesso('MSGS-01', criada.id);
  }

  /**
   * UC-08, FA-01. Com OS vinculada, recusa troca de cliente ou plano (MSGE-18),
   * mas permite alterar o endereço: as OS já abertas guardam o endereço copiado.
   * O gatilho tg_bloquear_troca_contratacao garante a regra também sob concorrência.
   */
  async editar(id: bigint, corpo: unknown) {
    const dados = await this.validarDados(corpo);
    const atual = await this.repositorio.buscar(id);
    if (!atual) throw ErroApi.naoEncontrado();

    const trocaVinculo = dados.clienteId !== atual.cliente_id || dados.planoId !== atual.plano_id;
    if (trocaVinculo && atual._count.ordem_servico > 0) throw trocaBloqueada();

    try {
      await this.repositorio.atualizar(id, {
        cliente_id: dados.clienteId,
        plano_id: dados.planoId,
        endereco_instalacao: dados.enderecoInstalacao,
      });
    } catch (erro) {
      if (erroDeGatilho(erro, 'MSGE-18')) throw trocaBloqueada();
      throw erro;
    }
    return sucesso('MSGS-02');
  }

  /** UC-08, FA-02: inativa sem excluir; as OS existentes são preservadas. */
  async alterarStatus(id: bigint, corpo: unknown) {
    const { status } = validar(schemaStatus, corpo);
    if (!(await this.repositorio.buscar(id))) throw ErroApi.naoEncontrado();
    await this.repositorio.atualizar(id, { status });
    return sucesso(status === 'INATIVO' ? 'MSGS-03' : 'MSGS-04');
  }

  /** Valida campos e confirma que cliente e plano existem, devolvendo todos os erros juntos. */
  private async validarDados(corpo: unknown) {
    let dados: z.output<typeof schemaContratacao> | undefined;
    let erros: ItemErro[] = [];
    try {
      dados = validar(schemaContratacao, corpo);
    } catch (erro) {
      if (!(erro instanceof ErroApi)) throw erro;
      erros = (erro.getResponse() as { erros?: ItemErro[] }).erros ?? [];
    }

    const bruto = (corpo ?? {}) as Record<string, unknown>;
    const verificacoes: [campo: 'clienteId' | 'planoId', existe: (id: bigint) => Promise<boolean>][] = [
      ['clienteId', (id) => this.repositorio.clienteExiste(id)],
      ['planoId', (id) => this.repositorio.planoExiste(id)],
    ];
    for (const [campo, existe] of verificacoes) {
      const valor = bruto[campo];
      const texto = typeof valor === 'string' || typeof valor === 'number' ? String(valor) : '';
      if (ID.test(texto) && !(await existe(BigInt(texto)))) {
        erros = [...erros.filter((e) => e.campo !== campo), itemErro('MSGE-17', campo)];
      }
    }

    if (erros.length > 0 || !dados) throw ErroApi.validacao(erros);
    return dados;
  }
}
