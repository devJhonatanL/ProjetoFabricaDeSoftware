import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { ConfirmacaoService } from '../../core/confirmacao.service';
import { FormularioFuncionario } from './formulario-funcionario';

describe('Formulário de funcionário (UC-02)', () => {
  let http: HttpTestingController;
  let confirmar: ReturnType<typeof vi.fn>;
  let navegar: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    confirmar = vi.fn();
    configurarTeste([], [{ provide: ConfirmacaoService, useValue: { confirmar } }]);
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await autenticarComo({ perfil: 'ADMINISTRADOR' });
  });

  afterEach(() => http.verify());

  function preencher(tela: HTMLElement, valores: Record<string, string>): void {
    for (const [id, valor] of Object.entries(valores)) {
      const campo = tela.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
      campo.value = valor;
      campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input'));
    }
  }

  async function abrirEdicao(perfil: string): Promise<{ fixture: ComponentFixture<FormularioFuncionario>; tela: HTMLElement }> {
    const fixture = TestBed.createComponent(FormularioFuncionario);
    fixture.componentRef.setInput('id', '5');
    await fixture.whenStable();
    http.expectOne('/api/funcionarios/5').flush({
      id: '5',
      codigoInterno: 'FUN-0005',
      nome: 'João',
      cargo: 'Técnico de campo',
      telefone: '62999990000',
      email: 'joao@empresa.com',
      perfil,
      status: 'ATIVO',
      possuiAcesso: perfil !== 'OUTROS',
      // Credencial mantida ao mudar para Outros (decisão do responsável).
      senhaTemporaria: false,
    });
    await aguardar();
    await fixture.whenStable();
    return { fixture, tela: fixture.nativeElement as HTMLElement };
  }

  it('no cadastro, não oferece o perfil Administrador (o sistema admite um só)', async () => {
    const fixture = TestBed.createComponent(FormularioFuncionario);
    await fixture.whenStable();
    const opcoes = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLOptionElement>('#perfil option')]
      .map((o) => o.value)
      .filter(Boolean);
    expect(opcoes).toEqual(['ATENDENTE', 'SUPERVISOR_TECNICO', 'TECNICO', 'GESTOR', 'OUTROS']);
  });

  it('no cadastro, mantém os dados digitados e mostra cada erro da API junto do campo', async () => {
    const fixture = TestBed.createComponent(FormularioFuncionario);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    preencher(tela, { nome: 'Maria', cargo: 'Atendente', telefone: '62999990000', email: 'maria@empresa.com', perfil: 'ATENDENTE' });
    await fixture.whenStable();
    expect(tela.querySelector('label[for="senhaTemporaria"]')?.textContent).toContain('Senha temporária');
    preencher(tela, { senhaTemporaria: 'Inicial#2026' });

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/funcionarios');
    expect(requisicao.request.method).toBe('POST');
    expect(requisicao.request.body).toMatchObject({ perfil: 'ATENDENTE', status: 'ATIVO', senhaTemporaria: 'Inicial#2026' });
    requisicao.flush(
      { codigo: 'MSGE-03', mensagem: 'Este e-mail já está cadastrado.', campo: 'email' },
      { status: 409, statusText: 'Conflict' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-email"]')?.textContent).toContain('já está cadastrado');
    expect(tela.querySelector<HTMLInputElement>('#nome')!.value).toBe('Maria');
    expect(navegar).not.toHaveBeenCalled();
  });

  it('mudança para Outros pede MSGC-04; recusar não envia nada', async () => {
    const { fixture, tela } = await abrirEdicao('TECNICO');
    confirmar.mockReturnValue(false);
    preencher(tela, { perfil: 'OUTROS' });
    await fixture.whenStable();

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();

    expect(confirmar).toHaveBeenCalledWith(
      'Ao selecionar Outros, o funcionário perderá o acesso ao sistema. Deseja continuar?',
    );
    http.expectNone('/api/funcionarios/5');
  });

  it('mudança para Outros confirmada envia a edição sem senha', async () => {
    const { fixture, tela } = await abrirEdicao('TECNICO');
    confirmar.mockReturnValue(true);
    preencher(tela, { perfil: 'OUTROS' });
    await fixture.whenStable();
    expect(tela.querySelector('#senhaTemporaria')).toBeNull();

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/funcionarios/5');
    expect(requisicao.request.method).toBe('PUT');
    expect(requisicao.request.body).toEqual({
      nome: 'João',
      cargo: 'Técnico de campo',
      telefone: '62999990000',
      email: 'joao@empresa.com',
      perfil: 'OUTROS',
    });
    requisicao.flush({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
    await aguardar();
    expect(navegar).toHaveBeenCalledWith(['/funcionarios'], { state: { sucesso: 'Alterações salvas com sucesso.' } });
  });

  it('ao sair de Outros, a senha temporária passa a ser obrigatória', async () => {
    const { fixture, tela } = await abrirEdicao('OUTROS');
    preencher(tela, { perfil: 'TECNICO' });
    await fixture.whenStable();
    expect(tela.querySelector('label[for="senhaTemporaria"]')?.textContent?.trim()).toBe('Senha temporária');
  });

  it('ao editar a si mesmo, o perfil fica bloqueado e continua sendo enviado sem mudança', async () => {
    const fixture = TestBed.createComponent(FormularioFuncionario);
    fixture.componentRef.setInput('id', '1'); // o usuário autenticado no teste tem id 1
    await fixture.whenStable();
    http.expectOne('/api/funcionarios/1').flush({
      id: '1',
      codigoInterno: 'FUN-0001',
      nome: 'Ana',
      cargo: 'Administradora',
      telefone: '62999990000',
      email: 'ana@empresa.com',
      perfil: 'ADMINISTRADOR',
      status: 'ATIVO',
      possuiAcesso: true,
      senhaTemporaria: false,
    });
    await aguardar();
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;

    expect(tela.querySelector<HTMLSelectElement>('#perfil')!.disabled).toBe(true);
    expect(tela.querySelector('[data-teste="perfil-bloqueado"]')).not.toBeNull();

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/funcionarios/1');
    expect(requisicao.request.body.perfil).toBe('ADMINISTRADOR');
    requisicao.flush({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
    await aguardar();
  });

  it('Escape cancela sem gravar', async () => {
    const fixture = TestBed.createComponent(FormularioFuncionario);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    preencher(tela, { nome: 'Rascunho' });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(navegar).toHaveBeenCalledWith(['/funcionarios']);
    http.expectNone('/api/funcionarios');
  });
  it('perfis de acesso ficam num botão secundário: só carregam e aparecem quando pedidos', async () => {
    const fixture = TestBed.createComponent(FormularioFuncionario);
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;
    expect(tela.querySelector('[data-teste="perfis"]')).toBeNull();
    http.expectNone('/api/permissoes');

    tela.querySelector<HTMLButtonElement>('[data-teste="ver-perfis"]')!.click();
    await fixture.whenStable();
    http.expectOne('/api/permissoes').flush({
      perfis: [
        { perfil: 'ATENDENTE', descricao: 'Gerencia clientes e contratações.' },
        { perfil: 'TECNICO', descricao: 'Executa as OS atribuídas.' },
      ],
      equipe: [],
    });
    await aguardar();
    await fixture.whenStable();
    const painel = tela.querySelector('[data-teste="perfis"]')!;
    expect(painel.textContent).toContain('Atendente');
    expect(painel.textContent).toContain('Executa as OS atribuídas.');

    // Fechar e abrir de novo não busca outra vez.
    tela.querySelector<HTMLButtonElement>('[data-teste="ver-perfis"]')!.click();
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="perfis"]')).toBeNull();
    tela.querySelector<HTMLButtonElement>('[data-teste="ver-perfis"]')!.click();
    await fixture.whenStable();
    http.expectNone('/api/permissoes');
    expect(tela.querySelector('[data-teste="perfis"]')).not.toBeNull();
  });
});
