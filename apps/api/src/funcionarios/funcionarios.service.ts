import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { SenhasService } from '../autenticacao/senhas.service.js';
import { SessoesService } from '../autenticacao/sessoes.service.js';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { ErroApi, itemErro } from '../common/erro-api.js';
import { violouIndiceUnico } from '../common/erros-banco.js';
import { CodigoMensagem, mensagem } from '../common/mensagens.js';
import { email, opcao, opcional, senha, telefone, textoObrigatorio, validar } from '../common/validacao.js';
import { PrismaService } from '../database/prisma.service.js';
import { FuncionarioComCredencial, FuncionariosRepositorio } from './funcionarios.repositorio.js';

export const PERFIS = [
  'ADMINISTRADOR',
  'ATENDENTE',
  'SUPERVISOR_TECNICO',
  'TECNICO',
  'GESTOR',
  'OUTROS',
] as const;
export const STATUS = ['ATIVO', 'INATIVO'] as const;

const camposFuncionario = {
  nome: textoObrigatorio(120),
  cargo: textoObrigatorio(80),
  telefone: telefone(),
  email: email(),
  perfil: opcao(PERFIS),
  senhaTemporaria: opcional(senha()),
};

const schemaCriar = z
  .object({ ...camposFuncionario, status: opcional(opcao(STATUS)) })
  .superRefine((dados, contexto) => {
    // RN-02: perfil com acesso exige senha temporária no cadastro.
    if (dados.perfil !== 'OUTROS' && !dados.senhaTemporaria) {
      contexto.addIssue({ code: 'custom', message: 'MSGE-01', path: ['senhaTemporaria'] });
    }
  });

const schemaEditar = z.object(camposFuncionario);
const schemaStatus = z.object({ status: opcao(STATUS) });
const schemaFiltro = z.object({
  busca: opcional(z.string().max(254, 'MSGE-30')),
  perfil: opcional(opcao(PERFIS)),
  status: opcional(opcao(STATUS)),
});

export interface FuncionarioResposta {
  id: string;
  codigoInterno: string;
  nome: string;
  cargo: string;
  telefone: string;
  email: string;
  perfil: string;
  status: string;
  possuiAcesso: boolean;
  senhaTemporaria: boolean | null;
}

export interface RespostaOperacao {
  codigo: CodigoMensagem;
  mensagem: string;
  id?: string;
}

function paraResposta(funcionario: FuncionarioComCredencial): FuncionarioResposta {
  const credencial = funcionario.credencial_acesso;
  return {
    id: funcionario.id.toString(),
    codigoInterno: funcionario.codigo_interno,
    nome: funcionario.nome,
    cargo: funcionario.cargo,
    telefone: funcionario.telefone,
    email: funcionario.email,
    perfil: funcionario.perfil,
    status: funcionario.status,
    possuiAcesso: credencial !== null && funcionario.status === 'ATIVO' && funcionario.perfil !== 'OUTROS',
    senhaTemporaria: credencial ? credencial.senha_temporaria : null,
  };
}

function sucesso(codigo: CodigoMensagem, id?: bigint): RespostaOperacao {
  return { codigo, mensagem: mensagem(codigo), ...(id ? { id: id.toString() } : {}) };
}

const emailDuplicado = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-03', 'email');
/** Decisão do responsável (29/11/2026): um único Administrador no sistema. */
const segundoAdministrador = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-34', 'perfil');

/** Traduz violações de unicidade (inclusive concorrentes) para o envelope da API. */
function traduzirUnicidade(erro: unknown): never {
  if (violouIndiceUnico(erro, 'uq_funcionario_email')) throw emailDuplicado();
  if (violouIndiceUnico(erro, 'uq_funcionario_administrador_unico')) throw segundoAdministrador();
  throw erro;
}
const autoInativacao = () => new ErroApi(HttpStatus.CONFLICT, 'MSGE-13');

