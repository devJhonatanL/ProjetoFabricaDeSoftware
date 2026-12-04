import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Perfil, ROTULO_PERFIL } from './core/api';
import { SessaoService } from './core/sessao.service';

interface ItemMenu {
  rota: string;
  rotulo: string;
  icone: string;
  perfis: Perfil[] | 'todos';
  exato?: boolean;
}
interface GrupoMenu {
  titulo: string;
  itens: ItemMenu[];
}

/** Ícones lineares (traço de 1,8 px), todos no mesmo estilo. */
const ICONES: Record<string, string> = {
  inicio: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  os: 'M9 4h6l1 2h3v15H5V6h3zM9 11h6M9 15h4',
  clientes: 'M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M20 19v-1a3 3 0 0 0-2-2.8M17 5.2a3 3 0 0 1 0 5.6',
  contratacoes: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  catalogo: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  relatorios: 'M5 20V10M12 20V4M19 20v-7',
  funcionarios: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  recolher: 'M15 6l-6 6 6 6',
  expandir: 'M9 6l6 6-6 6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  sair: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
};

/**
 * Menu lateral (especificação de layout v2.0, seção 4.1). A visibilidade segue
 * os perfis já aplicados pelas rotas e pela API; grupos sem itens somem.
 * "Perfis de acesso" fica fora do menu (decisão do responsável, 30/11/2026):
 * botão no cadastro de funcionário e na lista de funcionários.
 */
const MENU: GrupoMenu[] = [
  {
    titulo: 'TRABALHO',
    itens: [
      { rota: '/', rotulo: 'Início', icone: 'inicio', perfis: 'todos', exato: true },
      { rota: '/ordens-servico', rotulo: 'Ordens de serviço', icone: 'os', perfis: 'todos' },
    ],
  },
  {
    titulo: 'CADASTROS',
    itens: [
      { rota: '/clientes', rotulo: 'Clientes', icone: 'clientes', perfis: ['ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR'] },
      { rota: '/contratacoes', rotulo: 'Contratações', icone: 'contratacoes', perfis: ['ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR'] },
      { rota: '/catalogo', rotulo: 'Catálogo', icone: 'catalogo', perfis: 'todos' },
    ],
  },
  { titulo: 'GESTÃO', itens: [{ rota: '/relatorios', rotulo: 'Relatórios', icone: 'relatorios', perfis: ['ADMINISTRADOR', 'GESTOR'] }] },
  { titulo: 'ADMINISTRAÇÃO', itens: [{ rota: '/funcionarios', rotulo: 'Funcionários', icone: 'funcionarios', perfis: ['ADMINISTRADOR'] }] },
];

/** Nome da seção exibido na barra superior, pela primeira parte da rota. */
const SECOES: Record<string, [string, string]> = {
  '': ['Trabalho', 'Início'],
  'ordens-servico': ['Trabalho', 'Ordens de serviço'],
  clientes: ['Cadastros', 'Clientes'],
  contratacoes: ['Cadastros', 'Contratações'],
  catalogo: ['Cadastros', 'Catálogo'],
  relatorios: ['Gestão', 'Relatórios'],
  funcionarios: ['Administração', 'Funcionários'],
  permissoes: ['Administração', 'Perfis de acesso'],
  'trocar-senha': ['Acesso', 'Trocar senha'],
};

