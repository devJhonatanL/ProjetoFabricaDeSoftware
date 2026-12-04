import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { violouIndiceUnico } from '../common/erros-banco.js';
import { CodigoMensagem, mensagem } from '../common/mensagens.js';
import { opcional, textoObrigatorio, validar } from '../common/validacao.js';
import { CatalogoRepositorio, PlanoComTipo, TipoComContagem } from './catalogo.repositorio.js';

const ID = /^[1-9][0-9]{0,17}$/;

const schemaTipo = z.object({
  nome: textoObrigatorio(80),
  // Descrição opcional (RN-07); espaços em branco equivalem a vazio.
  descricao: opcional(z.string().trim().max(500, 'MSGE-30')).transform((valor) => valor || null),
});

const schemaPlano = z.object({
  nome: textoObrigatorio(80),
  descricao: textoObrigatorio(500),
  // Tipo ausente ou inválido: MSGE-12 (UC-05, FE-01).
  tipoServicoId: z
    .union([z.string(), z.number()], { error: 'MSGE-12' })
    .transform(String)
    .refine((valor) => ID.test(valor), 'MSGE-12')
    .transform((valor) => BigInt(valor)),
});

const schemaFiltroTipos = z.object({ busca: opcional(z.string().max(254, 'MSGE-30')) });
const schemaFiltroPlanos = z.object({
  busca: opcional(z.string().max(254, 'MSGE-30')),
  tipoServicoId: opcional(z.string().regex(ID, 'MSGE-32').transform((valor) => BigInt(valor))),
});

export interface TipoResposta {
  id: string;
  nome: string;
  descricao: string | null;
  quantidadePlanos: number;
}

export interface PlanoResposta {
  id: string;
  nome: string;
  descricao: string;
  tipoServico: { id: string; nome: string };
}

function tipoParaResposta(tipo: TipoComContagem): TipoResposta {
  return {
    id: tipo.id.toString(),
    nome: tipo.nome,
    descricao: tipo.descricao,
    quantidadePlanos: tipo._count.plano,
  };
}

function planoParaResposta(plano: PlanoComTipo): PlanoResposta {
  return {
    id: plano.id.toString(),
    nome: plano.nome,
    descricao: plano.descricao,
    tipoServico: { id: plano.tipo_servico.id.toString(), nome: plano.tipo_servico.nome },
  };
}

function sucesso(codigo: CodigoMensagem, id?: bigint) {
  return { codigo, mensagem: mensagem(codigo), ...(id ? { id: id.toString() } : {}) };
}

function listagem<T>(itens: T[]) {
  return itens.length > 0 ? { itens } : { itens, codigo: 'MSGE-27' as const, mensagem: mensagem('MSGE-27') };
}

const nomeDuplicado = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-06', 'nome');

/** Converte violação de unicidade concorrente (entre a verificação e a gravação) em 409. */
async function gravar<T>(operacao: () => Promise<T>, indices: string[]): Promise<T> {
  try {
    return await operacao();
  } catch (erro) {
    if (indices.some((indice) => violouIndiceUnico(erro, indice))) throw nomeDuplicado();
    throw erro;
  }
}

const INDICES_TIPO = ['uq_tipo_servico_nome_sem_acento', 'uq_tipo_servico_nome'];
const INDICES_PLANO = ['uq_plano_nome'];

/** RF-08 (UC-06), RF-03 (UC-05) e consulta do catálogo (UC-07). */
@Injectable()
export class CatalogoService {
  constructor(private readonly repositorio: CatalogoRepositorio) {}

  // ---------- Tipos de serviço ----------

  async listarTipos(consulta: unknown) {
    const { busca } = validar(schemaFiltroTipos, consulta);
    return listagem((await this.repositorio.listarTipos(busca)).map(tipoParaResposta));
  }

  async obterTipo(id: bigint): Promise<TipoResposta> {
    const tipo = await this.repositorio.buscarTipo(id);
    if (!tipo) throw ErroApi.naoEncontrado();
    return tipoParaResposta(tipo);
  }

  async criarTipo(corpo: unknown) {
    const dados = validar(schemaTipo, corpo);
    if (await this.repositorio.nomeDeTipoEmUso(dados.nome)) throw nomeDuplicado();
    const criado = await gravar(() => this.repositorio.criarTipo(dados), INDICES_TIPO);
    return sucesso('MSGS-01', criado.id);
  }

  /** Preserva identificador e planos vinculados (UC-06, FA-01). */
  async editarTipo(id: bigint, corpo: unknown) {
    const dados = validar(schemaTipo, corpo);
    if (!(await this.repositorio.buscarTipo(id))) throw ErroApi.naoEncontrado();
    if (await this.repositorio.nomeDeTipoEmUso(dados.nome, id)) throw nomeDuplicado();
    await gravar(() => this.repositorio.atualizarTipo(id, dados), INDICES_TIPO);
    return sucesso('MSGS-02');
  }

  // ---------- Planos ----------

  async listarPlanos(consulta: unknown) {
    const filtro = validar(schemaFiltroPlanos, consulta);
    return listagem((await this.repositorio.listarPlanos(filtro)).map(planoParaResposta));
  }

  async obterPlano(id: bigint): Promise<PlanoResposta> {
    const plano = await this.repositorio.buscarPlano(id);
    if (!plano) throw ErroApi.naoEncontrado();
    return planoParaResposta(plano);
  }

  async criarPlano(corpo: unknown) {
    const dados = await this.validarPlano(corpo);
    if (await this.repositorio.nomeDePlanoEmUso(dados.nome)) throw nomeDuplicado();
    const criado = await gravar(() => this.repositorio.criarPlano(dados), INDICES_PLANO);
    return sucesso('MSGS-01', criado.id);
  }

  /** Ignora o próprio plano na duplicidade e preserva o identificador (UC-05, FA-01). */
  async editarPlano(id: bigint, corpo: unknown) {
    const dados = await this.validarPlano(corpo);
    if (!(await this.repositorio.buscarPlano(id))) throw ErroApi.naoEncontrado();
    if (await this.repositorio.nomeDePlanoEmUso(dados.nome, id)) throw nomeDuplicado();
    await gravar(() => this.repositorio.atualizarPlano(id, dados), INDICES_PLANO);
    return sucesso('MSGS-02');
  }

  /** Valida os campos e confirma que o tipo existe (MSGE-12), devolvendo todos os erros juntos. */
  private async validarPlano(corpo: unknown) {
    let dados: z.output<typeof schemaPlano> | undefined;
    let erros: ItemErro[] = [];
    try {
      dados = validar(schemaPlano, corpo);
    } catch (erro) {
      if (!(erro instanceof ErroApi)) throw erro;
      erros = (erro.getResponse() as { erros?: ItemErro[] }).erros ?? [];
    }

    const bruto = (corpo as Record<string, unknown> | null)?.['tipoServicoId'];
    const tipoInformado = typeof bruto === 'string' || typeof bruto === 'number' ? String(bruto) : '';
    if (ID.test(tipoInformado) && !(await this.repositorio.tipoExiste(BigInt(tipoInformado)))) {
      erros = [...erros.filter((e) => e.campo !== 'tipoServicoId'), itemErro('MSGE-12', 'tipoServicoId')];
    }

    if (erros.length > 0 || !dados) throw ErroApi.validacao(erros);
    return { nome: dados.nome, descricao: dados.descricao, tipo_servico_id: dados.tipoServicoId };
  }
}
