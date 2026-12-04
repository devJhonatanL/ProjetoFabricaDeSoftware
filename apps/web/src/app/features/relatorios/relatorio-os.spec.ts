import { HttpTestingController } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { autenticadoGuard, perfilGuard } from '../../core/guards';
import { RelatorioOs } from './relatorio-os';

const relatorio = {
  filtros: { dataInicial: '2026-11-01', dataFinal: '2026-11-30', status: null },
  totais: { ABERTA: 0, AGENDADA: 0, EM_ATENDIMENTO: 0, CONCLUIDA: 1, CANCELADA: 1 },
  total: 2,
  itens: [
    {
      numero: 'OS-2026-0001',
      dataAbertura: '2026-11-01T03:00:00.000Z',
      cliente: 'José da Silva',
      servicoSolicitado: 'Instalação',
      status: 'CONCLUIDA',
      prioridade: 'ALTA',
      tecnico: 'Carlos',
      dataConclusao: '2026-11-05',
    },
    {
      numero: 'OS-2026-0002',
      dataAbertura: '2026-12-01T02:59:00.000Z',
      cliente: 'José da Silva',
      servicoSolicitado: 'Reparo',
      status: 'CANCELADA',
      prioridade: null,
      tecnico: null,
      dataConclusao: null,
    },
  ],
};

