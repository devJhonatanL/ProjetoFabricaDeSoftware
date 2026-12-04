import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { ConfirmacaoService } from '../../core/confirmacao.service';
import { AcoesOs } from './acoes-os';
import { OsDetalhe } from './os-api.service';

/** O usuário de teste tem id "1"; o técnico atribuído nas OS abaixo também. */
const agendamento = { tecnico: { id: '1', nome: 'Carlos' }, dataVisita: '2026-12-05', horarioVisita: '09:00', observacoes: null };
const base: OsDetalhe = {
  numero: 'OS-2026-0001',
  status: 'ABERTA',
  prioridade: 'MEDIA',
  dataAbertura: '2026-11-28T13:30:00.000Z',
  servicoSolicitado: 'Instalação',
  descricao: 'Instalar fibra.',
  enderecoAtendimento: 'Rua da Instalação, 10',
  justificativaCancelamento: null,
  cliente: { nomeOuRazaoSocial: 'José', telefone: '62999990000' },
  contratacao: { id: '9', plano: { id: '1', nome: 'Fibra 300' }, tipoServico: { id: '10', nome: 'Fibra' } },
  agendamento: null,
  execucao: null,
  historico: [],
};
const comStatus = (status: OsDetalhe['status'], extra: Partial<OsDetalhe> = {}): OsDetalhe => ({
  ...base,
  status,
  agendamento: status === 'ABERTA' ? null : agendamento,
  ...extra,
});

const execucaoBase = {
  inicio: '2026-12-05T12:00:00.000Z',
  atividades: null,
  observacoes: null,
  resultado: null as string | null,
  dataConclusao: null,
  horaConclusao: null,
  materiais: [],
};

