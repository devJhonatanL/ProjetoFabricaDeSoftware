import { Component, ElementRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CampoData } from '../../core/campos-data';
import {
  ROTULO_PRIORIDADE,
  ROTULO_STATUS_OS,
  STATUS_OS,
  StatusOs,
  errosPorCampo,
  formatarData,
  formatarDataHora,
  lerErro,
} from '../../core/api';
import { SessaoService } from '../../core/sessao.service';
import { DetalheOs } from './detalhe-os';
import { FiltroOs, OsApiService, OsItem } from './os-api.service';

const TAMANHO_PAGINA = 20;
const CHAVE_COLUNAS = 'sistema-os:v1:colunas-quadro-os';

type Coluna = 'cliente' | 'status' | 'tecnico' | 'prioridade' | 'abertura' | 'endereco';
const COLUNAS: { id: Coluna; rotulo: string; padrao: boolean }[] = [
  { id: 'cliente', rotulo: 'Cliente', padrao: true },
  { id: 'status', rotulo: 'Status', padrao: true },
  { id: 'tecnico', rotulo: 'Técnico', padrao: true },
  { id: 'prioridade', rotulo: 'Prioridade', padrao: true },
  { id: 'abertura', rotulo: 'Abertura', padrao: true },
  { id: 'endereco', rotulo: 'Endereço', padrao: false },
];

interface Grupo {
  status: StatusOs | null;
  rotulo: string;
  itens: OsItem[];
}

/**
 * Quadro de OS (UC-11), inspirado na organização da monday.com: cabeçalho,
 * ferramentas compactas, grupos por status recolhíveis e detalhe em painel
 * lateral (`?os=OS-AAAA-NNNN`). A consulta continua paginada no servidor; o
 * agrupamento vale para a página exibida e isso é informado na tela.
 * O Técnico vê só as OS atribuídas a ele, restrição aplicada pela API.
 */
