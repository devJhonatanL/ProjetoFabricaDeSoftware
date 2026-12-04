import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Perfil } from './api';
import { SessaoService } from './sessao.service';

/** Exige sessão; com senha temporária, só a tela de troca fica acessível (UC-01, FA-01). */
export const autenticadoGuard: CanActivateFn = (_rota, estado) => {
  const sessao = inject(SessaoService);
  const router = inject(Router);
  const usuario = sessao.usuario();
  if (!usuario) return router.createUrlTree(['/login']);
  if (usuario.senhaTemporaria && estado.url !== '/trocar-senha') {
    return router.createUrlTree(['/trocar-senha']);
  }
  return true;
};

/** Esconde telas de outros perfis. A API também nega (403), mesmo por URL direta. */
export function perfilGuard(...perfis: Perfil[]): CanActivateFn {
  return () => {
    const sessao = inject(SessaoService);
    return sessao.temPerfil(...perfis) ? true : inject(Router).createUrlTree(['/']);
  };
}

/** A tela de login não aparece para quem já está autenticado. */
export const visitanteGuard: CanActivateFn = () => {
  const sessao = inject(SessaoService);
  return sessao.autenticado() ? inject(Router).createUrlTree(['/']) : true;
};
