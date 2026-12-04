import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { AbrirOs } from './abrir-os';
import { DetalheOs } from './detalhe-os';
import { ListaOs } from './lista-os';

const cliente = {
  id: '3',
  tipoPessoa: 'PF',
  nomeOuRazaoSocial: 'José da Silva',
  cpfOuCnpj: '52998224725',
  nascimento: '1990-01-01',
  telefone: '62999990000',
  email: 'jose@exemplo.com',
  endereco: 'Rua Cadastral',
  cidade: 'Goianésia',
  uf: 'GO',
  status: 'ATIVO',
};
const contratacao = {
  id: '9',
  cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', status: 'ATIVO' },
  plano: { id: '1', nome: 'Fibra 300' },
  tipoServico: { id: '10', nome: 'Fibra Óptica' },
  enderecoInstalacao: 'Rua da Instalação, 10',
  status: 'ATIVO',
  possuiOrdensServico: false,
};
const detalhe = {
  numero: 'OS-2026-0001',
  status: 'ABERTA',
  prioridade: null,
  dataAbertura: '2026-11-28T13:30:00.000Z',
  servicoSolicitado: 'Instalação',
  descricao: 'Instalar fibra.',
  enderecoAtendimento: 'Rua da Instalação, 10',
  justificativaCancelamento: null,
  cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', telefone: '62999990000', email: 'jose@exemplo.com' },
  contratacao: { id: '9', plano: { id: '1', nome: 'Fibra 300' }, tipoServico: { id: '10', nome: 'Fibra Óptica' } },
  agendamento: null,
  execucao: null,
  historico: [
    {
      statusAnterior: null,
      statusNovo: 'ABERTA',
      dataHora: '2026-11-28T13:30:00.000Z',
      funcionario: { id: '2', nome: 'Ana Atendente' },
      motivoOuObservacoes: null,
    },
  ],
};