describe('Relatório de OS (UC-21)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    await autenticarComo({ perfil: 'GESTOR' });
  });

  afterEach(() => http.verify());

  function preencher(tela: HTMLElement, id: string, valor: string): void {
    const campo = tela.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
    campo.value = valor;
    campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input'));
  }

  async function gerado() {
    const fixture = TestBed.createComponent(RelatorioOs);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    preencher(tela, 'dataInicial', '01/11/2026');
    preencher(tela, 'dataFinal', '30/11/2026');
    tela.querySelector<HTMLButtonElement>('form button[type=submit]')!.click();
    const requisicao = http.expectOne((r) => r.url === '/api/relatorios/ordens-servico');
    expect(requisicao.request.params.get('dataInicial')).toBe('2026-11-01');
    expect(requisicao.request.params.get('dataFinal')).toBe('2026-11-30');
    expect(requisicao.request.params.has('status')).toBe(false); // "Todos"
    requisicao.flush(relatorio);
    await aguardar();
    await fixture.whenStable();
    return { fixture, tela };
  }

  it('gera o resumo com filtros aplicados, totais por status e a lista completa', async () => {
    const { tela } = await gerado();
    expect(tela.querySelector('[data-teste="filtros-alterados"]')).toBeNull();
    expect(tela.querySelector('[data-teste="filtros-aplicados"]')?.textContent).toContain('01/11/2026 a 30/11/2026');
    expect(tela.querySelector('[data-teste="filtros-aplicados"]')?.textContent).toContain('Todos');
    expect(tela.querySelector('[data-teste="total"]')?.textContent).toBe('2');
    expect(tela.querySelector('[data-teste="totais"]')?.textContent).toContain('Concluída1');
    expect(tela.querySelectorAll('[data-teste="lista"] tbody tr')).toHaveLength(2);
    // Data/hora no horário de Brasília: 01/12 02:59 UTC = 30/11 23:59.
    expect(tela.textContent).toContain('30/11/2026, 23:59');
  });

  it('mostra MSGE-14 junto da data inicial e mantém os filtros', async () => {
    const fixture = TestBed.createComponent(RelatorioOs);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    preencher(tela, 'dataInicial', '01/12/2026');
    preencher(tela, 'dataFinal', '01/11/2026');
    tela.querySelector<HTMLButtonElement>('form button[type=submit]')!.click();
    http
      .expectOne((r) => r.url === '/api/relatorios/ordens-servico')
      .flush({ codigo: 'MSGE-14', mensagem: 'Informe um período válido.', campo: 'dataInicial' }, { status: 400, statusText: 'Bad Request' });
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-dataInicial"]')?.textContent).toBe('Informe um período válido.');
    expect(tela.querySelector<HTMLInputElement>('#dataInicial')!.value).toBe('01/12/2026');
    expect(tela.querySelector('[data-teste="pdf"]')).toBeNull(); // sem relatório, sem impressão/PDF
  });

  it('resultado vazio mostra MSGE-27', async () => {
    const fixture = TestBed.createComponent(RelatorioOs);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    preencher(tela, 'dataInicial', '01/01/2025');
    preencher(tela, 'dataFinal', '31/01/2025');
    tela.querySelector<HTMLButtonElement>('form button[type=submit]')!.click();
    http.expectOne((r) => r.url === '/api/relatorios/ordens-servico').flush({
      ...relatorio,
      itens: [],
      total: 0,
      mensagem: 'Nenhum registro encontrado para os filtros informados.',
    });
    await aguardar();
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="vazio"]')?.textContent).toContain('Nenhum registro encontrado');
  });

  it('PDF usa os filtros do relatório exibido, mesmo que o formulário tenha mudado depois', async () => {
    const { fixture, tela } = await gerado();
    preencher(tela, 'dataFinal', '31/12/2026'); // alteração ainda não consultada
    preencher(tela, 'status', 'CONCLUIDA');
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="filtros-alterados"]')?.textContent).toContain('ainda não foram aplicados');
    const criarUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:teste');
    const clicar = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    tela.querySelector<HTMLButtonElement>('[data-teste="pdf"]')!.click();
    const requisicao = http.expectOne((r) => r.url === '/api/relatorios/ordens-servico/pdf');
    expect(requisicao.request.params.get('dataFinal')).toBe('2026-11-30');
    expect(requisicao.request.params.has('status')).toBe(false);
    requisicao.flush(new Blob(['%PDF-1.3'], { type: 'application/pdf' }), {
      headers: { 'Content-Disposition': 'attachment; filename="relatorio-os_2026-11-01_a_2026-11-30.pdf"' },
    });
    await aguardar();
    await fixture.whenStable();

    expect(criarUrl).toHaveBeenCalled();
    expect(clicar).toHaveBeenCalled();
    expect(tela.querySelector('[data-teste="erro"]')).toBeNull();
    criarUrl.mockRestore();
    clicar.mockRestore();
  });

  it('falha na geração do PDF mostra MSGE-23 e mantém o relatório para nova tentativa', async () => {
    const { fixture, tela } = await gerado();
    tela.querySelector<HTMLButtonElement>('[data-teste="pdf"]')!.click();
    http.expectOne((r) => r.url === '/api/relatorios/ordens-servico/pdf').flush(
      new Blob([JSON.stringify({ codigo: 'MSGE-23', mensagem: 'Não foi possível gerar a impressão ou o PDF. Tente novamente.' })], {
        type: 'application/json',
      }),
      { status: 500, statusText: 'Erro' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro"]')?.textContent).toContain('Não foi possível gerar a impressão ou o PDF');
    expect(tela.querySelectorAll('[data-teste="lista"] tbody tr')).toHaveLength(2);
  });

  it('Imprimir abre a impressão do navegador com o resumo exibido', async () => {
    const { tela } = await gerado();
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    tela.querySelector<HTMLButtonElement>('[data-teste="imprimir"]')!.click();
    expect(imprimir).toHaveBeenCalled();
    imprimir.mockRestore();
  });
});

@Component({ template: 'tela' })
class Tela {}

describe('Acesso à tela de relatórios', () => {
  it.each([
    ['GESTOR', '/relatorios'],
    ['ADMINISTRADOR', '/relatorios'],
    ['ATENDENTE', '/'],
    ['SUPERVISOR_TECNICO', '/'],
    ['TECNICO', '/'],
  ] as const)('%s → %s', async (perfil, destino) => {
    configurarTeste([
      {
        path: '',
        canActivate: [autenticadoGuard],
        children: [
          { path: '', component: Tela },
          { path: 'relatorios', component: Tela, canActivate: [perfilGuard('ADMINISTRADOR', 'GESTOR')] },
        ],
      },
    ]);
    await autenticarComo({ perfil });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/relatorios');
    expect(TestBed.inject(Router).url).toBe(destino);
  });
});
