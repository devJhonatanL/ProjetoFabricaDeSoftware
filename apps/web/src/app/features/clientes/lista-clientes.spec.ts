import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { ConfirmacaoService } from '../../core/confirmacao.service';
import { formatarDocumento } from './clientes-api.service';
import { ListaClientes } from './lista-clientes';

const cliente = {
  id: '3',
  tipoPessoa: 'PJ',
  nomeOuRazaoSocial: 'Mercado Bom Preço Ltda',
  cpfOuCnpj: '11222333000181',
  nascimento: null,
  telefone: '62988887777',
  email: 'contato@bompreco.com',
  endereco: 'Av. Brasil',
  cidade: 'Goianésia',
  uf: 'GO',
  status: 'ATIVO',
};

describe('Formatação de documentos', () => {
  it('formata CPF, CNPJ numérico e CNPJ alfanumérico', () => {
    expect(formatarDocumento('52998224725')).toBe('529.982.247-25');
    expect(formatarDocumento('11222333000181')).toBe('11.222.333/0001-81');
    expect(formatarDocumento('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
  });
});

describe('Lista de clientes (UC-04)', () => {
  let http: HttpTestingController;
  let confirmar: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    confirmar = vi.fn();
    configurarTeste([], [{ provide: ConfirmacaoService, useValue: { confirmar } }]);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function abrir() {
    const fixture = TestBed.createComponent(ListaClientes);
    await fixture.whenStable();
    http.expectOne('/api/clientes').flush({ itens: [cliente] });
    await aguardar();
    await fixture.whenStable();
    return { fixture, tela: fixture.nativeElement as HTMLElement };
  }

  it('formata o documento e, para o Gestor, só oferece consulta', async () => {
    await autenticarComo({ perfil: 'GESTOR' });
    const { tela } = await abrir();

    expect(tela.textContent).toContain('11.222.333/0001-81');
    expect(tela.querySelector('[data-teste="novo"]')).toBeNull();
    expect([...tela.querySelectorAll('button')].map((b) => b.textContent?.trim())).not.toContain('Inativar');
    expect(tela.querySelector('td.acoes-linha a')?.textContent).toBe('Ver');
  });

  it('Atendente inativa com MSGC-01; recusar a confirmação não envia nada', async () => {
    await autenticarComo({ perfil: 'ATENDENTE' });
    const { fixture, tela } = await abrir();
    const inativar = [...tela.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Inativar')!;

    confirmar.mockReturnValue(false);
    inativar.click();
    expect(confirmar).toHaveBeenCalledWith('Deseja inativar este registro? O histórico será preservado.');
    http.expectNone('/api/clientes/3/status');

    confirmar.mockReturnValue(true);
    inativar.click();
    const requisicao = http.expectOne('/api/clientes/3/status');
    expect(requisicao.request.body).toEqual({ status: 'INATIVO' });
    requisicao.flush({ codigo: 'MSGS-03', mensagem: 'Registro inativado com sucesso.' });
    await aguardar();
    http.expectOne('/api/clientes').flush({ itens: [{ ...cliente, status: 'INATIVO' }] });
    await aguardar();
    await fixture.whenStable();

    expect(tela.querySelector('.sucesso')?.textContent).toContain('Registro inativado com sucesso.');
  });
});
