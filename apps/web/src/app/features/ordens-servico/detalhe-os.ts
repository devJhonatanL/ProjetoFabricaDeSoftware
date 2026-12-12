import { Component, HostListener, OnInit, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ROTULO_PRIORIDADE,
  ROTULO_STATUS_OS,
  errosPorCampo,
  formatarData,
  formatarDataHora,
  lerErro,
} from '../../core/api';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { formatarDocumento, formatarTelefone } from '../clientes/clientes-api.service';
import { AcoesOs } from './acoes-os';
import { FormAgendamento } from './form-agendamento';
import { OsApiService, OsDetalhe } from './os-api.service';

type Aba = 'geral' | 'agendamento' | 'execucao' | 'historico';

/**
 * UC-11: detalhe da OS em abas (Visão geral, Agendamento, Execução e
 * Histórico). Usado como página completa (`/ordens-servico/:numero`) e como
 * painel lateral do quadro (`painel = true`). UC-12: Administrador e Atendente
 * editam a solicitação enquanto a OS está Aberta ou Agendada.
 */
@Component({
  selector: 'app-detalhe-os',
  imports: [ReactiveFormsModule, RouterLink, FormAgendamento, AcoesOs],
  template: `
    @if (carregando()) {
      <section class="cartao" aria-busy="true"><p>Carregando…</p></section>
    } @else if (os(); as os) {
      <section class="cartao" [attr.aria-labelledby]="'titulo-' + os.numero">
        <header class="cabecalho-os">
          <div>
            <p class="numero" data-teste="numero-os">{{ os.numero }}</p>
            <h2 [id]="'titulo-' + os.numero">{{ os.servicoSolicitado }}</h2>
            <div class="meta">
              <span class="selo" [attr.data-status]="os.status" data-teste="status">{{ rotuloStatus[os.status] }}</span>
              <span class="prioridade" [attr.data-prioridade]="os.prioridade ?? ''">
                {{ os.prioridade ? 'Prioridade ' + rotuloPrioridade[os.prioridade] : 'Prioridade a definir' }}
              </span>
              <span>{{ os.cliente.nomeOuRazaoSocial }} · {{ os.agendamento?.tecnico?.nome ?? 'Técnico não atribuído' }}</span>
            </div>
          </div>
          @if (painel()) {
            <div class="controles-painel">
              <a class="botao" [routerLink]="['/ordens-servico', os.numero]" data-teste="pagina-completa">Página completa</a>
              <button type="button" (click)="fechar.emit()" aria-label="Fechar detalhe" data-teste="fechar-painel">Fechar</button>
            </div>
          }
        </header>

        @if (sucesso()) { <p class="sucesso" role="status">{{ sucesso() }}</p> }
        @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

        <!-- Ações conforme perfil e estado (diagrama de estados da OS); a API repete todas as verificações. -->
        <div class="acoes-contexto">
          @if (!acaoAgenda()) {
            @if (podeAgendar()) {
              <div class="acoes">
                <button type="button" class="primario" (click)="abrirAgenda('agendar')" data-teste="agendar">Agendar visita</button>
              </div>
            } @else if (podeReagendar()) {
              <div class="acoes">
                <button type="button" (click)="abrirAgenda('reagendar')" data-teste="reagendar">Reagendar</button>
              </div>
            }
          }
          <app-acoes-os [os]="os" (concluido)="aposAcao($event)" />
        </div>

        <div class="abas abas-detalhe" role="tablist" aria-label="Seções da OS">
          @for (a of abas; track a.id) {
            <button type="button" role="tab" [attr.aria-selected]="aba() === a.id" [attr.aria-controls]="'aba-' + a.id"
                    [id]="'guia-' + a.id" (click)="aba.set(a.id)" [attr.data-teste]="'aba-' + a.id">{{ a.rotulo }}</button>
          }
        </div>

        @switch (aba()) {
          @case ('geral') {
            <div role="tabpanel" id="aba-geral" aria-labelledby="guia-geral">
              <h3>Solicitação</h3>
              @if (editando()) {
                <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate>
                  <label for="servicoSolicitado">Serviço solicitado</label>
                  <input id="servicoSolicitado" placeholder="Ex.: Instalação, Reparo, Troca de equipamento" formControlName="servicoSolicitado"
                         maxlength="60" [attr.aria-invalid]="!!erros()['servicoSolicitado']" />
                  @if (erros()['servicoSolicitado']; as m) { <p class="erro-campo">{{ m }}</p> }
                  <label for="descricao">Descrição</label>
                  <textarea id="descricao" placeholder="Ex.: Cliente relata que a internet cai várias vezes ao dia." formControlName="descricao"
                            maxlength="1000" rows="4" [attr.aria-invalid]="!!erros()['descricao']"></textarea>
                  <small class="dica">{{ formulario.controls.descricao.value.length }}/1000</small>
                  @if (erros()['descricao']; as m) { <p class="erro-campo">{{ m }}</p> }
                  <div class="acoes">
                    <button type="submit" class="primario" [disabled]="enviando()">{{ enviando() ? 'Salvando…' : 'Salvar' }}</button>
                    <button type="button" (click)="cancelarEdicao()">Cancelar</button>
                  </div>
                </form>
              } @else {
                <dl class="dados">
                  <dt>Serviço solicitado</dt><dd data-teste="servico">{{ os.servicoSolicitado }}</dd>
                  <dt>Descrição</dt><dd class="texto-longo">{{ os.descricao }}</dd>
                </dl>
                @if (podeEditar()) {
                  <button type="button" (click)="iniciarEdicao()" data-teste="editar">Editar solicitação</button>
                }
              }

              <h3>Cliente e serviço</h3>
              <dl class="dados">
                <dt>Cliente</dt>
                <dd>
                  {{ os.cliente.nomeOuRazaoSocial }}
                  @if (os.cliente.cpfOuCnpj) { · {{ formatarDocumento(os.cliente.cpfOuCnpj) }} }
                  · {{ formatarTelefone(os.cliente.telefone) }}
                </dd>
                <dt>Serviço contratado</dt><dd>{{ os.contratacao.plano.nome }} ({{ os.contratacao.tipoServico.nome }})</dd>
                <dt>Endereço de atendimento</dt>
                <dd data-teste="endereco">
                  {{ os.enderecoAtendimento }}
                  <small class="dica">Copiado da contratação na abertura da OS.</small>
                </dd>
              </dl>

              <h3>Informações gerais</h3>
              <dl class="dados">
                <dt>Aberta em</dt><dd>{{ formatarDataHora(os.dataAbertura) }}</dd>
                <dt>Prioridade</dt><dd>{{ os.prioridade ? rotuloPrioridade[os.prioridade] : 'Definida no agendamento' }}</dd>
                <dt>Status</dt><dd>{{ rotuloStatus[os.status] }}</dd>
              </dl>

              @if (os.justificativaCancelamento) {
                <h3>Cancelamento</h3>
                <p class="texto-longo">{{ os.justificativaCancelamento }}</p>
              }
            </div>
          }
          @case ('agendamento') {
            <div role="tabpanel" id="aba-agendamento" aria-labelledby="guia-agendamento">
              @if (acaoAgenda(); as modo) {
                <app-form-agendamento [modo]="modo" [os]="os" (concluido)="aposAgendar($event)" (cancelado)="acaoAgenda.set(null)" />
              }
              @if (os.agendamento; as a) {
                <dl class="dados" data-teste="agendamento">
                  <dt>Técnico</dt><dd>{{ a.tecnico.nome }}</dd>
                  <dt>Visita</dt><dd>{{ formatarData(a.dataVisita) }} às {{ a.horarioVisita }}</dd>
                  <dt>Prioridade</dt><dd>{{ os.prioridade ? rotuloPrioridade[os.prioridade] : 'A definir' }}</dd>
                  @if (a.observacoes) { <dt>Observações</dt><dd class="texto-longo">{{ a.observacoes }}</dd> }
                </dl>
                <p class="dica">Reagendamentos alteram esta mesma visita; os valores anteriores ficam no histórico.</p>
              } @else if (!acaoAgenda()) {
                <p class="dica">Visita ainda não agendada.</p>
              }
            </div>
          }
          @case ('execucao') {
            <div role="tabpanel" id="aba-execucao" aria-labelledby="guia-execucao">
              @if (os.execucao; as e) {
                <dl class="dados" data-teste="execucao">
                  <dt>Início</dt><dd>{{ formatarDataHora(e.inicio) }}</dd>
                  <dt>Atividades</dt><dd class="texto-longo">{{ e.atividades ?? '—' }}</dd>
                  @if (e.observacoes) { <dt>Observações</dt><dd class="texto-longo">{{ e.observacoes }}</dd> }
                  <dt>Resultado</dt><dd class="texto-longo">{{ e.resultado ?? '—' }}</dd>
                  <dt>Conclusão</dt><dd data-teste="conclusao">{{ e.dataConclusao ? formatarData(e.dataConclusao) + (e.horaConclusao ? ' às ' + e.horaConclusao : '') : '—' }}</dd>
                </dl>
                <h3>Materiais utilizados</h3>
                @if (e.materiais.length > 0) {
                  <table data-teste="materiais">
                    <thead><tr><th>Descrição</th><th>Quantidade</th><th>Unidade</th></tr></thead>
                    <tbody>
                      @for (m of e.materiais; track $index) {
                        <tr><td>{{ m.descricao }}</td><td>{{ m.quantidade.replace('.', ',') }}</td><td>{{ m.unidade ?? '—' }}</td></tr>
                      }
                    </tbody>
                  </table>
                } @else {
                  <p class="dica">Nenhum material registrado.</p>
                }
              } @else {
                <p class="dica">Atendimento ainda não iniciado.</p>
              }
            </div>
          }
          @case ('historico') {
            <div role="tabpanel" id="aba-historico" aria-labelledby="guia-historico">
              <ol class="linha-tempo" data-teste="historico">
                @for (h of os.historico; track $index) {
                  <li>
                    <span class="quando">{{ formatarDataHora(h.dataHora) }} · {{ h.funcionario.nome }}</span><br />
                    @if (!h.statusAnterior) {
                      <strong>OS aberta</strong> ({{ rotuloStatus[h.statusNovo] }})
                    } @else if (h.statusAnterior === h.statusNovo) {
                      <strong>Visita reagendada</strong> ({{ rotuloStatus[h.statusNovo] }})
                    } @else {
                      <strong>{{ rotuloStatus[h.statusAnterior] }} → {{ rotuloStatus[h.statusNovo] }}</strong>
                    }
                    @if (h.motivoOuObservacoes) { <p class="motivo">{{ h.motivoOuObservacoes }}</p> }
                  </li>
                }
              </ol>
            </div>
          }
        }

        @if (!painel()) {
          <p><a routerLink="/ordens-servico">Voltar às ordens de serviço</a></p>
        }
      </section>
    } @else {
      <section class="cartao">
        <p class="erro" role="alert">{{ erro() }}</p>
        @if (painel()) {
          <button type="button" (click)="fechar.emit()">Fechar</button>
        } @else {
          <a routerLink="/ordens-servico">Voltar às ordens de serviço</a>
        }
      </section>
    }
  `,
})
export class DetalheOs implements OnInit {
  readonly numero = input.required<string>();
  /** `?editar=1`, vindo do botão Editar da lista: abre direto o formulário da solicitação. */
  readonly editar = input<string>();
  /** Exibido como painel lateral do quadro (com Página completa e Fechar). */
  readonly painel = input(false);
  readonly fechar = output<void>();
  /** Uma ação alterou a OS: o quadro recarrega a lista. */
  readonly alterada = output<void>();

