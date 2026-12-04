import { HttpTestingController } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../testes/apoio';
import { App } from './app';
import { SessaoService } from './core/sessao.service';

let criacoes = 0;
@Component({ template: 'página' })
class Pagina {
  constructor() {
    criacoes += 1;
  }
}

describe('Estrutura da aplicação (layout com menu lateral)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    criacoes = 0;
    localStorage.clear();
    configurarTeste([{ path: '**', component: Pagina }]);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function montar(perfil: string) {
    await autenticarComo({ perfil: perfil as never, nome: 'Ana Paula Souza' });
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/ordens-servico');
    await fixture.whenStable();
    return { fixture, tela: fixture.nativeElement as HTMLElement };
  }

  const itensMenu = (tela: HTMLElement) => [...tela.querySelectorAll('.sidebar-item .rotulo-menu')].map((e) => e.textContent!.trim());

  it.each([
    ['ADMINISTRADOR', ['Início', 'Ordens de serviço', 'Clientes', 'Contratações', 'Catálogo', 'Relatórios', 'Funcionários']],
    ['ATENDENTE', ['Início', 'Ordens de serviço', 'Clientes', 'Contratações', 'Catálogo']],
    ['TECNICO', ['Início', 'Ordens de serviço', 'Catálogo']],
    ['GESTOR', ['Início', 'Ordens de serviço', 'Clientes', 'Contratações', 'Catálogo', 'Relatórios']],
  ])('%s vê só os itens permitidos no menu lateral (Perfis de acesso fora do menu)', async (perfil, esperado) => {
    const { tela } = await montar(perfil);
    expect(itensMenu(tela)).toEqual(esperado);
    // Grupos sem itens somem.
    const grupos = [...tela.querySelectorAll('.sidebar-titulo')].map((e) => e.textContent);
    expect(grupos.includes('ADMINISTRAÇÃO')).toBe(perfil === 'ADMINISTRADOR');
  });

  it('mostra iniciais, nome, perfil e o contexto da seção na barra superior', async () => {
    const { tela } = await montar('SUPERVISOR_TECNICO');
    expect(tela.querySelector('.iniciais')?.textContent).toBe('AS');
    expect(tela.querySelector('[data-teste="contexto"]')?.textContent).toBe('Trabalho / Ordens de serviço');
  });

  it('recolher o menu é lembrado no navegador', async () => {
    const { fixture, tela } = await montar('GESTOR');
    tela.querySelector<HTMLButtonElement>('[data-teste="recolher"]')!.click();
    await fixture.whenStable();
    expect(tela.querySelector('.app-shell')!.classList.contains('recolhida')).toBe(true);
    expect(localStorage.getItem('sistema-os:v1:menu-recolhido')).toBe('1');
  });

  it('ao sair, a página aberta não é recriada (evita consultas sem sessão) e o menu some', async () => {
    const { fixture, tela } = await montar('GESTOR');
    expect(criacoes).toBe(1);
    TestBed.inject(SessaoService).encerrarLocalmente();
    await fixture.whenStable();
    await aguardar();
    expect(tela.querySelector('.sidebar')).toBeNull();
    expect(tela.querySelector('.marca-acesso')).not.toBeNull();
    expect(criacoes).toBe(1);
  });

  it('com senha temporária, não há menu nem atalhos operacionais, só a opção de sair', async () => {
    await autenticarComo({ perfil: 'ATENDENTE', senhaTemporaria: true });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;
    expect(tela.querySelector('.sidebar')).toBeNull();
    expect(tela.querySelector('.sair-acesso button')?.textContent).toBe('Sair');
  });
});
