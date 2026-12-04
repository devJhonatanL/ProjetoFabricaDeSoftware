import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { sessaoInterceptor } from '../app/core/sessao.interceptor';
import { SessaoService, Usuario } from '../app/core/sessao.service';

export function configurarTeste(routes: Routes = [], providers: unknown[] = []): void {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      provideHttpClient(withInterceptors([sessaoInterceptor])),
      provideHttpClientTesting(),
      ...(providers as never[]),
    ],
  });
}

/** Simula /api/auth/me respondendo com o usuário informado. */
export async function autenticarComo(usuario: Partial<Usuario>): Promise<void> {
  const sessao = TestBed.inject(SessaoService);
  const http = TestBed.inject(HttpTestingController);
  const carregando = sessao.carregar();
  http.expectOne('/api/auth/me').flush({
    usuario: { id: '1', nome: 'Ana', perfil: 'ADMINISTRADOR', senhaTemporaria: false, ...usuario },
  });
  await carregando;
}

export const erroApi = (status: number, corpo: object) => ({ status, statusText: 'Erro', corpo });

/** Aguarda a resolução de promessas pendentes (respostas HTTP simuladas). */
export const aguardar = () => new Promise((resolver) => setTimeout(resolver, 0));
