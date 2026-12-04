import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ErroApi } from '../common/erro-api.js';
import { CABECALHO_XSRF, COOKIE_XSRF, opcoesCookieXsrf } from './cookies.js';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Garante que o navegador tenha um token XSRF antes da primeira operação de escrita. */
export function emitirTokenXsrf(requisicao: Request, resposta: Response, proximo: NextFunction): void {
  const cookies = requisicao.cookies as Record<string, string | undefined>;
  if (!cookies[COOKIE_XSRF]) {
    resposta.cookie(COOKIE_XSRF, randomBytes(32).toString('base64url'), opcoesCookieXsrf());
  }
  proximo();
}

/**
 * Proteção CSRF por double submit: em métodos de escrita, o cabeçalho
 * X-XSRF-TOKEN deve ser igual ao cookie XSRF-TOKEN. Um site de terceiros não
 * consegue ler o cookie, então não consegue montar o cabeçalho.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(contexto: ExecutionContext): boolean {
    const requisicao = contexto.switchToHttp().getRequest<Request>();
    if (METODOS_SEGUROS.has(requisicao.method)) return true;

    const cookie = (requisicao.cookies as Record<string, string | undefined>)[COOKIE_XSRF];
    const cabecalho = requisicao.header(CABECALHO_XSRF);
    if (!cookie || !cabecalho) throw ErroApi.semPermissao();

    const a = Buffer.from(cookie);
    const b = Buffer.from(cabecalho);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw ErroApi.semPermissao();
    return true;
  }
}