@Component({
  selector: 'app-lista-os',
  imports: [ReactiveFormsModule, RouterLink, CampoData, DetalheOs],
  template: `
    <section class="quadro">
      <div class="titulo-acoes">
        <div>
          <h2>{{ ehTecnico() ? 'Minhas ordens de serviço' : 'Ordens de serviço' }}</h2>
          <p class="subtitulo">
            Acompanhe solicitações, visitas e atendimento ·
            <strong data-teste="total">{{ total() }} {{ total() === 1 ? 'ordem encontrada' : 'ordens encontradas' }}</strong>
          </p>
        </div>
        @if (podeAbrir()) {
          <a routerLink="/ordens-servico/nova" class="botao primario" data-teste="nova">+ Abrir OS</a>
        }
      </div>

      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

      <div class="ferramentas">
        <form class="busca" role="search" (ngSubmit)="pesquisar(1)" [formGroup]="busca">
          <label class="visualmente-oculto" for="campoBusca">Pesquisar por</label>
          <select id="campoBusca" formControlName="campo" aria-label="Pesquisar por">
            <option value="numero">Número</option>
            <option value="cliente">Cliente</option>
          </select>
          <label class="visualmente-oculto" for="termo">Termo da pesquisa</label>
          <input id="termo" formControlName="termo"
                 [placeholder]="busca.controls.campo.value === 'numero' ? 'Ex.: OS-2026-0001' : 'Ex.: José da Silva'" />
          <button type="submit">Pesquisar</button>
        </form>
        <button type="button" (click)="painelFiltros.set(!painelFiltros())" [attr.aria-expanded]="painelFiltros()"
                aria-controls="painel-filtros" data-teste="filtros">
          Filtros @if (qtdFiltros() > 0) { <span class="contador">{{ qtdFiltros() }}</span> }
        </button>
        <label class="ferramenta-rotulo">
          Agrupar:
          <select [value]="agrupar()" (change)="agrupar.set($any($event.target).value)" data-teste="agrupar">
            <option value="status">Status</option>
            <option value="nenhum">Sem agrupamento</option>
          </select>
        </label>
        <div class="menu-suspenso">
          <button type="button" (click)="menuColunas.set(!menuColunas())" [attr.aria-expanded]="menuColunas()" data-teste="colunas">Colunas</button>
          @if (menuColunas()) {
            <div class="lista-opcoes" role="group" aria-label="Colunas visíveis" (keydown.escape)="menuColunas.set(false)">
              @for (c of colunas; track c.id) {
                <label><input type="checkbox" [checked]="visivel(c.id)" (change)="alternarColuna(c.id)" /> {{ c.rotulo }}</label>
              }
            </div>
          }
        </div>
        <button type="button" (click)="pesquisar(pagina())" data-teste="atualizar">Atualizar</button>
      </div>

      @if (painelFiltros()) {
        <form id="painel-filtros" class="painel-filtros" [formGroup]="filtros" (ngSubmit)="pesquisar(1)" aria-label="Filtros">
          <div>
            <label for="status">Status</label>
            <select id="status" formControlName="status">
              <option value="">Todos</option>
              @for (s of statusOs; track s) { <option [value]="s">{{ rotuloStatus[s] }}</option> }
            </select>
          </div>
          <div>
            <label for="dataInicial">Aberta de</label>
            <input id="dataInicial" appData formControlName="dataInicial" [attr.aria-invalid]="!!errosFiltro()['dataInicial']" />
          </div>
          <div>
            <label for="dataFinal">até</label>
            <input id="dataFinal" appData formControlName="dataFinal" />
          </div>
          <div class="acoes-filtro">
            <button type="submit" class="primario">Aplicar</button>
          </div>
          @if (errosFiltro()['dataInicial']; as m) {
            <p class="erro-campo campo-largo" data-teste="erro-periodo">{{ m }}</p>
          }
        </form>
      }

      @if (chips().length > 0) {
        <div class="chips" data-teste="chips">
          @for (chip of chips(); track chip.chave) {
            <span class="chip">{{ chip.texto }}
              <button type="button" (click)="removerFiltro(chip.chave)" [attr.aria-label]="'Remover filtro ' + chip.texto">×</button>
            </span>
          }
          <button type="button" class="link-secundario" (click)="limpar()">Limpar filtros</button>
        </div>
      }

      @if (carregando()) {
        <p aria-busy="true">Carregando…</p>
      } @else if (itens().length === 0) {
        <p data-teste="vazio">{{ mensagemVazia() }}</p>
        @if (chips().length > 0) { <button type="button" (click)="limpar()">Limpar filtros</button> }
      } @else {
        @if (agrupar() === 'status') {
          <p class="nota-escopo" data-teste="nota-escopo">Agrupamento dos resultados desta página ({{ itens().length }} de {{ total() }}).</p>
        }
        @for (g of grupos(); track g.rotulo) {
          <div class="grupo-os">
            @if (g.status) {
              <button type="button" class="grupo-cabecalho" (click)="alternarGrupo(g.status)" [attr.aria-expanded]="!recolhidos().has(g.status)"
                      [attr.data-teste]="'grupo-' + g.status">
                <span class="seta" aria-hidden="true">▾</span>
                <span class="marcador" aria-hidden="true"></span>
                {{ g.rotulo }} <span class="quantidade">· {{ g.itens.length }} nesta página</span>
              </button>
            }
            @if (!g.status || !recolhidos().has(g.status)) {
              <div class="tabela-quadro">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Número</th>
                      <th scope="col">Serviço solicitado</th>
                      @if (visivel('cliente')) { <th scope="col">Cliente</th> }
                      @if (visivel('status')) { <th scope="col">Status</th> }
                      @if (visivel('tecnico')) { <th scope="col">Técnico</th> }
                      @if (visivel('prioridade')) { <th scope="col">Prioridade</th> }
                      @if (visivel('abertura')) { <th scope="col">Abertura</th> }
                      @if (visivel('endereco')) { <th scope="col">Endereço</th> }
                      <th scope="col">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (os of g.itens; track os.numero) {
                      <tr [class.selecionada]="os.numero === osAberta()">
                        <td data-rotulo="Número" data-teste="numero" class="numero-os">{{ os.numero }}</td>
                        <td data-rotulo="Serviço" class="quebra">
                          <button type="button" class="link-linha" (click)="abrirPainel(os.numero, $event)">{{ os.servicoSolicitado }}</button>
                        </td>
                        @if (visivel('cliente')) { <td data-rotulo="Cliente" class="quebra">{{ os.cliente.nomeOuRazaoSocial }}</td> }
                        @if (visivel('status')) {
                          <td data-rotulo="Status"><span class="selo" [attr.data-status]="os.status">{{ rotuloStatus[os.status] }}</span></td>
                        }
                        @if (visivel('tecnico')) {
                          <td data-rotulo="Técnico">
                            @if (os.tecnico) { {{ os.tecnico.nome }} } @else { <span class="nao-atribuido">Não atribuído</span> }
                          </td>
                        }
                        @if (visivel('prioridade')) {
                          <td data-rotulo="Prioridade">
                            <span class="prioridade" [attr.data-prioridade]="os.prioridade ?? ''">
                              @if (os.prioridade === 'ALTA') { <span aria-hidden="true">▲</span> }
                              {{ os.prioridade ? rotuloPrioridade[os.prioridade] : 'A definir' }}
                            </span>
                          </td>
                        }
                        @if (visivel('abertura')) { <td data-rotulo="Abertura">{{ formatarDataHora(os.dataAbertura) }}</td> }
                        @if (visivel('endereco')) { <td data-rotulo="Endereço" class="quebra">{{ os.enderecoAtendimento }}</td> }
                        <td data-rotulo="Ações" class="acoes-linha">
                          <a class="botao" [routerLink]="['/ordens-servico']" [queryParams]="{ os: os.numero }" data-teste="abrir"
                             (click)="lembrarFoco($event)" [attr.aria-label]="'Abrir ' + os.numero">Abrir</a>
                          @if (podeEditar(os)) {
                            <a class="botao" [routerLink]="['/ordens-servico']" [queryParams]="{ os: os.numero, editar: 1 }" data-teste="editar"
                               (click)="lembrarFoco($event)" [attr.aria-label]="'Editar ' + os.numero">Editar</a>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
        }
        <nav class="paginacao" aria-label="Páginas">
          <button type="button" (click)="pesquisar(pagina() - 1)" [disabled]="pagina() <= 1">Anterior</button>
          <span data-teste="pagina">Página {{ pagina() }} de {{ totalPaginas() }} · {{ total() }} OS</span>
          <button type="button" (click)="pesquisar(pagina() + 1)" [disabled]="pagina() >= totalPaginas()">Próxima</button>
        </nav>
      }
    </section>

    @if (osAberta(); as numero) {
      <div class="fundo-painel" (click)="fecharPainel()" aria-hidden="true"></div>
      <aside class="painel-lateral" role="dialog" aria-modal="true" [attr.aria-label]="'Detalhe da ' + numero" data-teste="painel">
        @for (n of [numero]; track n) {
          <app-detalhe-os [numero]="n" [painel]="true" [editar]="editar()" (fechar)="fecharPainel()" (alterada)="pesquisar(pagina())" />
        }
      </aside>
    }
  `,
})
export class ListaOs implements OnInit {
  /** Query params (withComponentInputBinding): `?os=` abre o painel; `&editar=1` já abre a edição. */
  readonly os = input<string>();
  readonly editar = input<string>();

