import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { perfil_acesso } from '../generated/prisma/enums.js';

/** Dados do usuário obtidos da sessão validada no banco a cada requisição. */
export interface UsuarioSessao {
  funcionarioId: bigint;
  credencialId: bigint;
  sessaoId: string;
  nome: string;
  perfil: perfil_acesso;
  senhaTemporaria: boolean;
}

export type RequisicaoAutenticada = Request & { usuario?: UsuarioSessao };

export const CHAVE_PUBLICO = 'rota-publica';
export const CHAVE_PERFIS = 'perfis-permitidos';
export const CHAVE_SENHA_TEMPORARIA = 'permite-senha-temporaria';
export const QUALQUER_PERFIL = 'QUALQUER_PERFIL_COM_ACESSO';

/** Rota sem sessão (login, saúde). */
export const Publico = () => SetMetadata(CHAVE_PUBLICO, true);

/**
 * Perfis autorizados. Toda rota não pública precisa declarar seus perfis:
 * rota sem declaração é negada (negar por padrão).
 */
export const Perfis = (...perfis: perfil_acesso[]) => SetMetadata(CHAVE_PERFIS, perfis);

/** Qualquer perfil com acesso ao sistema (Outros nunca tem sessão). */
export const QualquerPerfil = () => SetMetadata(CHAVE_PERFIS, [QUALQUER_PERFIL]);

/** Rota liberada enquanto a senha temporária não foi trocada (UC-01, FA-01). */
export const PermiteSenhaTemporaria = () => SetMetadata(CHAVE_SENHA_TEMPORARIA, true);

/** Usuário autenticado; o autor das operações vem sempre daqui, nunca do corpo. */
export const UsuarioAtual = createParamDecorator(
  (_dados: unknown, contexto: ExecutionContext): UsuarioSessao => {
    const requisicao = contexto.switchToHttp().getRequest<RequisicaoAutenticada>();
    if (!requisicao.usuario) throw new Error('UsuarioAtual usado em rota sem autenticação.');
    return requisicao.usuario;
  },
);
