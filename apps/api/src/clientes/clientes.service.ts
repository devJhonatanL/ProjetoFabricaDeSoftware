import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { violouIndiceUnico } from '../common/erros-banco.js';
import { dataValida, deColunaDate, hojeNoFuso, paraColunaDate } from '../common/datas.js';
import { UFS, cnpjValido, cpfValido, normalizarDocumento } from '../common/documentos.js';
import { CodigoMensagem, mensagem } from '../common/mensagens.js';
import {
  email,
  opcao,
  opcional,
  telefone,
  textoObrigatorio,
  validar,
} from '../common/validacao.js';
import type { cliente } from '../generated/prisma/client.js';
import { ClientesRepositorio, DadosCliente } from './clientes.repositorio.js';

const TIPOS = ['PF', 'PJ'] as const;
const STATUS = ['ATIVO', 'INATIVO'] as const;
/** Limite inferior razoável para nascimento; datas anteriores são tratadas como inválidas. */
const NASCIMENTO_MINIMO = '1900-01-01';

const schemaCliente = z.object({
  tipoPessoa: opcao(TIPOS),
  nomeOuRazaoSocial: textoObrigatorio(150),
  // CPF: só dígitos. CNPJ: letras e números (formato alfanumérico da Receita).
  cpfOuCnpj: z.preprocess(normalizarDocumento, z.string().min(1, 'MSGE-01')),
  // Só se aplica a PF; a regra completa (MSGE-22) está em errosDependentesDoTipo.
  nascimento: opcional(z.string()),
  telefone: telefone(),
  email: email(),
  endereco: textoObrigatorio(200),
  cidade: textoObrigatorio(80),
  uf: z
    .string({ error: 'MSGE-01' })
    .trim()
    .toUpperCase()
    .min(1, 'MSGE-01')
    .pipe(z.enum(UFS, { error: 'MSGE-32' })),
});

const schemaStatus = z.object({ status: opcao(STATUS) });
const schemaFiltro = z.object({
  busca: opcional(z.string().max(254, 'MSGE-30')),
  status: opcional(opcao(STATUS)),
});

/**
 * Regras que dependem do tipo de pessoa (RN-05): CPF ou CNPJ com dígitos
 * verificadores válidos; para PF, nascimento obrigatório, válido e não futuro.
 */
function errosDependentesDoTipo(bruto: Record<string, unknown>): ItemErro[] {
  const tipo = bruto['tipoPessoa'];
  if (tipo !== 'PF' && tipo !== 'PJ') return [];
  const erros: ItemErro[] = [];

  const documento = normalizarDocumento(bruto['cpfOuCnpj']);
  if (documento && !(tipo === 'PF' ? cpfValido(documento) : cnpjValido(documento))) {
    erros.push(itemErro('MSGE-04', 'cpfOuCnpj'));
  }
  if (tipo === 'PF') {
    const nascimento = bruto['nascimento'];
    const valido =
      typeof nascimento === 'string' &&
      dataValida(nascimento) &&
      nascimento >= NASCIMENTO_MINIMO &&
      nascimento <= hojeNoFuso();
    if (!valido) erros.push(itemErro('MSGE-22', 'nascimento'));
  }
  return erros;
}

export interface ClienteResposta {
  id: string;
  tipoPessoa: string;
  nomeOuRazaoSocial: string;
  cpfOuCnpj: string;
  nascimento: string | null;
  telefone: string;
  email: string;
  endereco: string;
  cidade: string;
  uf: string;
  status: string;
}

function paraResposta(c: cliente): ClienteResposta {
  return {
    id: c.id.toString(),
    tipoPessoa: c.tipo_pessoa,
    nomeOuRazaoSocial: c.nome_ou_razao_social,
    cpfOuCnpj: c.cpf_ou_cnpj,
    nascimento: c.nascimento ? deColunaDate(c.nascimento) : null,
    telefone: c.telefone,
    email: c.email,
    endereco: c.endereco,
    cidade: c.cidade,
    uf: c.uf,
    status: c.status,
  };
}

function sucesso(codigo: CodigoMensagem, id?: bigint) {
  return { codigo, mensagem: mensagem(codigo), ...(id ? { id: id.toString() } : {}) };
}