describe('Telas de ordem de serviço (UC-10, UC-11, UC-12)', () => {
  let http: HttpTestingController;
  let navegar: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  function preencher(tela: HTMLElement, id: string, valor: string): void {
    const campo = tela.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)!;
    campo.value = valor;
    campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input'));
  }

  describe('abrir OS', () => {
    it('cliente com uma contratação ativa: escolhe sozinha, mostra o endereço copiado e registra', async () => {
      await autenticarComo({ perfil: 'ATENDENTE' });
      const fixture = TestBed.createComponent(AbrirOs);
      await fixture.whenStable();
      http.expectOne('/api/clientes?status=ATIVO').flush({ itens: [cliente] });
      await aguardar();
      await fixture.whenStable();
      const tela = fixture.nativeElement as HTMLElement;

      preencher(tela, 'clienteId', '3');
      http.expectOne('/api/servicos-contratados?clienteId=3&status=ATIVO').flush({ itens: [contratacao] });
      await aguardar();
      await fixture.whenStable();
      expect(tela.querySelector('[data-teste="endereco-atendimento"]')?.textContent).toContain('Rua da Instalação, 10');

      preencher(tela, 'servicoSolicitado', 'Instalação');
      preencher(tela, 'descricao', 'Instalar fibra.');
      tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      const requisicao = http.expectOne('/api/ordens-servico');
      expect(requisicao.request.body).toEqual({
        clienteId: '3',
        servicoContratadoId: '9',
        servicoSolicitado: 'Instalação',
        descricao: 'Instalar fibra.',
      });
      requisicao.flush({ codigo: 'MSGS-05', mensagem: 'Ordem de serviço registrada com sucesso.', numero: 'OS-2026-0001' });
      await aguardar();
      expect(navegar).toHaveBeenCalledWith(['/ordens-servico', 'OS-2026-0001'], {
        state: { sucesso: 'Ordem de serviço registrada com sucesso.' },
      });
    });

    it('cliente sem contratação ativa: orienta o cadastro da contratação (UC-10, FE-02)', async () => {
      await autenticarComo({ perfil: 'ATENDENTE' });
      const fixture = TestBed.createComponent(AbrirOs);
      fixture.componentRef.setInput('clienteId', '3');
      await fixture.whenStable();
      http.expectOne('/api/clientes?status=ATIVO').flush({ itens: [cliente] });
      await aguardar();
      http.expectOne('/api/servicos-contratados?clienteId=3&status=ATIVO').flush({ itens: [], codigo: 'MSGE-27' });
      await aguardar();
      await fixture.whenStable();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.querySelector('[data-teste="sem-contratacao"]')).not.toBeNull();
      expect(tela.querySelector('[data-teste="cadastrar-contratacao"]')?.getAttribute('href')).toBe('/contratacoes/nova?clienteId=3');
    });
  });

  describe('detalhe da OS', () => {
    async function abrirDetalhe(perfil: string, dados: object = detalhe) {
      await autenticarComo({ perfil: perfil as never });
      const fixture = TestBed.createComponent(DetalheOs);
      fixture.componentRef.setInput('numero', 'OS-2026-0001');
      await fixture.whenStable();
      http.expectOne('/api/ordens-servico/OS-2026-0001').flush(dados);
      await aguardar();
      await fixture.whenStable();
      return { fixture, tela: fixture.nativeElement as HTMLElement };
    }

    it('mostra o histórico com status, usuário e data/hora no horário de Brasília', async () => {
      const { fixture, tela } = await abrirDetalhe('GESTOR');
      expect(tela.querySelector('[data-teste="historico"]')).toBeNull(); // aba Visão geral é a inicial
      tela.querySelector<HTMLButtonElement>('[data-teste="aba-historico"]')!.click();
      await fixture.whenStable();
      const linha = tela.querySelector('[data-teste="historico"] li')!.textContent!;
      expect(linha).toContain('28/11/2026, 10:30');
      expect(linha).toContain('OS aberta');
      expect(linha).toContain('Ana Atendente');
      expect(tela.querySelector('[data-teste="editar"]')).toBeNull(); // Gestor não edita
    });

    it('Atendente edita a solicitação de OS Aberta e vê MSGS-02', async () => {
      const { fixture, tela } = await abrirDetalhe('ATENDENTE');
      tela.querySelector<HTMLButtonElement>('[data-teste="editar"]')!.click();
      await fixture.whenStable();
      preencher(tela, 'servicoSolicitado', 'Reparo');

      tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      const requisicao = http.expectOne('/api/ordens-servico/OS-2026-0001');
      expect(requisicao.request.method).toBe('PUT');
      expect(requisicao.request.body).toEqual({ servicoSolicitado: 'Reparo', descricao: 'Instalar fibra.' });
      requisicao.flush({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
      await aguardar();
      http.expectOne('/api/ordens-servico/OS-2026-0001').flush({ ...detalhe, servicoSolicitado: 'Reparo' });
      await aguardar();
      await fixture.whenStable();

      expect(tela.querySelector('.sucesso')?.textContent).toContain('Alterações salvas com sucesso.');
      expect(tela.querySelector('[data-teste="servico"]')?.textContent).toBe('Reparo');
    });

    it('no painel, Escape com a edição aberta não fecha o painel', async () => {
      await autenticarComo({ perfil: 'ATENDENTE' });
      const fixture = TestBed.createComponent(DetalheOs);
      fixture.componentRef.setInput('numero', 'OS-2026-0001');
      fixture.componentRef.setInput('painel', true);
      fixture.componentRef.setInput('editar', '1');
      const fechou = vi.fn();
      fixture.componentInstance.fechar.subscribe(fechou);
      await fixture.whenStable();
      http.expectOne('/api/ordens-servico/OS-2026-0001').flush(detalhe);
      await aguardar();
      await fixture.whenStable();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(fechou).not.toHaveBeenCalled();
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-teste="fechar-painel"]')!.click();
      expect(fechou).toHaveBeenCalledTimes(1);
    });

    it('em atendimento não oferece edição da solicitação', async () => {
      const { tela } = await abrirDetalhe('ATENDENTE', { ...detalhe, status: 'EM_ATENDIMENTO' });
      expect(tela.querySelector('[data-teste="editar"]')).toBeNull();
    });

    it('aberta pelo botão Editar da lista (?editar=1), já mostra o formulário da solicitação', async () => {
      await autenticarComo({ perfil: 'ATENDENTE' });
      const fixture = TestBed.createComponent(DetalheOs);
      fixture.componentRef.setInput('numero', 'OS-2026-0001');
      fixture.componentRef.setInput('editar', '1');
      await fixture.whenStable();
      http.expectOne('/api/ordens-servico/OS-2026-0001').flush(detalhe);
      await aguardar();
      await fixture.whenStable();
      const tela = fixture.nativeElement as HTMLElement;
      expect(tela.querySelector<HTMLInputElement>('#servicoSolicitado')!.value).toBe('Instalação');
    });

    it('com ?editar=1 mas sem permissão (Gestor), só mostra o detalhe', async () => {
      await autenticarComo({ perfil: 'GESTOR' });
      const fixture = TestBed.createComponent(DetalheOs);
      fixture.componentRef.setInput('numero', 'OS-2026-0001');
      fixture.componentRef.setInput('editar', '1');
      await fixture.whenStable();
      http.expectOne('/api/ordens-servico/OS-2026-0001').flush(detalhe);
      await aguardar();
      await fixture.whenStable();
      expect((fixture.nativeElement as HTMLElement).querySelector('#servicoSolicitado')).toBeNull();
    });
  });

  describe('lista de OS', () => {
    it('mostra MSGE-14 junto do período e mantém os filtros', async () => {
      await autenticarComo({ perfil: 'ATENDENTE' });
      const fixture = TestBed.createComponent(ListaOs);
      await fixture.whenStable();
      http.expectOne((r) => r.url === '/api/ordens-servico').flush({ itens: [], total: 0, pagina: 1, tamanho: 20 });
      await aguardar();
      await fixture.whenStable();
      const tela = fixture.nativeElement as HTMLElement;

      tela.querySelector<HTMLButtonElement>('[data-teste="filtros"]')!.click(); // filtros ficam num painel
      await fixture.whenStable();
      preencher(tela, 'dataInicial', '01/12/2026');
      preencher(tela, 'dataFinal', '01/11/2026');
      tela.querySelector<HTMLButtonElement>('#painel-filtros button[type=submit]')!.click();
      const requisicao = http.expectOne((r) => r.url === '/api/ordens-servico');
      expect(requisicao.request.params.get('dataInicial')).toBe('2026-12-01');
      requisicao.flush(
        { codigo: 'MSGE-14', mensagem: 'Informe um período válido.', campo: 'dataInicial' },
        { status: 400, statusText: 'Bad Request' },
      );
      await aguardar();
      await fixture.whenStable();

      expect(tela.querySelector('[data-teste="erro-periodo"]')?.textContent).toContain('Informe um período válido.');
      expect(tela.querySelector<HTMLInputElement>('#dataInicial')!.value).toBe('01/12/2026');
    });

    const item = (numero: string, status: string) => ({
      numero,
      status,
      dataAbertura: '2026-11-28T13:30:00.000Z',
      cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva' },
      servicoSolicitado: 'Instalação',
      tecnico: null,
    });

    it.each([
      ['ATENDENTE', true],
      ['ADMINISTRADOR', true],
      ['SUPERVISOR_TECNICO', false],
      ['GESTOR', false],
    ])('%s: número sem link, botão Abrir sempre e Editar só em Aberta/Agendada para quem pode editar', async (perfil, edita) => {
      await autenticarComo({ perfil: perfil as never });
      const fixture = TestBed.createComponent(ListaOs);
      await fixture.whenStable();
      http
        .expectOne((r) => r.url === '/api/ordens-servico')
        .flush({ itens: [item('OS-2026-0002', 'ABERTA'), item('OS-2026-0001', 'CONCLUIDA')], total: 2, pagina: 1, tamanho: 20 });
      await aguardar();
      await fixture.whenStable();
      const linhas = (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr');

      expect(linhas[0].querySelector('[data-teste="numero"] a')).toBeNull();
      expect(linhas[0].querySelector('[data-teste="abrir"]')?.getAttribute('href')).toBe('/ordens-servico?os=OS-2026-0002'); // painel lateral
      const editar = linhas[0].querySelector('[data-teste="editar"]');
      expect(!!editar).toBe(edita);
      if (editar) expect(editar.getAttribute('href')).toBe('/ordens-servico?os=OS-2026-0002&editar=1');
      expect(linhas[1].querySelector('[data-teste="editar"]')).toBeNull(); // Concluída não se edita
    });

    describe('quadro (layout v2.0)', () => {
      beforeEach(() => localStorage.clear());

      async function quadro(perfil: string, itens: object[], total = itens.length) {
        await autenticarComo({ perfil: perfil as never });
        const fixture = TestBed.createComponent(ListaOs);
        await fixture.whenStable();
        http.expectOne((r) => r.url === '/api/ordens-servico').flush({ itens, total, pagina: 1, tamanho: 20 });
        await aguardar();
        await fixture.whenStable();
        return { fixture, tela: fixture.nativeElement as HTMLElement };
      }
      const comPrioridade = (numero: string, status: string, prioridade: string | null, tecnico: string | null = null) => ({
        ...item(numero, status),
        prioridade,
        tecnico: tecnico ? { id: '7', nome: tecnico } : null,
      });

      it('agrupa por status na ordem do fluxo, com contagem "nesta página" e aviso de escopo', async () => {
        const { tela } = await quadro(
          'GESTOR',
          [
            comPrioridade('OS-2026-0003', 'AGENDADA', 'ALTA', 'Carlos'),
            comPrioridade('OS-2026-0002', 'ABERTA', null),
            comPrioridade('OS-2026-0001', 'AGENDADA', 'MEDIA', 'Ana'),
          ],
          45,
        );
        const grupos = [...tela.querySelectorAll('.grupo-cabecalho')].map((g) => g.textContent!.replace(/\s+/g, ' ').trim());
        expect(grupos).toEqual(['▾ Aberta · 1 nesta página', '▾ Agendada · 2 nesta página']);
        expect(tela.querySelector('[data-teste="nota-escopo"]')?.textContent).toContain('desta página (3 de 45)');
        expect(tela.querySelector('[data-teste="total"]')?.textContent).toContain('45 ordens encontradas');
      });

      it('recolher um grupo esconde as linhas dele; "Sem agrupamento" mostra uma só tabela', async () => {
        const { fixture, tela } = await quadro('GESTOR', [
          comPrioridade('OS-2026-0002', 'ABERTA', null),
          comPrioridade('OS-2026-0001', 'AGENDADA', 'MEDIA', 'Ana'),
        ]);
        tela.querySelector<HTMLButtonElement>('[data-teste="grupo-ABERTA"]')!.click();
        await fixture.whenStable();
        expect(tela.querySelector('[data-teste="grupo-ABERTA"]')!.getAttribute('aria-expanded')).toBe('false');
        expect([...tela.querySelectorAll('[data-teste="numero"]')].map((c) => c.textContent)).toEqual(['OS-2026-0001']);

        const agrupar = tela.querySelector<HTMLSelectElement>('[data-teste="agrupar"]')!;
        agrupar.value = 'nenhum';
        agrupar.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(tela.querySelectorAll('.grupo-cabecalho')).toHaveLength(0);
        expect(tela.querySelectorAll('[data-teste="numero"]')).toHaveLength(2);
      });

      it('mostra prioridade (Alta destacada, ausente como "A definir") e técnico "Não atribuído"', async () => {
        const { tela } = await quadro('GESTOR', [
          comPrioridade('OS-2026-0002', 'AGENDADA', 'ALTA', 'Carlos'),
          comPrioridade('OS-2026-0001', 'ABERTA', null),
        ]);
        const prioridades = [...tela.querySelectorAll('.prioridade')].map((p) => [p.getAttribute('data-prioridade'), p.textContent!.replace(/\s+/g, ' ').trim()]);
        expect(prioridades).toContainEqual(['ALTA', '▲ Alta']);
        expect(prioridades).toContainEqual(['', 'A definir']);
        expect(tela.textContent).toContain('Não atribuído');
      });

      it('pesquisa por Cliente envia só o parâmetro cliente e mostra o filtro como chip removível', async () => {
        const { fixture, tela } = await quadro('ATENDENTE', []);
        preencher(tela, 'campoBusca', 'cliente');
        preencher(tela, 'termo', 'José');
        tela.querySelector<HTMLButtonElement>('form[role=search] button[type=submit]')!.click();
        const requisicao = http.expectOne((r) => r.url === '/api/ordens-servico');
        expect(requisicao.request.params.get('cliente')).toBe('José');
        expect(requisicao.request.params.has('numero')).toBe(false);
        requisicao.flush({ itens: [item('OS-2026-0001', 'ABERTA')], total: 1, pagina: 1, tamanho: 20 });
        await aguardar();
        await fixture.whenStable();
        expect(tela.querySelector('[data-teste="chips"]')?.textContent).toContain('Cliente: José');

        tela.querySelector<HTMLButtonElement>('.chip button')!.click();
        const sem = http.expectOne((r) => r.url === '/api/ordens-servico');
        expect(sem.request.params.has('cliente')).toBe(false);
        sem.flush({ itens: [], total: 0, pagina: 1, tamanho: 20 });
        await aguardar();
      });

      it('Colunas: ocultar Prioridade remove a coluna e a escolha fica salva no navegador', async () => {
        const { fixture, tela } = await quadro('GESTOR', [comPrioridade('OS-2026-0001', 'AGENDADA', 'ALTA', 'Carlos')]);
        tela.querySelector<HTMLButtonElement>('[data-teste="colunas"]')!.click();
        await fixture.whenStable();
        const opcao = [...tela.querySelectorAll<HTMLLabelElement>('.lista-opcoes label')].find((l) => l.textContent!.includes('Prioridade'))!;
        opcao.querySelector('input')!.click();
        await fixture.whenStable();
        expect([...tela.querySelectorAll('th')].map((t) => t.textContent)).not.toContain('Prioridade');
        expect(JSON.parse(localStorage.getItem('sistema-os:v1:colunas-quadro-os')!)).not.toContain('prioridade');
      });

      it('?os= abre o detalhe no painel lateral; Escape fecha e volta ao quadro', async () => {
        const { fixture, tela } = await quadro('GESTOR', [item('OS-2026-0001', 'ABERTA')]);
        fixture.componentRef.setInput('os', 'OS-2026-0001');
        await fixture.whenStable();
        http.expectOne('/api/ordens-servico/OS-2026-0001').flush(detalhe);
        await aguardar();
        await fixture.whenStable();
        const painel = tela.querySelector('[data-teste="painel"]')!;
        expect(painel.getAttribute('role')).toBe('dialog');
        expect(painel.querySelector('[data-teste="numero-os"]')?.textContent).toBe('OS-2026-0001');
        expect(painel.querySelector('[data-teste="pagina-completa"]')?.getAttribute('href')).toBe('/ordens-servico/OS-2026-0001');
        expect(tela.querySelector('tr.selecionada [data-teste="numero"]')?.textContent).toBe('OS-2026-0001');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(navegar).toHaveBeenCalledWith(['/ordens-servico']);
      });
    });

    it.each([
      ['SUPERVISOR_TECNICO', true],
      ['ATENDENTE', true],
      ['GESTOR', false],
      ['TECNICO', false],
    ])('%s: botão Abrir OS visível = %s (Supervisor passou a abrir OS)', async (perfil, ve) => {
      await autenticarComo({ perfil: perfil as never });
      const fixture = TestBed.createComponent(ListaOs);
      await fixture.whenStable();
      http.expectOne((r) => r.url === '/api/ordens-servico').flush({ itens: [], total: 0, pagina: 1, tamanho: 20 });
      await aguardar();
      await fixture.whenStable();
      expect(!!(fixture.nativeElement as HTMLElement).querySelector('[data-teste="nova"]')).toBe(ve);
    });

    it('Técnico vê o título "Minhas ordens de serviço" e não tem o botão de abrir OS', async () => {
      await autenticarComo({ perfil: 'TECNICO' });
      const fixture = TestBed.createComponent(ListaOs);
      await fixture.whenStable();
      http.expectOne((r) => r.url === '/api/ordens-servico').flush({ itens: [], total: 0, pagina: 1, tamanho: 20 });
      await aguardar();
      await fixture.whenStable();
      const tela = fixture.nativeElement as HTMLElement;
      expect(tela.querySelector('h2')?.textContent).toBe('Minhas ordens de serviço');
      expect(tela.querySelector('[data-teste="nova"]')).toBeNull();
    });
  });
});
