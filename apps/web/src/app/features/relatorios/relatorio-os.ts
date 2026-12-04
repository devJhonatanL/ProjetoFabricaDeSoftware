import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { CampoData } from '../../core/campos-data';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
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

interface Relatorio {
  filtros: { dataInicial: string; dataFinal: string; status: StatusOs | null };
  totais: Record<StatusOs, number>;
  total: number;
  itens: {
    numero: string;
    dataAbertura: string;
    cliente: string;
    servicoSolicitado: string;
    status: StatusOs;
    prioridade: string | null;
    tecnico: string | null;
    dataConclusao: string | null;
  horaConclusao?: string | null;
  }[];
  mensagem?: string;
}

const MSGE_23 = 'Não foi possível gerar a impressão ou o PDF. Tente novamente.';

/**
 * RF-06 / UC-21: relatório por período de abertura (dias incluídos) e status.
 * Imprimir e Exportar PDF usam os filtros do relatório já gerado — o mesmo
 * conjunto exibido na tela, completo (sem paginação).
 */
@Component({
  selector: 'app-relatorio-os',
  imports: [ReactiveFormsModule, CampoData],
  template: `
    <section class="cartao relatorio">
      <h2>Relatório de ordens de serviço</h2>

      <form [formGroup]="filtros" (ngSubmit)="gerar()" class="filtros nao-imprimir" novalidate>
        <div>
          <label for="dataInicial">Data inicial (abertura)</label>
          <input id="dataInicial" appData formControlName="dataInicial" [attr.aria-invalid]="!!erros()['dataInicial']" />
          @if (erros()['dataInicial']; as m) { <p class="erro-campo" data-teste="erro-dataInicial">{{ m }}</p> }
        </div>
        <div>
          <label for="dataFinal">Data final (abertura)</label>
          <input id="dataFinal" appData formControlName="dataFinal" [attr.aria-invalid]="!!erros()['dataFinal']" />
          @if (erros()['dataFinal']; as m) { <p class="erro-campo">{{ m }}</p> }
        </div>
        <div>
          <label for="status">Status</label>
          <select id="status" formControlName="status">
            <option value="">Todos</option>
            @for (s of statusOs; track s) { <option [value]="s">{{ rotuloStatus[s] }}</option> }
          </select>
        </div>
        <div class="acoes-filtro">
          <button type="submit" class="primario" [disabled]="carregando()">Gerar relatório</button>
          <button type="button" (click)="limpar()">Limpar</button>
        </div>
      </form>

      @if (erro()) { <p class="erro nao-imprimir" role="alert" data-teste="erro">{{ erro() }}</p> }

      @if (relatorio(); as r) {
        @if (filtrosAlterados()) {
          <p class="aviso nao-imprimir" role="status" data-teste="filtros-alterados">
            Os filtros foram alterados e ainda não foram aplicados. Imprimir e Exportar PDF usam o relatório exibido;
            clique em Gerar relatório para atualizar.
          </p>
        }
        <div class="acoes nao-imprimir">
          <button type="button" (click)="imprimir()" data-teste="imprimir">Imprimir</button>
          <button type="button" (click)="exportarPdf()" [disabled]="gerandoPdf()" data-teste="pdf">
            {{ gerandoPdf() ? 'Gerando PDF…' : 'Exportar PDF' }}
          </button>
        </div>

        <p data-teste="filtros-aplicados">
          Período de abertura: <strong>{{ formatarData(r.filtros.dataInicial) }} a {{ formatarData(r.filtros.dataFinal) }}</strong>
          (dias incluídos) · Status: <strong>{{ r.filtros.status ? rotuloStatus[r.filtros.status] : 'Todos' }}</strong>
        </p>

        <h3>Totais por status</h3>
        <ul class="totais" data-teste="totais">
          @for (s of statusOs; track s) {
            <li><span>{{ rotuloStatus[s] }}</span><strong>{{ r.totais[s] }}</strong></li>
          }
          <li class="total"><span>Total</span><strong data-teste="total">{{ r.total }}</strong></li>
        </ul>

        <h3>Ordens de serviço</h3>
        @if (r.itens.length === 0) {
          <p data-teste="vazio">{{ r.mensagem }}</p>
        } @else {
          <div class="tabela-rolagem">
            <table data-teste="lista">
              <thead>
                <tr><th>Número</th><th>Abertura</th><th>Cliente</th><th>Serviço</th><th>Status</th><th>Prioridade</th><th>Técnico</th><th>Conclusão</th></tr>
              </thead>
              <tbody>
                @for (o of r.itens; track o.numero) {
                  <tr>
                    <td data-rotulo="Número">{{ o.numero }}</td>
                    <td data-rotulo="Abertura">{{ formatarDataHora(o.dataAbertura) }}</td>
                    <td data-rotulo="Cliente">{{ o.cliente }}</td>
                    <td data-rotulo="Serviço">{{ o.servicoSolicitado }}</td>
                    <td data-rotulo="Status">{{ rotuloStatus[o.status] }}</td>
                    <td data-rotulo="Prioridade">{{ o.prioridade ? rotuloPrioridade[o.prioridade] : '—' }}</td>
                    <td data-rotulo="Técnico">{{ o.tecnico ?? '—' }}</td>
                    <td data-rotulo="Conclusão">{{ o.dataConclusao ? formatarData(o.dataConclusao) + (o.horaConclusao ? ' ' + o.horaConclusao : '') : '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>
  `,
})
export class RelatorioOs {
  private readonly http = inject(HttpClient);

