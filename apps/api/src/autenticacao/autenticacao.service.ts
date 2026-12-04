import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ErroApi, itemErro } from '../common/erro-api.js';
import { senha, validar } from '../common/validacao.js';
import { PrismaService } from '../database/prisma.service.js';
import type { UsuarioSessao } from './decoradores.js';
import { SenhasService } from './senhas.service.js';
import { SessoesService } from './sessoes.service.js';
import { TokensService } from './tokens.service.js';

export interface UsuarioResposta {
  id: string;
  nome: string;
  perfil: string;
  senhaTemporaria: boolean;
}

const schemaLogin = z.object({
  email: z.string({ error: 'MSGE-01' }).trim().min(1, 'MSGE-01'),
  senha: z.string({ error: 'MSGE-01' }).min(1, 'MSGE-01'),
});

const schemaTrocaSenha = z
  .object({
    novaSenha: senha(),
    confirmacao: z.string({ error: 'MSGE-01' }).min(1, 'MSGE-01'),
  })
  .refine((dados) => dados.novaSenha === dados.confirmacao, {
    message: 'MSGE-26',
    path: ['confirmacao'],
  });

@Injectable()
export class AutenticacaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly senhas: SenhasService,
    private readonly sessoes: SessoesService,
    private readonly tokens: TokensService,
  ) {}

  /**
   * UC-01. Falhas (e-mail inexistente, senha errada, inativo, Outros, sem
   * credencial) recebem a mesma resposta MSGE-21 e o mesmo custo de bcrypt.
   */
  async entrar(corpo: unknown): Promise<{ token: string; usuario: UsuarioResposta }> {
    const dados = validar(schemaLogin, corpo);
    const funcionario = await this.prisma.funcionario.findFirst({
      where: { email: { equals: dados.email, mode: 'insensitive' } },
      include: { credencial_acesso: true },
    });
    const credencial = funcionario?.credencial_acesso;
    const senhaConfere = await this.senhas.conferir(dados.senha, credencial?.senha_hash);

    if (
      !funcionario ||
      !credencial ||
      !senhaConfere ||
      funcionario.status !== 'ATIVO' ||
      funcionario.perfil === 'OUTROS'
    ) {
      throw new ErroApi(HttpStatus.UNAUTHORIZED, 'MSGE-21');
    }

    const sessaoId = await this.sessoes.criar(credencial.id);
    return {
      token: await this.tokens.assinar(sessaoId),
      usuario: {
        id: funcionario.id.toString(),
        nome: funcionario.nome,
        perfil: funcionario.perfil,
        senhaTemporaria: credencial.senha_temporaria,
      },
    };
  }

  /**
   * UC-01, FA-01. Grava o novo hash, retira a marca de temporária e troca a
   * sessão (a anterior é revogada) na mesma transação.
   */
  async trocarSenha(usuario: UsuarioSessao, corpo: unknown): Promise<{ token: string }> {
    const dados = validar(schemaTrocaSenha, corpo);
    const credencial = await this.prisma.credencial_acesso.findUniqueOrThrow({
      where: { id: usuario.credencialId },
    });
    if (await this.senhas.conferir(dados.novaSenha, credencial.senha_hash)) {
      throw ErroApi.validacao([itemErro('MSGE-25', 'novaSenha')]);
    }
    const novoHash = await this.senhas.gerarHash(dados.novaSenha);

    const sessaoId = await this.prisma.$transaction(async (tx) => {
      await tx.credencial_acesso.update({
        where: { id: credencial.id },
        data: { senha_hash: novoHash, senha_temporaria: false },
      });
      await this.sessoes.revogar(usuario.sessaoId, tx);
      return this.sessoes.criar(credencial.id, tx);
    });
    return { token: await this.tokens.assinar(sessaoId) };
  }

  /** Revoga a sessão do token, se ele ainda for válido. Sair é sempre permitido. */
  async sair(token: string | undefined): Promise<void> {
    const sessaoId = token ? await this.tokens.lerSessao(token) : null;
    if (sessaoId) await this.sessoes.revogar(sessaoId);
  }

  usuarioAtual(usuario: UsuarioSessao): UsuarioResposta {
    return {
      id: usuario.funcionarioId.toString(),
      nome: usuario.nome,
      perfil: usuario.perfil,
      senhaTemporaria: usuario.senhaTemporaria,
    };
  }
}
