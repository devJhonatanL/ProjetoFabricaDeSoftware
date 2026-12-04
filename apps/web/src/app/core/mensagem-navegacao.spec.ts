import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { aguardar } from '../../testes/apoio';
import { consumirMensagemSucesso } from './mensagem-navegacao';

@Component({ template: '<p>{{ sucesso }}</p>' })
class Destino {
  readonly sucesso = consumirMensagemSucesso();
}

describe('Mensagem de sucesso entre telas', () => {
  it('é exibida uma vez e retirada do histórico, para não reaparecer ao recarregar', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'destino', component: Destino }])] });
    const harness = await RouterTestingHarness.create();

    await TestBed.inject(Router).navigate(['/destino'], { state: { sucesso: 'Cadastro realizado com sucesso.' } });
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Cadastro realizado com sucesso.');

    await aguardar();
    expect(history.state?.sucesso).toBeUndefined();
  });
});