  private readonly api = inject(OsApiService);
  private readonly sessao = inject(SessaoService);
  private readonly acoes = viewChild(AcoesOs);

  protected readonly rotuloStatus = ROTULO_STATUS_OS;
  protected readonly rotuloPrioridade = ROTULO_PRIORIDADE;
  protected readonly formatarDataHora = formatarDataHora;
  protected readonly formatarData = formatarData;
  protected readonly formatarDocumento = formatarDocumento;
  protected readonly formatarTelefone = formatarTelefone;
  protected readonly abas: { id: Aba; rotulo: string }[] = [
    { id: 'geral', rotulo: 'Visão geral' },
    { id: 'agendamento', rotulo: 'Agendamento' },
    { id: 'execucao', rotulo: 'Execução' },
    { id: 'historico', rotulo: 'Histórico' },
  ];
  protected readonly aba = signal<Aba>('geral');

  protected readonly os = signal<OsDetalhe | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly sucesso = signal(consumirMensagemSucesso());
  protected readonly editando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly formulario = inject(FormBuilder).nonNullable.group({ servicoSolicitado: '', descricao: '' });

  /** UC-12: só antes do início do atendimento, por Administrador ou Atendente. */
  protected readonly podeEditar = computed(() => {
    const status = this.os()?.status;
    return this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO') && (status === 'ABERTA' || status === 'AGENDADA');
  });

