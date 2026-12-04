import { HttpTestingController } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { autenticarComo, configurarTeste } from '../../testes/apoio';
import { autenticadoGuard, perfilGuard } from './guards';

@Component({ template: 'tela' })
class Tela {}

const rotas = [
  { path: 'login', component: Tela },
  {
    path: '',
    canActivate: [autenticadoGuard],
    children: [
      { path: '', component: Tela },
      { path: 'trocar-senha', component: Tela },
      { path: 'funcionarios', component: Tela, canActivate: [perfilGuard('ADMINISTRADOR')] },
    ],
  },
];

describe('Guards de navegação', () => {
  beforeEach(() => configurarTeste(rotas));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('sem sessão, qualquer tela leva ao login', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/funcionarios');
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it('com senha temporária, só a tela de troca de senha fica acessível', async () => {
    await autenticarComo({ senhaTemporaria: true });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/funcionarios');
    expect(TestBed.inject(Router).url).toBe('/trocar-senha');
  });

  it('perfil sem permissão volta ao início', async () => {
    await autenticarComo({ perfil: 'TECNICO' });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/funcionarios');
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('Administrador acessa funcionários', async () => {
    await autenticarComo({ perfil: 'ADMINISTRADOR' });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/funcionarios');
    expect(TestBed.inject(Router).url).toBe('/funcionarios');
  });
});
