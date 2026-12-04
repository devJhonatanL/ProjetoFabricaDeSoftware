import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { FormularioContratacao } from './formulario-contratacao';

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
const planos = [
  { id: '1', nome: 'Fibra 300', descricao: 'Residencial', tipoServico: { id: '10', nome: 'Fibra Óptica' } },
  { id: '2', nome: 'Rural 10', descricao: 'Rural', tipoServico: { id: '11', nome: 'Rádio' } },
];

describe('Formulário de contratação (UC-08)', () => {
  let http: HttpTestingController;
  let navegar: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  async function abrir(
    entradas: Record<string, string>,
    contratacao?: object,
  ): Promise<{ fixture: ComponentFixture<FormularioContratacao>; tela: HTMLElement }> {
    const fixture = TestBed.createComponent(FormularioContratacao);
    for (const [nome, valor] of Object.entries(entradas)) fixture.componentRef.setInput(nome, valor);
    await fixture.whenStable();
    http.expectOne('/api/clientes?status=ATIVO').flush({ itens: [cliente] });
    http.expectOne('/api/planos').flush({ itens: planos });
    if (contratacao) http.expectOne(`/api/servicos-contratados/${entradas['id']}`).flush(contratacao);
    await aguardar();
    await fixture.whenStable();
    return { fixture, tela: fixture.nativeElement as HTMLElement };
  }

  function escolher(tela: HTMLElement, id: string, valor: string): void {
    const campo = tela.querySelector<HTMLSelectElement | HTMLInputElement>(`#${id}`)!;
    campo.value = valor;
    campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input'));
  }

  it('a partir do cliente, já vem com o cliente escolhido, mostra o tipo derivado do plano e volta ao cliente', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const { fixture, tela } = await abrir({ clienteId: '3' });

    expect(tela.querySelector<HTMLSelectElement>('#clienteId')!.value).toBe('3');
    escolher(tela, 'planoId', '2');
    escolher(tela, 'enderecoInstalacao', 'Sítio Boa Vista');
    await fixture.whenStable();
    expect(tela.querySelector('[data-teste="tipo-derivado"]')?.textContent).toContain('Rádio');

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/servicos-contratados');
    expect(requisicao.request.body).toEqual({ clienteId: '3', planoId: '2', enderecoInstalacao: 'Sítio Boa Vista' });
    requisicao.flush({ codigo: 'MSGS-01', mensagem: 'Cadastro realizado com sucesso.', id: '9' });
    await aguardar();
    expect(navegar).toHaveBeenCalledWith(['/clientes', '3'], { state: { sucesso: 'Cadastro realizado com sucesso.' } });
  });

  it('mostra MSGE-10 junto do endereço e mantém o que foi escolhido', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const { fixture, tela } = await abrir({ clienteId: '3' });
    escolher(tela, 'planoId', '1');

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    http.expectOne('/api/servicos-contratados').flush(
      { codigo: 'MSGE-10', mensagem: 'Informe o endereço de instalação do serviço.', campo: 'enderecoInstalacao' },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-endereco"]')?.textContent).toContain('endereço de instalação');
    expect(tela.querySelector<HTMLSelectElement>('#planoId')!.value).toBe('1');
    expect(navegar).not.toHaveBeenCalled();
  });

  it('com OS vinculada, bloqueia cliente e plano e envia só a mudança de endereço', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const { fixture, tela } = await abrir(
      { id: '9' },
      {
        id: '9',
        cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', status: 'ATIVO' },
        plano: { id: '1', nome: 'Fibra 300' },
        tipoServico: { id: '10', nome: 'Fibra Óptica' },
        enderecoInstalacao: 'Rua da Instalação, 10',
        status: 'ATIVO',
        possuiOrdensServico: true,
      },
    );

    expect(tela.querySelector('[data-teste="vinculo-bloqueado"]')).not.toBeNull();
    expect(tela.querySelector<HTMLSelectElement>('#clienteId')!.disabled).toBe(true);
    expect(tela.querySelector<HTMLSelectElement>('#planoId')!.disabled).toBe(true);
    expect(tela.querySelector<HTMLInputElement>('#enderecoInstalacao')!.disabled).toBe(false);

    escolher(tela, 'enderecoInstalacao', 'Endereço novo');
    await fixture.whenStable();
    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/servicos-contratados/9');
    expect(requisicao.request.method).toBe('PUT');
    expect(requisicao.request.body).toEqual({ clienteId: '3', planoId: '1', enderecoInstalacao: 'Endereço novo' });
    requisicao.flush({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
    await aguardar();
  });

  it('Gestor vê a contratação somente para leitura', async () => {
    await autenticarComo({ perfil: 'GESTOR' });
    const { tela } = await abrir(
      { id: '9' },
      {
        id: '9',
        cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', status: 'ATIVO' },
        plano: { id: '1', nome: 'Fibra 300' },
        tipoServico: { id: '10', nome: 'Fibra Óptica' },
        enderecoInstalacao: 'Rua da Instalação, 10',
        status: 'ATIVO',
        possuiOrdensServico: false,
      },
    );
    expect(tela.querySelector('h2')?.textContent).toBe('Dados da contratação');
    expect(tela.querySelector('button[type=submit]')).toBeNull();
    expect(tela.querySelector<HTMLInputElement>('#enderecoInstalacao')!.disabled).toBe(true);
  });

  it('Supervisor técnico edita a contratação (decisão do responsável, 30/11/2026)', async () => {
    await autenticarComo({ perfil: 'SUPERVISOR_TECNICO' });
    const { tela } = await abrir(
      { id: '9' },
      {
        id: '9',
        cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', status: 'ATIVO' },
        plano: { id: '1', nome: 'Fibra 300' },
        tipoServico: { id: '10', nome: 'Fibra Óptica' },
        enderecoInstalacao: 'Rua da Instalação, 10',
        status: 'ATIVO',
        possuiOrdensServico: false,
      },
    );
    expect(tela.querySelector('h2')?.textContent).toBe('Editar contratação');
    expect(tela.querySelector('button[type=submit]')).not.toBeNull();
    expect(tela.querySelector<HTMLInputElement>('#enderecoInstalacao')!.disabled).toBe(false);
  });
});
