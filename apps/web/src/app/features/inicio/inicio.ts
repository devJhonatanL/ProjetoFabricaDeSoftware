import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ROTULO_PERFIL, ROTULO_PRIORIDADE, ROTULO_STATUS_OS, formatarData, lerErro } from '../../core/api';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';

export interface OsDoPainel {
  numero: string;
  cliente: string;
  status: string;
  prioridade: string | null;
  tecnico: string | null;
  dataVisita: string | null;
  horarioVisita: string | null;
}

export interface Painel {
  referencia: { hoje: string; mes: string };
  agendadas: number;
  concluidasNoMes: number;
  canceladasNoMes: number;
  altaPrioridadePendentes: number;
  emAtraso: number;
  listas: { emAtraso: OsDoPainel[]; altaPrioridade: OsDoPainel[] };
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Página inicial: painel com os números das OS (ajuste do responsável, 30/11/2026). */
@Component({
  selector: 'app-inicio',
  imports: [RouterLink],
  template: `
    <section class="cartao">
      @if (sucesso) {
        <p class="sucesso" role="status">{{ sucesso }}</p>
      }
      <div class="titulo-acoes">
        <h2>Olá, {{ usuario()?.nome }}</h2>
        <span class="dica">Perfil: <strong>{{ perfil() }}</strong>{{ ehTecnico() ? ' · números das suas OS' : '' }}</span>
      </div>

      @if (erro()) {
        <p class="erro" role="alert">{{ erro() }}</p>
      } @else if (!painel()) {
        <p>Carregando…</p>
      }

      @if (painel(); as p) {
        <div class="indicadores" data-teste="indicadores">
          <div class="indicador" data-teste="agendadas">
            <span class="valor">{{ p.agendadas }}</span>
            <span class="rotulo">Agendadas</span>
          </div>
          <div class="indicador" data-teste="concluidas">
            <span class="valor">{{ p.concluidasNoMes }}</span>
            <span class="rotulo">Concluídas em {{ mes() }}</span>
          </div>
          <div class="indicador" data-teste="canceladas">
            <span class="valor">{{ p.canceladasNoMes }}</span>
            <span class="rotulo">Canceladas em {{ mes() }}</span>
          </div>
          <div class="indicador alerta" data-teste="alta">
            <span class="valor">{{ p.altaPrioridadePendentes }}</span>
            <span class="rotulo">Alta prioridade pendentes</span>
          </div>
          <div class="indicador alerta" data-teste="atraso">
            <span class="valor">{{ p.emAtraso }}</span>
            <span class="rotulo">Em atraso</span>
          </div>
        </div>
        <p class="dica">
          Em atraso: OS ainda não concluída (Agendada ou Em Atendimento) cuja data da visita passou há mais de 1 dia.
          Alta prioridade pendentes: Agendada ou Em Atendimento.
        </p>

        <div class="paineis">
          <div>
            <h3>Em atraso</h3>
            @if (p.listas.emAtraso.length === 0) {
              <p class="dica" data-teste="sem-atraso">Nenhuma OS em atraso.</p>
            } @else {
              <ul class="lista-painel" data-teste="lista-atraso">
                @for (o of p.listas.emAtraso; track o.numero) {
                  <li>
                    <a [routerLink]="['/ordens-servico', o.numero]">{{ o.numero }}</a> · {{ o.cliente }}<br />
                    <span class="dica">Visita {{ visita(o) }} · {{ o.tecnico ?? 'sem técnico' }}</span>
                  </li>
                }
              </ul>
            }
          </div>
          <div>
            <h3>Alta prioridade pendentes</h3>
            @if (p.listas.altaPrioridade.length === 0) {
              <p class="dica">Nenhuma OS de alta prioridade pendente.</p>
            } @else {
              <ul class="lista-painel" data-teste="lista-alta">
                @for (o of p.listas.altaPrioridade; track o.numero) {
                  <li>
                    <a [routerLink]="['/ordens-servico', o.numero]">{{ o.numero }}</a> · {{ o.cliente }}<br />
                    <span class="dica">{{ rotuloStatus[o.status] }} · visita {{ visita(o) }} · {{ o.tecnico ?? 'sem técnico' }}</span>
                  </li>
                }
              </ul>
            }
          </div>
        </div>
      }

      <nav class="atalhos" aria-label="Operações">
        @if (sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')) {
          <a routerLink="/ordens-servico/nova">Abrir OS</a>
        }
        <a routerLink="/ordens-servico">Ordens de serviço</a>
        @if (sessao.temPerfil('ADMINISTRADOR', 'GESTOR')) {
          <a routerLink="/relatorios">Relatórios</a>
        }
      </nav>
    </section>
  `,
})
export class Inicio implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly sessao = inject(SessaoService);
  protected readonly usuario = this.sessao.usuario;
  protected readonly perfil = computed(() => {
    const usuario = this.usuario();
    return usuario ? ROTULO_PERFIL[usuario.perfil] : '';
  });
  protected readonly ehTecnico = computed(() => this.sessao.temPerfil('TECNICO'));
  protected readonly sucesso = consumirMensagemSucesso();
  protected readonly rotuloStatus = ROTULO_STATUS_OS;
  protected readonly rotuloPrioridade = ROTULO_PRIORIDADE;
  protected readonly painel = signal<Painel | null>(null);
  protected readonly erro = signal('');
  /** Mês de referência por extenso: "novembro/2026". */
  protected readonly mes = computed(() => {
    const ref = this.painel()?.referencia.mes;
    return ref ? `${MESES[Number(ref.slice(5, 7)) - 1]}/${ref.slice(0, 4)}` : '';
  });

  async ngOnInit(): Promise<void> {
    try {
      this.painel.set(await firstValueFrom(this.http.get<Painel>('/api/painel')));
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    }
  }

  protected visita(o: OsDoPainel): string {
    return o.dataVisita ? `${formatarData(o.dataVisita)} às ${o.horarioVisita}` : 'não agendada';
  }
}
