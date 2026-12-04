import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { SessaoService } from './sessao.service';

/** Rotas de autenticação tratam os próprios erros (ex.: MSGE-21 no login). */
const ROTAS_DE_AUTENTICACAO = ['/api/auth/login', '/api/auth/me', '/api/auth/logout'];

/**
 * 401 (sessão expirada, revogada ou ausente): volta ao login com MSGE-28.
 * 403 MSGE-29 (senha temporária): leva para a troca de senha.
 */
export const sessaoInterceptor: HttpInterceptorFn = (requisicao, proximo) => {
  const sessao = inject(SessaoService);
  const router = inject(Router);

  return proximo(requisicao).pipe(
    catchError((erro: unknown) => {
      if (erro instanceof HttpErrorResponse && !ROTAS_DE_AUTENTICACAO.includes(requisicao.url)) {
        if (erro.status === 401) {
          sessao.encerrarLocalmente();
          void router.navigate(['/login'], { queryParams: { motivo: 'sessao-expirada' } });
        } else if (erro.status === 403 && erro.error?.codigo === 'MSGE-29') {
          void router.navigate(['/trocar-senha']);
        }
      }
      return throwError(() => erro);
    }),
  );
};
