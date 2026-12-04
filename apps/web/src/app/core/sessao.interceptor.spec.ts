import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { autenticarComo, configurarTeste } from '../../testes/apoio';
import { SessaoService } from './sessao.service';

describe('Interceptor de sessão', () => {
  let http: HttpTestingController;
  let navegar: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  it('401 em operação encerra a sessão local e leva ao login com aviso de expiração (MSGE-28)', async () => {
    await autenticarComo({});
    const requisicao = firstValueFrom(TestBed.inject(HttpClient).get('/api/funcionarios'));
    http.expectOne('/api/funcionarios').flush({ codigo: 'MSGE-28' }, { status: 401, statusText: 'Unauthorized' });

    await expect(requisicao).rejects.toBeTruthy();
    expect(TestBed.inject(SessaoService).autenticado()).toBe(false);
    expect(navegar).toHaveBeenCalledWith(['/login'], { queryParams: { motivo: 'sessao-expirada' } });
  });

  it('403 MSGE-29 leva à troca de senha', async () => {
    const requisicao = firstValueFrom(TestBed.inject(HttpClient).get('/api/funcionarios'));
    http.expectOne('/api/funcionarios').flush({ codigo: 'MSGE-29' }, { status: 403, statusText: 'Forbidden' });

    await expect(requisicao).rejects.toBeTruthy();
    expect(navegar).toHaveBeenCalledWith(['/trocar-senha']);
  });

  it('401 do próprio login não redireciona (a tela mostra MSGE-21)', async () => {
    const requisicao = firstValueFrom(TestBed.inject(HttpClient).post('/api/auth/login', {}));
    http.expectOne('/api/auth/login').flush({ codigo: 'MSGE-21' }, { status: 401, statusText: 'Unauthorized' });

    await expect(requisicao).rejects.toBeTruthy();
    expect(navegar).not.toHaveBeenCalled();
  });
});
