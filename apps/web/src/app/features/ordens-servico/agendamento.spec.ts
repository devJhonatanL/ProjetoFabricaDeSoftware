import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { DetalheOs } from './detalhe-os';
import { FormAgendamento } from './form-agendamento';
import { OsDetalhe } from './os-api.service';

const base: OsDetalhe = {
  numero: 'OS-2026-0001',
  status: 'ABERTA',
  prioridade: null,
  dataAbertura: '2026-11-28T13:30:00.000Z',
  servicoSolicitado: 'Instalação',
  descricao: 'Instalar fibra.',
  enderecoAtendimento: 'Rua da Instalação, 10',
  justificativaCancelamento: null,
  cliente: { nomeOuRazaoSocial: 'José da Silva', telefone: '62999990000' },
  contratacao: { id: '9', plano: { id: '1', nome: 'Fibra 300' }, tipoServico: { id: '10', nome: 'Fibra' } },
  agendamento: null,
  execucao: null,
  historico: [],
};
const agendada: OsDetalhe = {
  ...base,
  status: 'AGENDADA',
  prioridade: 'BAIXA',
  agendamento: { tecnico: { id: '5', nome: 'Carlos Técnico' }, dataVisita: '2026-12-05', horarioVisita: '14:30', observacoes: null },
};
const tecnicos = { itens: [{ id: '5', nome: 'Carlos Técnico' }, { id: '6', nome: 'Dora Técnica' }] };

describe('Agendamento na tela da OS (UC-13)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function preencher(tela: HTMLElement, id: string, valor: string): void {
    const campo = tela.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)!;
    campo.value = valor;
    campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input'));
  }

  async function abrirForm(modo: 'agendar' | 'reagendar', os: OsDetalhe) {
    const fixture = TestBed.createComponent(FormAgendamento);
    fixture.componentRef.setInput('modo', modo);
    fixture.componentRef.setInput('os', os);
    const concluido = vi.fn();
    fixture.componentInstance.concluido.subscribe(concluido);
    await fixture.whenStable();
    http.expectOne('/api/tecnicos').flush(tecnicos);
    await aguardar();
    await fixture.whenStable();
    return { fixture, tela: fixture.nativeElement as HTMLElement, concluido };
  }

  it('agendar envia técnico, data, horário e prioridade por POST e devolve MSGS-08', async () => {
    await autenticarComo({ perfil: 'SUPERVISOR_TECNICO' });
    const { tela, concluido } = await abrirForm('agendar', base);
    expect(tela.querySelector('#motivo')).toBeNull();
    // Prioridade obrigatória (decisão do responsável): não há opção "Não definida".
    const opcoes = [...tela.querySelectorAll<HTMLOptionElement>('#prioridade option')];
    expect(opcoes.map((o) => o.textContent?.trim())).toEqual(['Selecione', 'Baixa', 'Média', 'Alta']);
    expect(opcoes[0].disabled).toBe(true);
    preencher(tela, 'tecnicoId', '6');
    preencher(tela, 'dataVisita', '05/12/2026');
    preencher(tela, 'horarioVisita', '14:30');
    preencher(tela, 'prioridade', 'ALTA');

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/ordens-servico/OS-2026-0001/agendamento');
    expect(requisicao.request.method).toBe('POST');
    expect(requisicao.request.body).toEqual({
      tecnicoId: '6',
      dataVisita: '2026-12-05',
      horarioVisita: '14:30',
      prioridade: 'ALTA',
      observacoes: '',
    });
    requisicao.flush({ codigo: 'MSGS-08', mensagem: 'Ordem de serviço agendada com sucesso.' });
    await aguardar();
    expect(concluido).toHaveBeenCalledWith('Ordem de serviço agendada com sucesso.');
  });

  it('mostra MSGE-24 junto do técnico e não fecha o formulário', async () => {
    await autenticarComo({ perfil: 'SUPERVISOR_TECNICO' });
    const { fixture, tela, concluido } = await abrirForm('agendar', base);
    preencher(tela, 'tecnicoId', '5');
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    http.expectOne('/api/ordens-servico/OS-2026-0001/agendamento').flush(
      { codigo: 'MSGE-24', mensagem: 'Selecione um técnico ativo com perfil Técnico.', campo: 'tecnicoId' },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="erro-tecnico"]')?.textContent).toContain('técnico ativo');
    expect(concluido).not.toHaveBeenCalled();
  });

  it('reagendar começa com a visita atual, exige motivo e envia por PATCH', async () => {
    await autenticarComo({ perfil: 'SUPERVISOR_TECNICO' });
    const { tela, concluido } = await abrirForm('reagendar', agendada);
    expect(tela.querySelector<HTMLInputElement>('#dataVisita')!.value).toBe('05/12/2026');
    expect(tela.querySelector<HTMLInputElement>('#horarioVisita')!.value).toBe('14:30');
    preencher(tela, 'dataVisita', '10/12/2026');
    preencher(tela, 'motivo', 'Cliente pediu outra data');

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/ordens-servico/OS-2026-0001/agendamento');
    expect(requisicao.request.method).toBe('PATCH');
    expect(requisicao.request.body).toMatchObject({
      tecnicoId: '5',
      dataVisita: '2026-12-10',
      horarioVisita: '14:30',
      prioridade: 'BAIXA',
      motivo: 'Cliente pediu outra data',
    });
    requisicao.flush({ codigo: 'MSGS-07', mensagem: 'Visita reagendada com sucesso.' });
    await aguardar();
    expect(concluido).toHaveBeenCalledWith('Visita reagendada com sucesso.');
  });

  describe('botões no detalhe conforme perfil e status', () => {
    async function detalhe(perfil: string, os: OsDetalhe, aba?: string) {
      await autenticarComo({ perfil: perfil as never });
      const fixture = TestBed.createComponent(DetalheOs);
      fixture.componentRef.setInput('numero', 'OS-2026-0001');
      await fixture.whenStable();
      http.expectOne('/api/ordens-servico/OS-2026-0001').flush(os);
      await aguardar();
      await fixture.whenStable();
      const tela = fixture.nativeElement as HTMLElement;
      if (aba) {
        tela.querySelector<HTMLButtonElement>(`[data-teste="aba-${aba}"]`)!.click();
        await fixture.whenStable();
      }
      return tela;
    }

    it('Supervisor vê "Agendar" em OS Aberta e "Reagendar" em OS Agendada', async () => {
      expect((await detalhe('SUPERVISOR_TECNICO', base)).querySelector('[data-teste="agendar"]')).not.toBeNull();
      TestBed.resetTestingModule();
      configurarTeste();
      http = TestBed.inject(HttpTestingController);
      const tela = await detalhe('SUPERVISOR_TECNICO', agendada, 'agendamento');
      expect(tela.querySelector('[data-teste="reagendar"]')).not.toBeNull();
      expect(tela.querySelector('[data-teste="agendamento"]')?.textContent).toContain('05/12/2026 às 14:30');
    });

    it.each(['ATENDENTE', 'TECNICO', 'GESTOR'])('%s não vê os comandos de agenda', async (perfil) => {
      const tela = await detalhe(perfil, base);
      expect(tela.querySelector('[data-teste="agendar"]')).toBeNull();
      expect(tela.querySelector('[data-teste="reagendar"]')).toBeNull();
    });
  });
});
