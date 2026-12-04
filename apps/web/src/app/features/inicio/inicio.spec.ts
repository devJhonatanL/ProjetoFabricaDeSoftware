import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { aguardar, autenticarComo, configurarTeste } from '../../../testes/apoio';
import { Inicio, Painel } from './inicio';

const painel: Painel = {
  referencia: { hoje: '2026-11-30', mes: '2026-11' },
  agendadas: 17,
  concluidasNoMes: 18,
  canceladasNoMes: 2,
  altaPrioridadePendentes: 9,
  emAtraso: 1,
  listas: {
    emAtraso: [
      { numero: 'OS-2026-0130', cliente: 'Ana Paula', status: 'AGENDADA', prioridade: 'MEDIA', tecnico: 'Carlos', dataVisita: '2026-11-28', horarioVisita: '14:00' },
    ],
    altaPrioridade: [],
  },
};

describe('Página inicial: painel de OS', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    configurarTeste();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function abrir(perfil: string, dados: Painel = painel) {
    await autenticarComo({ perfil: perfil as never });
    const fixture = TestBed.createComponent(Inicio);
    await fixture.whenStable();
    http.expectOne('/api/painel').flush(dados);
    await aguardar();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('mostra agendadas, concluídas e canceladas do mês, alta prioridade e em atraso', async () => {
    const tela = await abrir('GESTOR');
    const texto = (teste: string) => {
      const cartao = tela.querySelector(`[data-teste="${teste}"]`)!;
      return `${cartao.querySelector('.valor')?.textContent?.trim()} ${cartao.querySelector('.rotulo')?.textContent?.trim()}`;
    };
    expect(texto('agendadas')).toBe('17 Agendadas');
    expect(texto('concluidas')).toBe('18 Concluídas em novembro/2026');
    expect(texto('canceladas')).toBe('2 Canceladas em novembro/2026');
    expect(texto('alta')).toBe('9 Alta prioridade pendentes');
    expect(texto('atraso')).toBe('1 Em atraso');
  });

  it('lista as OS em atraso com link, visita no padrão brasileiro e técnico', async () => {
    const tela = await abrir('SUPERVISOR_TECNICO');
    const item = tela.querySelector('[data-teste="lista-atraso"] li')!;
    expect(item.querySelector('a')?.getAttribute('href')).toBe('/ordens-servico/OS-2026-0130');
    expect(item.textContent).toContain('Visita 28/11/2026 às 14:00');
    expect(item.textContent).toContain('Carlos');
    expect(tela.textContent).toContain('Nenhuma OS de alta prioridade pendente.');
  });

  it('Técnico vê o aviso de que os números são das OS dele e não tem atalho de abrir OS', async () => {
    const tela = await abrir('TECNICO', { ...painel, listas: { emAtraso: [], altaPrioridade: [] } });
    expect(tela.textContent).toContain('números das suas OS');
    expect(tela.querySelector('[data-teste="sem-atraso"]')).not.toBeNull();
    expect(tela.querySelector('a[href="/ordens-servico/nova"]')).toBeNull();
  });
});
