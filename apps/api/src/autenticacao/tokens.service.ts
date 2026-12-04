import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

interface PayloadSessao {
  sid: string;
}

/**
 * JWT ligado à tabela `sessao` (RNF-02). O token só carrega o id da sessão; perfil, status e senha
 * temporária são lidos do banco a cada requisição.
 */
@Injectable()
export class TokensService {
  constructor(private readonly jwt: JwtService) {}

  assinar(sessaoId: string): Promise<string> {
    return this.jwt.signAsync({ sid: sessaoId } satisfies PayloadSessao);
  }

  /** Devolve o id da sessão, ou null se o token for inválido, adulterado ou expirado. */
  async lerSessao(token: string): Promise<string | null> {
    try {
      const payload = await this.jwt.verifyAsync<PayloadSessao>(token);
      return typeof payload.sid === 'string' && /^[0-9a-f-]{36}$/i.test(payload.sid)
        ? payload.sid
        : null;
    } catch {
      return null;
    }
  }
}
