import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { SessaoService } from '../../core/sessao.service';
import { TrocarSenha } from './trocar-senha';

describe('Tela de troca de senha (UC-01, FA-01)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await autenticarComo({ senhaTemporaria: true });
  });

  afterEach(() => http.verify());

  async function enviar(novaSenha: string, confirmacao: string) {
    const fixture = TestBed.createComponent(TrocarSenha);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    for (const [id, valor] of [['novaSenha', novaSenha], ['confirmacao', confirmacao]]) {
      const campo = tela.querySelector<HTMLInputElement>(`#${id}`)!;
      campo.value = valor;
      campo.dispatchEvent(new Event('input'));
    }
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    return { fixture, tela };
  }

  it('mostra o aviso MSGE-29 enquanto a senha é temporária', async () => {
    const fixture = TestBed.createComponent(TrocarSenha);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-teste="msgi-03"]')).not.toBeNull();
  });

  it('exibe o erro da API junto do campo de confirmação (MSGE-26)', async () => {
    const { fixture, tela } = await enviar('NovaSenha#1', 'Diferente#1');
    http.expectOne('/api/auth/trocar-senha').flush(
      {
        codigo: 'MSGE-26',
        mensagem: 'A confirmação não corresponde à nova senha.',
        campo: 'confirmacao',
        erros: [{ codigo: 'MSGE-26', mensagem: 'A confirmação não corresponde à nova senha.', campo: 'confirmacao' }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-confirmacao"]')?.textContent).toContain('não corresponde');
    expect(TestBed.inject(SessaoService).usuario()?.senhaTemporaria).toBe(true);
  });

  it('após MSGS-09, libera a sessão e volta ao início com a mensagem de sucesso', async () => {
    await enviar('NovaSenha#1', 'NovaSenha#1');
    http.expectOne('/api/auth/trocar-senha').flush({ codigo: 'MSGS-09', mensagem: 'Senha alterada com sucesso.' });
    await aguardar();

    expect(TestBed.inject(SessaoService).usuario()?.senhaTemporaria).toBe(false);
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/'], {
      state: { sucesso: 'Senha alterada com sucesso.' },
    });
  });
});
