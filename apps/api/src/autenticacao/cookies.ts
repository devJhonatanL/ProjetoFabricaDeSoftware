import type { CookieOptions, Response } from 'express';

/** Cookie HttpOnly com o JWT da sessão: o JavaScript da página não consegue lê-lo. */
export const COOKIE_SESSAO = 'sessao_os';
/** Token anti-CSRF (double submit). O Angular lê este cookie e o devolve no cabeçalho. */
export const COOKIE_XSRF = 'XSRF-TOKEN';
export const CABECALHO_XSRF = 'x-xsrf-token';

function opcoesSessao(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SEGURO === 'true',
    sameSite: 'strict',
    path: '/api',
  };
}

export function definirCookieSessao(resposta: Response, token: string): void {
  // Sem maxAge: cookie de sessão do navegador. A validade real é conferida no banco.
  resposta.cookie(COOKIE_SESSAO, token, opcoesSessao());
}

export function limparCookieSessao(resposta: Response): void {
  resposta.clearCookie(COOKIE_SESSAO, opcoesSessao());
}

export function opcoesCookieXsrf(): CookieOptions {
  return {
    httpOnly: false,
    secure: process.env.COOKIE_SEGURO === 'true',
    sameSite: 'strict',
    path: '/',
  };
}
