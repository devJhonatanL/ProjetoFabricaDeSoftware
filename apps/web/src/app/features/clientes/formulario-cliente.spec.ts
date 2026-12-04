import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { FormularioCliente } from './formulario-cliente';

describe('Formulário de cliente (UC-03)', () => {
  let http: HttpTestingController;
  let navegar: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  function preencher(tela: HTMLElement, valores: Record<string, string>): void {
    for (const [id, valor] of Object.entries(valores)) {
      const campo = tela.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
      campo.value = valor;
      campo.dispatchEvent(new Event(campo.tagName === 'SELECT' ? 'change' : 'input'));
    }
  }

  function escolherTipo(tela: HTMLElement, tipo: 'PF' | 'PJ'): void {
    tela.querySelector<HTMLInputElement>(`input[type=radio][value=${tipo}]`)!.click();
  }

  const camposComuns = {
    nomeOuRazaoSocial: 'Mercado Bom Preço Ltda',
    cpfOuCnpj: '11.222.333/0001-81',
    telefone: '62988887777',
    email: 'contato@bompreco.com',
    endereco: 'Av. Brasil, 1500',
    cidade: 'Goianésia',
    uf: 'GO',
  };

  it('PF mostra CPF e nascimento; PJ mostra CNPJ e razão social, sem nascimento', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const fixture = TestBed.createComponent(FormularioCliente);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();

    expect(tela.querySelector('label[for="cpfOuCnpj"]')?.textContent).toBe('CPF');
    expect(tela.querySelector('#nascimento')).not.toBeNull();

    escolherTipo(tela, 'PJ');
    await fixture.whenStable();

    expect(tela.querySelector('label[for="cpfOuCnpj"]')?.textContent).toBe('CNPJ');
    expect(tela.querySelector('label[for="nomeOuRazaoSocial"]')?.textContent).toBe('Razão social');
    expect(tela.querySelector('#nascimento')).toBeNull();
  });

  it('PJ não envia nascimento, mesmo que tenha sido preenchido antes como PF', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const fixture = TestBed.createComponent(FormularioCliente);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    preencher(tela, { nascimento: '01/01/1990' });
    escolherTipo(tela, 'PJ');
    await fixture.whenStable();
    preencher(tela, camposComuns);

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/clientes');
    expect(requisicao.request.body).toEqual({ tipoPessoa: 'PJ', ...camposComuns });
    requisicao.flush({ codigo: 'MSGS-01', mensagem: 'Cadastro realizado com sucesso.', id: '1' });
    await aguardar();
    expect(navegar).toHaveBeenCalledWith(['/clientes'], { state: { sucesso: 'Cadastro realizado com sucesso.' } });
  });

  it('mostra documento e e-mail duplicados junto dos campos e mantém os dados', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const fixture = TestBed.createComponent(FormularioCliente);
    const tela = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    escolherTipo(tela, 'PJ');
    await fixture.whenStable();
    preencher(tela, camposComuns);

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    http.expectOne('/api/clientes').flush(
      {
        codigo: 'MSGE-05',
        mensagem: 'Este documento já está cadastrado.',
        campo: 'cpfOuCnpj',
        erros: [
          { codigo: 'MSGE-05', mensagem: 'Este documento já está cadastrado.', campo: 'cpfOuCnpj' },
          { codigo: 'MSGE-03', mensagem: 'Este e-mail já está cadastrado.', campo: 'email' },
        ],
      },
      { status: 409, statusText: 'Conflict' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-documento"]')?.textContent).toContain('documento já está cadastrado');
    expect(tela.querySelector('[data-teste="erro-email"]')?.textContent).toContain('e-mail já está cadastrado');
    expect(tela.querySelector<HTMLInputElement>('#nomeOuRazaoSocial')!.value).toBe('Mercado Bom Preço Ltda');
    expect(navegar).not.toHaveBeenCalled();
  });

  it('Gestor vê os dados somente para leitura, sem botão Salvar', async () => {
    await autenticarComo({ perfil: 'GESTOR' });
    const fixture = TestBed.createComponent(FormularioCliente);
    fixture.componentRef.setInput('id', '3');
    await fixture.whenStable();
    http.expectOne('/api/clientes/3').flush({
      id: '3',
      tipoPessoa: 'PF',
      nomeOuRazaoSocial: 'José da Silva',
      cpfOuCnpj: '52998224725',
      nascimento: '1990-05-20',
      telefone: '6233531234',
      email: 'jose@exemplo.com',
      endereco: 'Rua 10',
      cidade: 'Goianésia',
      uf: 'GO',
      status: 'ATIVO',
    });
    http.expectOne('/api/servicos-contratados?clienteId=3').flush({
      itens: [
        {
          id: '9',
          cliente: { id: '3', nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', status: 'ATIVO' },
          plano: { id: '1', nome: 'Fibra 300' },
          tipoServico: { id: '1', nome: 'Fibra Óptica' },
          enderecoInstalacao: 'Rua da Instalação, 10',
          status: 'ATIVO',
          possuiOrdensServico: false,
        },
      ],
    });
    await aguardar();
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;

    // UC-09: o Gestor vê as contratações do cliente, sem comandos de manutenção.
    expect(tela.textContent).toContain('Rua da Instalação, 10');
    expect(tela.textContent).toContain('Fibra Óptica');
    expect(tela.querySelector('[data-teste="nova-contratacao"]')).toBeNull();
    expect(tela.querySelector('h2')?.textContent).toBe('Dados do cliente');
    expect(tela.querySelector<HTMLInputElement>('#nascimento')!.value).toBe('20/05/1990');
    expect(tela.querySelector<HTMLInputElement>('#telefone')!.value).toBe('(62) 3353-1234');
    expect(tela.querySelector<HTMLInputElement>('#cpfOuCnpj')!.value).toBe('529.982.247-25');
    expect(tela.querySelector<HTMLInputElement>('#nomeOuRazaoSocial')!.disabled).toBe(true);
    expect(tela.querySelector('button[type=submit]')).toBeNull();
  });
});