  private readonly api = inject(OsApiService);
  private readonly sessao = inject(SessaoService);
  private readonly router = inject(Router);
  private readonly elemento = inject(ElementRef<HTMLElement>);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly statusOs = STATUS_OS;
  protected readonly rotuloStatus = ROTULO_STATUS_OS;
  protected readonly rotuloPrioridade = ROTULO_PRIORIDADE;
  protected readonly formatarDataHora = formatarDataHora;
  protected readonly colunas = COLUNAS;
  protected readonly podeAbrir = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO'));
  protected readonly ehTecnico = computed(() => this.sessao.temPerfil('TECNICO'));
  protected readonly osAberta = computed(() => this.os() || null);

  protected readonly busca = this.fb.group({ campo: 'numero' as 'numero' | 'cliente', termo: '' });
  protected readonly filtros = this.fb.group({ status: '', dataInicial: '', dataFinal: '' });
  /** Filtros efetivamente aplicados na última consulta (chips e paginação). */
  private readonly aplicados = signal<FiltroOs>({});

  protected readonly itens = signal<OsItem[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly totalPaginas = computed(() => Math.max(1, Math.ceil(this.total() / TAMANHO_PAGINA)));
  protected readonly mensagemVazia = signal('Nenhum registro encontrado para os filtros informados.');
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly errosFiltro = signal<Record<string, string>>({});
  protected readonly painelFiltros = signal(false);
  protected readonly menuColunas = signal(false);
  protected readonly agrupar = signal<'status' | 'nenhum'>('status');
  protected readonly recolhidos = signal(new Set<StatusOs>());
  private readonly colunasVisiveis = signal<Set<Coluna>>(lerColunas());
  private ultimoFoco: HTMLElement | null = null;

  protected readonly qtdFiltros = computed(() => {
    const f = this.aplicados();
    return (f.status ? 1 : 0) + (f.dataInicial || f.dataFinal ? 1 : 0);
  });

  protected readonly chips = computed(() => {
    const f = this.aplicados();
    const chips: { chave: string; texto: string }[] = [];
    if (f.numero) chips.push({ chave: 'termo', texto: `Número: ${f.numero}` });
    if (f.cliente) chips.push({ chave: 'termo', texto: `Cliente: ${f.cliente}` });
    if (f.status) chips.push({ chave: 'status', texto: `Status: ${ROTULO_STATUS_OS[f.status]}` });
    if (f.dataInicial || f.dataFinal) {
      const de = f.dataInicial ? formatarData(f.dataInicial) : '…';
      const ate = f.dataFinal ? formatarData(f.dataFinal) : '…';
      chips.push({ chave: 'periodo', texto: `Aberta de ${de} a ${ate}` });
    }
    return chips;
  });

  protected readonly grupos = computed<Grupo[]>(() => {
    const itens = this.itens();
    if (this.agrupar() === 'nenhum') return [{ status: null, rotulo: 'Todas', itens }];
    return STATUS_OS.map((status) => ({ status, rotulo: ROTULO_STATUS_OS[status], itens: itens.filter((o) => o.status === status) })).filter(
      (g) => g.itens.length > 0,
    );
  });

  /** UC-12: a solicitação só é editável por Administrador ou Atendente, com a OS Aberta ou Agendada. */
  protected podeEditar(os: OsItem): boolean {
    return this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO') && (os.status === 'ABERTA' || os.status === 'AGENDADA');
  }

  ngOnInit(): void {
    void this.pesquisar(1);
  }

  async pesquisar(pagina: number): Promise<void> {
    const { campo, termo } = this.busca.getRawValue();
    const filtro: FiltroOs = {
      ...this.filtros.getRawValue(),
      // Um só parâmetro por vez: número OU cliente (a API aplica os dois em conjunto).
      ...(termo.trim() ? { [campo]: termo.trim() } : {}),
    };
    this.carregando.set(true);
    this.erro.set('');
    this.errosFiltro.set({});
    try {
      const resposta = await this.api.listar({ ...filtro, pagina, tamanho: TAMANHO_PAGINA });
      this.itens.set(resposta.itens);
      this.total.set(resposta.total);
      this.pagina.set(resposta.pagina);
      this.aplicados.set(filtro);
      if (resposta.mensagem) this.mensagemVazia.set(resposta.mensagem);
    } catch (falha) {
      // Filtros mantidos para correção (UC-11, FE-02).
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.errosFiltro.set(porCampo);
      if (Object.keys(porCampo).length > 0) this.painelFiltros.set(true);
      else this.erro.set(erro.mensagem);
      this.itens.set([]);
    } finally {
      this.carregando.set(false);
    }
  }

  protected removerFiltro(chave: string): void {
    if (chave === 'termo') this.busca.controls.termo.setValue('');
    if (chave === 'status') this.filtros.controls.status.setValue('');
    if (chave === 'periodo') this.filtros.patchValue({ dataInicial: '', dataFinal: '' });
    void this.pesquisar(1);
  }

  limpar(): void {
    this.busca.reset();
    this.filtros.reset();
    void this.pesquisar(1);
  }

  protected visivel(coluna: Coluna): boolean {
    return this.colunasVisiveis().has(coluna);
  }

  protected alternarColuna(coluna: Coluna): void {
    const novas = new Set(this.colunasVisiveis());
    if (novas.has(coluna)) novas.delete(coluna);
    else novas.add(coluna);
    this.colunasVisiveis.set(novas);
    try {
      localStorage.setItem(CHAVE_COLUNAS, JSON.stringify([...novas]));
    } catch {
      /* preferência local opcional */
    }
  }

  protected alternarGrupo(status: StatusOs): void {
    const novos = new Set(this.recolhidos());
    if (novos.has(status)) novos.delete(status);
    else novos.add(status);
    this.recolhidos.set(novos);
  }

  protected lembrarFoco(evento: Event): void {
    this.ultimoFoco = evento.currentTarget as HTMLElement;
  }

  protected abrirPainel(numero: string, evento: Event): void {
    this.lembrarFoco(evento);
    void this.router.navigate(['/ordens-servico'], { queryParams: { os: numero } });
  }

  /** Fecha o painel mantendo filtros, página e rolagem; o foco volta para quem abriu. */
  protected fecharPainel(): void {
    const foco = this.ultimoFoco;
    void this.router.navigate(['/ordens-servico']).then(() => {
      if (foco && this.elemento.nativeElement.contains(foco)) foco.focus();
    });
  }
}

function lerColunas(): Set<Coluna> {
  try {
    const salvas = JSON.parse(localStorage.getItem(CHAVE_COLUNAS) ?? 'null') as Coluna[] | null;
    if (Array.isArray(salvas)) return new Set(salvas.filter((c) => COLUNAS.some((x) => x.id === c)));
  } catch {
    /* preferência inválida: usa o padrão */
  }
  return new Set(COLUNAS.filter((c) => c.padrao).map((c) => c.id));
}
