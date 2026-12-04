import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErroApi } from '../common/erro-api.js';
import { COOKIE_SESSAO } from './cookies.js';
import {
  CHAVE_PERFIS,
  CHAVE_PUBLICO,
  CHAVE_SENHA_TEMPORARIA,
  QUALQUER_PERFIL,
  RequisicaoAutenticada,
} from './decoradores.js';
import { SessoesService } from './sessoes.service.js';
import { TokensService } from './tokens.service.js';

/**
 * Guard global. Ordem das verificações em toda rota não pública:
 * 1. JWT válido no cookie; 2. sessão ativa, dentro dos 30 minutos, de
 * funcionário ativo e com acesso (conferido no banco); 3. senha temporária
 * só libera as rotas de troca; 4. perfil declarado na rota (nega por padrão).
 */
@Injectable()
export class AutenticacaoGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly sessoes: SessoesService,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const alvos = [contexto.getHandler(), contexto.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvos)) return true;

    const requisicao = contexto.switchToHttp().getRequest<RequisicaoAutenticada>();
    const token = (requisicao.cookies as Record<string, string | undefined>)[COOKIE_SESSAO];
    const sessaoId = token ? await this.tokens.lerSessao(token) : null;
    const usuario = sessaoId ? await this.sessoes.validarERenovar(sessaoId) : null;
    if (!usuario) throw ErroApi.sessaoExpirada();
    requisicao.usuario = usuario;

    const permiteTemporaria = this.reflector.getAllAndOverride<boolean>(CHAVE_SENHA_TEMPORARIA, alvos);
    if (usuario.senhaTemporaria && !permiteTemporaria) {
      throw new ErroApi(HttpStatus.FORBIDDEN, 'MSGE-29');
    }

    const perfis = this.reflector.getAllAndOverride<string[] | undefined>(CHAVE_PERFIS, alvos);
    const autorizado =
      perfis !== undefined && (perfis.includes(QUALQUER_PERFIL) || perfis.includes(usuario.perfil));
    if (!autorizado) throw ErroApi.semPermissao();
    return true;
  }
}