  protected readonly statusOs = STATUS_OS;
  protected readonly rotuloStatus = ROTULO_STATUS_OS;
  protected readonly rotuloPrioridade = ROTULO_PRIORIDADE;
  protected readonly formatarData = formatarData;
  protected readonly formatarDataHora = formatarDataHora;
  protected readonly filtros = inject(FormBuilder).nonNullable.group({ dataInicial: '', dataFinal: '', status: '' });
  protected readonly relatorio = signal<Relatorio | null>(null);
  private readonly valores = toSignal(this.filtros.valueChanges, { initialValue: this.filtros.getRawValue() });
  /** O formulário difere dos filtros do relatório exibido (especificação de layout 13.7). */
  protected readonly filtrosAlterados = computed(() => {
    const r = this.relatorio();
    if (!r) return false;
    const v = { ...this.filtros.getRawValue(), ...this.valores() };
    return v.dataInicial !== r.filtros.dataInicial || v.dataFinal !== r.filtros.dataFinal || (v.status || null) !== (r.filtros.status ?? null);
  });
  protected readonly carregando = signal(false);
  protected readonly gerandoPdf = signal(false);
  protected readonly erro = signal('');
  protected readonly erros = signal<Record<string, string>>({});

  private parametros(filtros: { dataInicial: string; dataFinal: string; status: string | null }): HttpParams {
    let params = new HttpParams().set('dataInicial', filtros.dataInicial).set('dataFinal', filtros.dataFinal);
    if (filtros.status) params = params.set('status', filtros.status);
    return params;
  }

  async gerar(): Promise<void> {
    if (this.carregando()) return;
    this.carregando.set(true);
    this.erro.set('');
    this.erros.set({});
    try {
      const resposta = await firstValueFrom(
        this.http.get<Relatorio>('/api/relatorios/ordens-servico', { params: this.parametros(this.filtros.getRawValue()) }),
      );
      this.relatorio.set(resposta);
    } catch (falha) {
      // Filtros mantidos para correção (FE-01).
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erro.set(erro.mensagem);
      this.relatorio.set(null);
    } finally {
      this.carregando.set(false);
    }
  }

  limpar(): void {
    this.filtros.reset();
    this.relatorio.set(null);
    this.erro.set('');
    this.erros.set({});
  }

  /** Impressão do resumo exibido (mesmos filtros e lista completa); a folha de estilo de impressão esconde os controles. */
  imprimir(): void {
    try {
      window.print();
    } catch {
      this.erro.set(MSGE_23);
    }
  }

  /** Baixa o PDF gerado pela API com os filtros do relatório exibido; só depois de gerado por inteiro. */
  async exportarPdf(): Promise<void> {
    const relatorio = this.relatorio();
    if (!relatorio || this.gerandoPdf()) return;
    this.gerandoPdf.set(true);
    this.erro.set('');
    try {
      const resposta = await firstValueFrom(
        this.http.get('/api/relatorios/ordens-servico/pdf', {
          params: this.parametros(relatorio.filtros),
          responseType: 'blob',
          observe: 'response',
        }),
      );
      const nome =
        /filename="([^"]+)"/.exec(resposta.headers.get('Content-Disposition') ?? '')?.[1] ?? 'relatorio-os.pdf';
      const url = URL.createObjectURL(resposta.body!);
      const link = document.createElement('a');
      link.href = url;
      link.download = nome;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (falha) {
      this.erro.set(await this.mensagemDeErroDoPdf(falha));
    } finally {
      this.gerandoPdf.set(false);
    }
  }

  /** Com responseType blob, o corpo do erro chega como Blob: lê o JSON para mostrar a mensagem da API. */
  private async mensagemDeErroDoPdf(falha: unknown): Promise<string> {
    if (falha instanceof HttpErrorResponse && falha.error instanceof Blob) {
      try {
        const corpo = JSON.parse(await falha.error.text()) as { mensagem?: string };
        if (corpo.mensagem) return corpo.mensagem;
      } catch {
        // corpo não é JSON: cai na mensagem padrão
      }
    }
    return MSGE_23;
  }
}
