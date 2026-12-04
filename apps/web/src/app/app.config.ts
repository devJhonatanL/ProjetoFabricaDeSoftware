import {
  provideHttpClient,
  withFetch,
  withInterceptors,
  withXsrfConfiguration,
} from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { routes } from './app.routes';
import { SessaoService } from './core/sessao.service';
import { sessaoInterceptor } from './core/sessao.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(
      withFetch(),
      // Envia o cookie XSRF-TOKEN no cabeçalho X-XSRF-TOKEN em toda escrita (proteção CSRF da API).
      withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }),
      withInterceptors([sessaoInterceptor]),
    ),
    // Descobre se já existe sessão antes da primeira navegação.
    provideAppInitializer(() => inject(SessaoService).carregar()),
  ],
};
