import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, configurarTeste } from '../../../testes/apoio';
import { Login } from './login';

describe('Tela de login (UC-01)', () => {
  let http: HttpTestingController;
  let navegar: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  async function preencherEEnviar(tela: HTMLElement, fixture: { whenStable(): Promise<unknown> }) {
    const email = tela.querySelector<HTMLInputElement>('#email')!;
    const senha = tela.querySelector<HTMLInputElement>('#senha')!;
    email.value = 'ana@empresa.com';
    email.dispatchEvent(new Event('input'));
    senha.value = 'SenhaQualquer1';
    senha.dispatchEvent(new Event('input'));
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
  }

  it('mostra a mensagem genérica MSGE-21 da API e não navega', async () => {
    const fixture = TestBed.createComponent(Login);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();

    await preencherEEnviar(tela, fixture);
    const requisicao = http.expectOne('/api/auth/login');
    expect(requisicao.request.body).toEqual({ email: 'ana@empresa.com', senha: 'SenhaQualquer1' });
    requisicao.flush(
      { codigo: 'MSGE-21', mensagem: 'E-mail ou senha inválidos, ou usuário sem acesso ao sistema.' },
      { status: 401, statusText: 'Unauthorized' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-login"]')?.textContent).toContain('E-mail ou senha inválidos');
    expect(navegar).not.toHaveBeenCalled();
  });

  it('com senha temporária, leva direto à troca de senha', async () => {
    const fixture = TestBed.createComponent(Login);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();

    await preencherEEnviar(tela, fixture);
    http.expectOne('/api/auth/login').flush({
      usuario: { id: '7', nome: 'Ana', perfil: 'ATENDENTE', senhaTemporaria: true },
    });
    await aguardar();

    expect(navegar).toHaveBeenCalledWith(['/trocar-senha']);
  });
});