/** RF-01 / UC-02 (gerenciar funcionários) e UC-22 (consultar equipe). */
@Injectable()
export class FuncionariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repositorio: FuncionariosRepositorio,
    private readonly senhas: SenhasService,
    private readonly sessoes: SessoesService,
  ) {}

  async listar(consulta: unknown): Promise<{ itens: FuncionarioResposta[]; codigo?: CodigoMensagem; mensagem?: string }> {
    const filtro = validar(schemaFiltro, consulta);
    const itens = (await this.repositorio.listar(filtro)).map(paraResposta);
    return itens.length > 0 ? { itens } : { itens, codigo: 'MSGE-27', mensagem: mensagem('MSGE-27') };
  }

  async obter(id: bigint): Promise<FuncionarioResposta> {
    const funcionario = await this.repositorio.buscarPorId(id);
    if (!funcionario) throw ErroApi.naoEncontrado();
    return paraResposta(funcionario);
  }

  async criar(corpo: unknown): Promise<RespostaOperacao> {
    const dados = validar(schemaCriar, corpo);
    if (await this.repositorio.emailEmUso(dados.email)) throw emailDuplicado();
    if (dados.perfil === 'ADMINISTRADOR' && (await this.repositorio.existeAdministrador())) {
      throw segundoAdministrador();
    }

    const comAcesso = dados.perfil !== 'OUTROS';
    const hash = comAcesso && dados.senhaTemporaria ? await this.senhas.gerarHash(dados.senhaTemporaria) : null;

    try {
      const criado = await this.prisma.$transaction(async (tx) => {
        const funcionario = await this.repositorio.criar(
          {
            nome: dados.nome,
            cargo: dados.cargo,
            telefone: dados.telefone,
            email: dados.email,
            perfil: dados.perfil,
            status: dados.status ?? 'ATIVO',
          },
          tx,
        );
        // Outros não recebe credencial (RN-02).
        if (hash) await this.repositorio.definirSenhaTemporaria(funcionario.id, hash, tx);
        return funcionario;
      });
      return sucesso('MSGS-01', criado.id);
    } catch (erro) {
      traduzirUnicidade(erro);
    }
  }

  async editar(id: bigint, corpo: unknown, autor: UsuarioSessao): Promise<RespostaOperacao> {
    const dados = validar(schemaEditar, corpo);
    const atual = await this.repositorio.buscarPorId(id);
    if (!atual) throw ErroApi.naoEncontrado();

    const paraOutros = dados.perfil === 'OUTROS';
    // Decisão do responsável (28/11/2026): ninguém altera o próprio perfil de
    // acesso; o Administrador conectado continua Administrador.
    if (id === autor.funcionarioId && dados.perfil !== atual.perfil) {
      throw new ErroApi(HttpStatus.CONFLICT, 'MSGE-33', 'perfil');
    }
    // Senha temporária é obrigatória ao sair de Outros para um perfil com acesso
    // (UC-02, FA-01), mesmo que a credencial antiga tenha sido mantida, e para
    // quem nunca teve credencial (cadastrado como Outros).
    const saindoDeOutros = atual.perfil === 'OUTROS' || !atual.credencial_acesso;
    if (!paraOutros && saindoDeOutros && !dados.senhaTemporaria) {
      throw ErroApi.validacao([itemErro('MSGE-01', 'senhaTemporaria')]);
    }
    if (await this.repositorio.emailEmUso(dados.email, id)) throw emailDuplicado();
    if (dados.perfil === 'ADMINISTRADOR' && (await this.repositorio.existeAdministrador(id))) {
      throw segundoAdministrador();
    }

    const hash = !paraOutros && dados.senhaTemporaria ? await this.senhas.gerarHash(dados.senhaTemporaria) : null;

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.repositorio.atualizar(
          id,
          { nome: dados.nome, cargo: dados.cargo, telefone: dados.telefone, email: dados.email, perfil: dados.perfil },
          tx,
        );
        if (paraOutros) {
          // Decisão do responsável (28/11/2026): a credencial é mantida, mas o
          // acesso é recusado. As sessões caem aqui; o login e a validação de
          // sessão recusam o perfil Outros.
          await this.sessoes.revogarDoFuncionario(id, tx);
        } else if (hash) {
          // Nova senha definida pelo Administrador: temporária, e as sessões atuais caem.
          await this.sessoes.revogarDoFuncionario(id, tx);
          await this.repositorio.definirSenhaTemporaria(id, hash, tx);
        }
      });
    } catch (erro) {
      traduzirUnicidade(erro);
    }
    return sucesso('MSGS-02');
  }

  /** UC-02, FA-02: inativa sem excluir e revoga sessões; reativar Outros não concede acesso. */
  async alterarStatus(id: bigint, corpo: unknown, autor: UsuarioSessao): Promise<RespostaOperacao> {
    const { status } = validar(schemaStatus, corpo);
    if (status === 'INATIVO' && id === autor.funcionarioId) throw autoInativacao();
    if (!(await this.repositorio.buscarPorId(id))) throw ErroApi.naoEncontrado();

    await this.prisma.$transaction(async (tx) => {
      await this.repositorio.atualizar(id, { status }, tx);
      if (status === 'INATIVO') await this.sessoes.revogarDoFuncionario(id, tx);
    });
    return sucesso(status === 'INATIVO' ? 'MSGS-03' : 'MSGS-04');
  }

  /**
   * Procedimento controlado para o primeiro Administrador:
   * só funciona sem Administrador ativo e gera uma senha temporária aleatória,
   * exibida uma única vez para quem executou o comando.
   */
  async criarAdministradorInicial(dados: {
    nome: string;
    email: string;
    telefone: string;
    cargo: string;
  }): Promise<{ codigoInterno: string; email: string; senhaTemporaria: string }> {
    if (await this.repositorio.existeAdministrador()) {
      throw new Error('Já existe um Administrador cadastrado. O sistema admite somente um.');
    }
    const senhaTemporaria = randomBytes(12).toString('base64url');
    const resultado = await this.criar({ ...dados, perfil: 'ADMINISTRADOR', senhaTemporaria });
    const criado = await this.obter(BigInt(resultado.id!));
    return { codigoInterno: criado.codigoInterno, email: criado.email, senhaTemporaria };
  }

  /**
   * Recuperação de acesso do Administrador pela linha de comando do servidor.
   * Só o Administrador redefine senhas pela tela e o sistema admite um único;
   * se ele esquecer a senha, ninguém mais consegue redefini-la. Gera uma senha
   * temporária aleatória (exibida uma vez), exige a troca no primeiro acesso e
   * derruba as sessões abertas, na mesma transação.
   */
  async redefinirSenhaAdministrador(): Promise<{ codigoInterno: string; nome: string; email: string; senhaTemporaria: string }> {
    const admin = await this.repositorio.buscarAdministrador();
    if (!admin) throw new Error('Não há Administrador cadastrado. Use o script criar-administrador.');
    if (admin.status !== 'ATIVO') throw new Error('O Administrador está inativo; a redefinição não devolveria o acesso.');
    const senhaTemporaria = randomBytes(12).toString('base64url');
    const hash = await this.senhas.gerarHash(senhaTemporaria);
    await this.prisma.$transaction(async (tx) => {
      await this.sessoes.revogarDoFuncionario(admin.id, tx);
      await this.repositorio.definirSenhaTemporaria(admin.id, hash, tx);
    });
    return { codigoInterno: admin.codigo_interno, nome: admin.nome, email: admin.email, senhaTemporaria };
  }
}