  /** UC-13: Administrador ou Supervisor técnico agenda OS Aberta e reagenda OS Agendada. */
  private readonly podeGerenciarAgenda = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'SUPERVISOR_TECNICO'));
  protected readonly podeAgendar = computed(() => this.podeGerenciarAgenda() && this.os()?.status === 'ABERTA');
  protected readonly podeReagendar = computed(() => this.podeGerenciarAgenda() && this.os()?.status === 'AGENDADA');
  protected readonly acaoAgenda = signal<'agendar' | 'reagendar' | null>(null);

  async ngOnInit(): Promise<void> {
    await this.carregar();
    if (this.editar() && this.podeEditar()) this.iniciarEdicao();
  }

  /**
   * No painel, Escape fecha o painel só quando nenhum formulário está aberto:
   * a camada de cima (formulário) trata o Escape primeiro.
   */
  @HostListener('document:keydown.escape', ['$event'])
  protected aoEscape(evento: Event): void {
    if (!this.painel() || evento.defaultPrevented) return;
    if (this.editando() || this.acaoAgenda() || this.acoes()?.formularioAberto()) return;
    this.fechar.emit();
  }

  protected abrirAgenda(modo: 'agendar' | 'reagendar'): void {
    this.acaoAgenda.set(modo);
    this.aba.set('agendamento');
  }

  protected aposAcao(mensagem: string): Promise<void> {
    return this.aposAgendar(mensagem);
  }

  protected async aposAgendar(mensagem: string): Promise<void> {
    this.acaoAgenda.set(null);
    this.erro.set('');
    this.sucesso.set(mensagem);
    this.alterada.emit();
    await this.carregar();
  }

  private async carregar(): Promise<void> {
    const pedido = this.numero();
    try {
      const os = await this.api.obter(pedido);
      // Respostas antigas (outra OS aberta nesse meio-tempo) são ignoradas.
      if (pedido === this.numero()) this.os.set(os);
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  protected iniciarEdicao(): void {
    const os = this.os();
    if (!os) return;
    this.formulario.setValue({ servicoSolicitado: os.servicoSolicitado, descricao: os.descricao });
    this.erros.set({});
    this.aba.set('geral');
    this.editando.set(true);
  }

  protected cancelarEdicao(): void {
    this.editando.set(false);
  }

  protected async salvar(): Promise<void> {
    if (this.enviando()) return;
    this.enviando.set(true);
    this.erros.set({});
    this.erro.set('');
    this.sucesso.set('');
    try {
      const resposta = await this.api.editarSolicitacao(this.numero(), this.formulario.getRawValue());
      this.editando.set(false);
      this.sucesso.set(resposta.mensagem);
      this.alterada.emit();
      await this.carregar();
    } catch (falha) {
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erro.set(erro.mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