const CHAVE_RECOLHIDA = 'sistema-os:v1:menu-recolhido';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  // Um único <router-outlet>, sempre no mesmo lugar: trocar de layout (entrar, sair,
  // trocar a senha) não recria a página aberta nem dispara consultas sem sessão.
  template: `
    <div class="app-shell" [class.sem-menu]="!comMenu()" [class.recolhida]="comMenu() && recolhida()"
         [class.expandida]="!recolhida()" [class.gaveta-aberta]="gavetaAberta()">
      @if (comMenu()) {
        <aside class="sidebar" aria-label="Menu lateral">
          <div class="sidebar-marca">
            <a routerLink="/">Sistema OS</a>
            <button type="button" class="botao-icone so-desktop" (click)="alternarRecolhida()"
                    [attr.aria-label]="recolhida() ? 'Expandir menu' : 'Recolher menu'" data-teste="recolher">
              <svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icones[recolhida() ? 'expandir' : 'recolher']" /></svg>
            </button>
          </div>
          <nav aria-label="Navegação principal">
            @for (grupo of menu(); track grupo.titulo) {
              <div class="sidebar-grupo" role="group" [attr.aria-label]="grupo.titulo">
                <p class="sidebar-titulo" aria-hidden="true">{{ grupo.titulo }}</p>
                @for (item of grupo.itens; track item.rota) {
                  <a class="sidebar-item" [routerLink]="item.rota" routerLinkActive="ativo"
                     [routerLinkActiveOptions]="{ exact: !!item.exato }" [attr.title]="recolhida() ? item.rotulo : null">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icones[item.icone]" /></svg>
                    <span class="rotulo-menu">{{ item.rotulo }}</span>
                  </a>
                }
              </div>
            }
          </nav>
          <div class="sidebar-usuario">
            <span class="iniciais" aria-hidden="true">{{ iniciais() }}</span>
            <div class="quem">
              <strong data-teste="usuario">{{ usuario()?.nome }}</strong>
              <span>{{ perfil() }}</span>
            </div>
            <button type="button" class="botao-icone" (click)="sair()" aria-label="Sair" title="Sair">
              <svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icones['sair']" /></svg>
            </button>
          </div>
        </aside>
        <div class="fundo-gaveta" (click)="gavetaAberta.set(false)" aria-hidden="true"></div>
      }

      <div class="principal">
        @if (comMenu()) {
          <header class="topo">
            <button type="button" class="botao-icone so-celular" (click)="gavetaAberta.set(true)" aria-label="Abrir menu"
                    [attr.aria-expanded]="gavetaAberta()">
              <svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icones['menu']" /></svg>
            </button>
            <span class="contexto" data-teste="contexto">{{ secao()[0] }} / <strong>{{ secao()[1] }}</strong></span>
          </header>
        } @else {
          <p class="marca-acesso">Sistema de Agendamento de OS</p>
        }
        <main [class.conteudo]="comMenu()" [class.acesso]="!comMenu()">
          <router-outlet />
        </main>
        @if (usuario()?.senhaTemporaria) {
          <!-- Troca obrigatória de senha: sem atalhos operacionais, só a opção de sair. -->
          <p class="dica sair-acesso">
            {{ usuario()?.nome }} · <button type="button" class="link-secundario" (click)="sair()">Sair</button>
          </p>
        }
      </div>
    </div>
  `,
})
export class App {
  protected readonly sessao = inject(SessaoService);
  private readonly router = inject(Router);
  protected readonly usuario = this.sessao.usuario;
  protected readonly icones = ICONES;
  /** Menu lateral só com sessão e senha definitiva (login e troca de senha usam a estrutura reduzida). */
  protected readonly comMenu = computed(() => !!this.usuario() && !this.usuario()!.senhaTemporaria);
  protected readonly perfil = computed(() => {
    const usuario = this.usuario();
    return usuario ? ROTULO_PERFIL[usuario.perfil] : '';
  });
  protected readonly iniciais = computed(() => {
    const partes = (this.usuario()?.nome ?? '').trim().split(/\s+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
  });
  protected readonly menu = computed(() =>
    MENU.map((grupo) => ({
      ...grupo,
      itens: grupo.itens.filter((item) => item.perfis === 'todos' || this.sessao.temPerfil(...item.perfis)),
    })).filter((grupo) => grupo.itens.length > 0),
  );
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((evento) => evento instanceof NavigationEnd),
      map((evento) => (evento as NavigationEnd).urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly secao = computed(() => {
    const primeira = this.url().split(/[?#]/)[0].split('/')[1] ?? '';
    return SECOES[primeira] ?? ['', ''];
  });
  protected readonly recolhida = signal(lerPreferencia());
  protected readonly gavetaAberta = signal(false);

  constructor() {
    // Ao navegar, a gaveta do celular fecha.
    this.router.events.pipe(filter((evento) => evento instanceof NavigationEnd)).subscribe(() => this.gavetaAberta.set(false));
  }

  protected alternarRecolhida(): void {
    this.recolhida.update((valor) => !valor);
    try {
      localStorage.setItem(CHAVE_RECOLHIDA, this.recolhida() ? '1' : '0');
    } catch {
      /* preferência local opcional */
    }
  }

  @HostListener('document:keydown.escape')
  protected fecharGaveta(): void {
    this.gavetaAberta.set(false);
  }

  async sair(): Promise<void> {
    await this.sessao.sair();
    await this.router.navigate(['/login']);
  }
}

function lerPreferencia(): boolean {
  try {
    return localStorage.getItem(CHAVE_RECOLHIDA) === '1';
  } catch {
    return false;
  }
}