const emailDuplicado = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-03', 'email');
const documentoDuplicado = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-05', 'cpfOuCnpj');

/** RF-02: UC-03 (manter) e UC-04 (consultar) clientes. */
@Injectable()
export class ClientesService {
  constructor(private readonly repositorio: ClientesRepositorio) {}

  async listar(consulta: unknown) {
    const filtro = validar(schemaFiltro, consulta);
    const itens = (await this.repositorio.listar(filtro)).map(paraResposta);
    return itens.length > 0
      ? { itens }
      : { itens, codigo: 'MSGE-27' as const, mensagem: mensagem('MSGE-27') };
  }

  async obter(id: bigint): Promise<ClienteResposta> {
    const encontrado = await this.repositorio.buscarPorId(id);
    if (!encontrado) throw ErroApi.naoEncontrado();
    return paraResposta(encontrado);
  }

  async criar(corpo: unknown) {
    const dados = this.validarDados(corpo);
    await this.garantirUnicidade(dados);
    const criado = await this.gravar(() => this.repositorio.criar(dados));
    return sucesso('MSGS-01', criado.id);
  }

  /** UC-03, FA-01: preserva o identificador e ignora o próprio registro na duplicidade. */
  async editar(id: bigint, corpo: unknown) {
    const dados = this.validarDados(corpo);
    if (!(await this.repositorio.buscarPorId(id))) throw ErroApi.naoEncontrado();
    await this.garantirUnicidade(dados, id);
    await this.gravar(() => this.repositorio.atualizar(id, dados));
    return sucesso('MSGS-02');
  }

  /** UC-03, FA-02: muda o status sem excluir nem alterar contratações e OS. */
  async alterarStatus(id: bigint, corpo: unknown) {
    const { status } = validar(schemaStatus, corpo);
    if (!(await this.repositorio.buscarPorId(id))) throw ErroApi.naoEncontrado();
    await this.repositorio.atualizar(id, { status });
    return sucesso(status === 'INATIVO' ? 'MSGS-03' : 'MSGS-04');
  }

  private validarDados(corpo: unknown): DadosCliente {
    const dados = validar(schemaCliente, corpo, errosDependentesDoTipo);
    return {
      tipo_pessoa: dados.tipoPessoa,
      nome_ou_razao_social: dados.nomeOuRazaoSocial,
      cpf_ou_cnpj: dados.cpfOuCnpj,
      // Nascimento não se aplica à PJ: fica nulo mesmo que tenha sido enviado.
      nascimento: dados.tipoPessoa === 'PF' && dados.nascimento ? paraColunaDate(dados.nascimento) : null,
      telefone: dados.telefone,
      email: dados.email,
      endereco: dados.endereco,
      cidade: dados.cidade,
      uf: dados.uf,
    };
  }

  /** Verifica documento e e-mail juntos, para informar os dois conflitos de uma vez. */
  private async garantirUnicidade(dados: DadosCliente, ignorarId?: bigint): Promise<void> {
    const [documento, emailUsado] = await Promise.all([
      this.repositorio.documentoEmUso(dados.cpf_ou_cnpj, ignorarId),
      this.repositorio.emailEmUso(dados.email, ignorarId),
    ]);
    if (documento && emailUsado) {
      const erro = new ErroApi(HttpStatus.CONFLICT, 'MSGE-05', 'cpfOuCnpj');
      (erro.getResponse() as { erros?: ItemErro[] }).erros = [
        itemErro('MSGE-05', 'cpfOuCnpj'),
        itemErro('MSGE-03', 'email'),
      ];
      throw erro;
    }
    if (documento) throw documentoDuplicado();
    if (emailUsado) throw emailDuplicado();
  }

  /** Converte violações de unicidade concorrentes (entre a verificação e a gravação) em 409. */
  private async gravar<T>(operacao: () => Promise<T>): Promise<T> {
    try {
      return await operacao();
    } catch (erro) {
      if (violouIndiceUnico(erro, 'cliente_cpf_ou_cnpj_key')) throw documentoDuplicado();
      if (violouIndiceUnico(erro, 'uq_cliente_email')) throw emailDuplicado();
      throw erro;
    }
  }
}
