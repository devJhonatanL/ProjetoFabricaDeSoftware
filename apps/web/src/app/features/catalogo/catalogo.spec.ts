import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { FormularioPlano } from './formulario-plano';
import { FormularioTipo } from './formulario-tipo';
import { ListaPlanos } from './lista-planos';

const fibra = { id: '1', nome: 'Fibra Óptica', descricao: null, quantidadePlanos: 1 };
const plano = {
  id: '7',
  nome: 'Fibra 500 Mega',
  descricao: 'Internet residencial',
  tipoServico: { id: '1', nome: 'Fibra Óptica' },
};

describe('Telas do catálogo (UC-05, UC-06, UC-07)', () => {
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

  it('Técnico consulta planos sem comandos de manutenção', async () => {
    await autenticarComo({ perfil: 'TECNICO' });
    const fixture = TestBed.createComponent(ListaPlanos);
    await fixture.whenStable();
    http.expectOne('/api/planos').flush({ itens: [plano] });
    http.expectOne('/api/tipos-servico').flush({ itens: [fibra] });
    await aguardar();
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;

    expect(tela.textContent).toContain('Fibra 500 Mega');
    expect(tela.querySelector('[data-teste="novo"]')).toBeNull();
    expect(tela.textContent).not.toContain('Editar');
  });

  it('plano sem tipo cadastrado orienta a cadastrar o tipo antes (VA-01), sem formulário', async () => {
    await autenticarComo({ perfil: 'ADMINISTRADOR' });
    const fixture = TestBed.createComponent(FormularioPlano);
    await fixture.whenStable();
    http.expectOne('/api/tipos-servico').flush({ itens: [], codigo: 'MSGE-27', mensagem: 'Nenhum registro.' });
    await aguardar();
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;

    expect(tela.querySelector('[data-teste="sem-tipos"]')).not.toBeNull();
    expect(tela.querySelector('form')).toBeNull();
    expect(tela.querySelector('a[href="/catalogo/tipos/novo"]')).not.toBeNull();
  });

  it('cadastra plano vinculado ao tipo escolhido e mostra MSGE-12 junto do campo de tipo', async () => {
    await autenticarComo({ perfil: 'ADMINISTRADOR' });
    const fixture = TestBed.createComponent(FormularioPlano);
    await fixture.whenStable();
    http.expectOne('/api/tipos-servico').flush({ itens: [fibra] });
    await aguardar();
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;
    preencher(tela, { nome: 'Fibra 500 Mega', descricao: 'Internet residencial', tipoServicoId: '1' });

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/planos');
    expect(requisicao.request.body).toEqual({ nome: 'Fibra 500 Mega', descricao: 'Internet residencial', tipoServicoId: '1' });
    requisicao.flush(
      { codigo: 'MSGE-12', mensagem: 'Selecione um tipo de serviço cadastrado.', campo: 'tipoServicoId' },
      { status: 400, statusText: 'Bad Request' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-tipo"]')?.textContent).toContain('Selecione um tipo de serviço cadastrado');
    expect(navegar).not.toHaveBeenCalled();
  });

  it('edição de tipo mostra MSGE-06 para nome repetido e mantém o que foi digitado', async () => {
    await autenticarComo({ perfil: 'ADMINISTRADOR' });
    const fixture = TestBed.createComponent(FormularioTipo);
    fixture.componentRef.setInput('id', '1');
    await fixture.whenStable();
    http.expectOne('/api/tipos-servico/1').flush(fibra);
    await aguardar();
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;
    preencher(tela, { nome: 'radio' });

    tela.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const requisicao = http.expectOne('/api/tipos-servico/1');
    expect(requisicao.request.method).toBe('PUT');
    requisicao.flush(
      { codigo: 'MSGE-06', mensagem: 'Já existe um registro com este nome.', campo: 'nome' },
      { status: 409, statusText: 'Conflict' },
    );
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('[data-teste="erro-nome"]')?.textContent).toContain('Já existe um registro com este nome');
    expect(tela.querySelector<HTMLInputElement>('#nome')!.value).toBe('radio');
  });
});