describe('Ações do ciclo de vida da OS (UC-14, UC-15, UC-18 e UC-20)', () => {
  let http: HttpTestingController;
  let confirmar: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    confirmar = vi.fn().mockReturnValue(true);
    configurarTeste([], [{ provide: ConfirmacaoService, useValue: { confirmar } }]);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function montar(os: OsDetalhe) {
    const fixture = TestBed.createComponent(AcoesOs);
    fixture.componentRef.setInput('os', os);
    const concluido = vi.fn();
    fixture.componentInstance.concluido.subscribe(concluido);
    await fixture.whenStable();
    return { fixture, tela: fixture.nativeElement as HTMLElement, concluido };
  }

  const botoes = (tela: HTMLElement) =>
    [...tela.querySelectorAll('[data-teste="acoes"] button')].map((b) => b.getAttribute('data-teste'));

  function preencher(tela: HTMLElement, seletor: string, valor: string): void {
    const campo = tela.querySelector<HTMLInputElement | HTMLTextAreaElement>(seletor)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
  }

  describe('comandos visíveis por perfil, atribuição e status', () => {
    it.each([
      ['TECNICO', 'AGENDADA', ['iniciar']],
      ['TECNICO', 'EM_ATENDIMENTO', ['registrar-execucao', 'concluir']],
      ['SUPERVISOR_TECNICO', 'EM_ATENDIMENTO', ['cancelar']],
      ['SUPERVISOR_TECNICO', 'AGENDADA', []],
      ['ATENDENTE', 'ABERTA', ['cancelar']],
      ['ATENDENTE', 'EM_ATENDIMENTO', []],
      ['GESTOR', 'EM_ATENDIMENTO', []],
      ['ADMINISTRADOR', 'EM_ATENDIMENTO', ['registrar-execucao', 'concluir', 'cancelar']],
      ['ADMINISTRADOR', 'CONCLUIDA', []],
    ] as const)('%s em %s vê %j', async (perfil, status, esperados) => {
      await autenticarComo({ perfil });
      const { tela } = await montar(comStatus(status));
      expect(botoes(tela)).toEqual(esperados);
    });

    it('técnico que não é o atribuído não vê comandos', async () => {
      await autenticarComo({ perfil: 'TECNICO', id: '99' });
      const { tela } = await montar(comStatus('EM_ATENDIMENTO'));
      expect(botoes(tela)).toEqual([]);
    });
  });

  it('iniciar envia POST e avisa o detalhe para recarregar', async () => {
    await autenticarComo({ perfil: 'TECNICO' });
    const { tela, concluido } = await montar(comStatus('AGENDADA'));
    tela.querySelector<HTMLButtonElement>('[data-teste="iniciar"]')!.click();
    http.expectOne('/api/ordens-servico/OS-2026-0001/iniciar').flush({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
    await aguardar();
    expect(concluido).toHaveBeenCalledWith('Alterações salvas com sucesso.');
  });

  it('registrar execução envia a lista de materiais e mostra MSGE-20 junto do item inválido', async () => {
    await autenticarComo({ perfil: 'TECNICO' });
    const { fixture, tela, concluido } = await montar(comStatus('EM_ATENDIMENTO'));
    tela.querySelector<HTMLButtonElement>('[data-teste="registrar-execucao"]')!.click();
    await fixture.whenStable();
    preencher(tela, '#atividades', 'Passagem de cabo');
    tela.querySelector<HTMLButtonElement>('[data-teste="adicionar-material"]')!.click();
    tela.querySelector<HTMLButtonElement>('[data-teste="adicionar-material"]')!.click();
    await fixture.whenStable();
    const campos = tela.querySelectorAll<HTMLInputElement>('.linha-material input');
    for (const [i, valor] of ['Cabo drop', '30', 'm', 'Conector', '0', ''].entries()) {
      campos[i].value = valor;
      campos[i].dispatchEvent(new Event('input'));
    }

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/ordens-servico/OS-2026-0001/execucao');
    expect(requisicao.request.method).toBe('PUT');
    expect(requisicao.request.body).toMatchObject({
      atividades: 'Passagem de cabo',
      materiais: [
        { descricao: 'Cabo drop', quantidade: '30', unidade: 'm' },
        { descricao: 'Conector', quantidade: '0', unidade: '' },
      ],
    });
    requisicao.flush(
      {
        codigo: 'MSGE-20',
        mensagem: 'Informe a descrição e uma quantidade maior que zero para o material.',
        campo: 'materiais.1',
        erros: [{ codigo: 'MSGE-20', mensagem: 'Informe a descrição e uma quantidade maior que zero para o material.', campo: 'materiais.1' }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-material-1"]')?.textContent).toContain('quantidade maior que zero');
    expect(tela.querySelector('[data-teste="erro-material-0"]')).toBeNull();
    expect(concluido).not.toHaveBeenCalled();
  });

  it('concluir começa com o resultado registrado e com data e hora atuais (horário de Brasília)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T17:42:00Z')); // 14:42 em Brasília
    try {
      await autenticarComo({ perfil: 'TECNICO' });
      const execucao = { ...execucaoBase, resultado: 'Sinal ok' };
      const { fixture, tela } = await montar(comStatus('EM_ATENDIMENTO', { execucao }));
      tela.querySelector<HTMLButtonElement>('[data-teste="concluir"]')!.click();
      await fixture.whenStable();
      expect(tela.querySelector<HTMLTextAreaElement>('#resultado')!.value).toBe('Sinal ok');
      expect(tela.querySelector<HTMLInputElement>('#dataConclusao')!.value).toBe('05/12/2026');
      expect(tela.querySelector<HTMLInputElement>('#horaConclusao')!.value).toBe('14:42');

      tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      const requisicao = http.expectOne('/api/ordens-servico/OS-2026-0001/concluir');
      expect(requisicao.request.body).toEqual({ resultado: 'Sinal ok', dataConclusao: '2026-12-05', horaConclusao: '14:42' });
      requisicao.flush({ codigo: 'MSGS-06', mensagem: 'Atendimento concluído.' });
      await aguardar();
    } finally {
      vi.useRealTimers();
    }
  });

  it('conclusão recusada mostra a mensagem junto do campo e um aviso geral, sem fechar o formulário', async () => {
    await autenticarComo({ perfil: 'TECNICO' });
    const { fixture, tela, concluido } = await montar(comStatus('EM_ATENDIMENTO', { execucao: execucaoBase }));
    tela.querySelector<HTMLButtonElement>('[data-teste="concluir"]')!.click();
    await fixture.whenStable();
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    http.expectOne('/api/ordens-servico/OS-2026-0001/concluir').flush(
      {
        codigo: 'MSGE-16',
        mensagem: 'Informe os dados de conclusão do atendimento.',
        campo: 'resultado',
        erros: [{ codigo: 'MSGE-16', mensagem: 'Informe os dados de conclusão do atendimento.', campo: 'resultado' }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="erro-resultado"]')?.textContent).toContain('dados de conclusão');
    expect(tela.querySelector('[data-teste="erro-acao"]')?.textContent).toBe(
      'Não foi possível concluir o atendimento: Informe os dados de conclusão do atendimento.',
    );
    expect(tela.querySelector('#resultado')).not.toBeNull(); // formulário continua aberto
    expect(concluido).not.toHaveBeenCalled();
  });

  it('registrar execução: data anterior ao início (MSGE-36) aparece no campo e no aviso geral', async () => {
    await autenticarComo({ perfil: 'TECNICO' });
    const { fixture, tela } = await montar(comStatus('EM_ATENDIMENTO', { execucao: execucaoBase }));
    tela.querySelector<HTMLButtonElement>('[data-teste="registrar-execucao"]')!.click();
    await fixture.whenStable();
    expect(tela.querySelector<HTMLInputElement>('#dataConclusaoExecucao')!.value).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(tela.querySelector<HTMLInputElement>('#horaConclusaoExecucao')!.value).toMatch(/^\d{2}:\d{2}$/);
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const mensagem = 'A data e a hora de conclusão não podem ser anteriores ao início do atendimento.';
    http.expectOne('/api/ordens-servico/OS-2026-0001/execucao').flush(
      { codigo: 'MSGE-36', mensagem, campo: 'dataConclusao', erros: [{ codigo: 'MSGE-36', mensagem, campo: 'dataConclusao' }] },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="erro-data-execucao"]')?.textContent).toBe(mensagem);
    expect(tela.querySelector('[data-teste="erro-acao"]')?.textContent).toBe(`Não foi possível salvar a execução: ${mensagem}`);
  });

  it('cancelar pede MSGC-03; recusar não envia nada; confirmar envia a justificativa', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const { fixture, tela, concluido } = await montar(comStatus('ABERTA'));
    tela.querySelector<HTMLButtonElement>('[data-teste="cancelar"]')!.click();
    await fixture.whenStable();

    // Sem justificativa: mostra MSGE-01 sem pedir a confirmação.
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    expect(confirmar).not.toHaveBeenCalled();
    expect(tela.querySelector('[data-teste="erro-justificativa"]')?.textContent).toContain('justificativa');

    preencher(tela, '#justificativa', 'Cliente desistiu');

    confirmar.mockReturnValueOnce(false);
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    expect(confirmar).toHaveBeenCalledWith('Deseja cancelar esta ordem de serviço? Informe a justificativa.');
    http.expectNone('/api/ordens-servico/OS-2026-0001/cancelar');

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/ordens-servico/OS-2026-0001/cancelar');
    expect(requisicao.request.body).toEqual({ justificativa: 'Cliente desistiu' });
    requisicao.flush({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
    await aguardar();
    expect(concluido).toHaveBeenCalled();
  });

  it('Escape fecha o formulário sem gravar', async () => {
    await autenticarComo({ perfil: 'SUPERVISOR_TECNICO' });
    const { fixture, tela } = await montar(comStatus('EM_ATENDIMENTO'));
    tela.querySelector<HTMLButtonElement>('[data-teste="cancelar"]')!.click();
    await fixture.whenStable();
    expect(tela.querySelector('#justificativa')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();

    expect(tela.querySelector('#justificativa')).toBeNull();
    http.expectNone('/api/ordens-servico/OS-2026-0001/cancelar');
  });
});
