import { HttpClient } from '@angular/common/http';
import { CampoData, CampoHora } from '../../core/campos-data';
import { Component, HostListener, OnInit, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ROTULO_PRIORIDADE, errosPorCampo, lerErro } from '../../core/api';
import { OsDetalhe } from './os-api.service';

type Modo = 'agendar' | 'reagendar';

/**
 * UC-13: agendar OS Aberta (MSGS-08) ou reagendar a mesma visita de OS
 * Agendada, com motivo obrigatório (MSGS-07). Cancelar ou Escape fecham sem gravar.
 */
@Component({
  selector: 'app-form-agendamento',
  imports: [ReactiveFormsModule, CampoData, CampoHora],
  template: `
    <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate class="grade-formulario painel-acao"
          [attr.aria-label]="modo() === 'agendar' ? 'Agendar visita' : 'Reagendar visita'">
      <h3 class="campo-largo">{{ modo() === 'agendar' ? 'Agendar visita' : 'Reagendar visita' }}</h3>

      <div class="campo">
        <label for="tecnicoId">Técnico</label>
        <select id="tecnicoId" formControlName="tecnicoId" [attr.aria-invalid]="!!erros()['tecnicoId']">
          <option value="" disabled>Selecione</option>
          @for (t of tecnicos(); track t.id) { <option [value]="t.id">{{ t.nome }}</option> }
        </select>
        @if (erros()['tecnicoId']; as m) { <p class="erro-campo" data-teste="erro-tecnico">{{ m }}</p> }
      </div>

      <div class="campo">
        <label for="dataVisita">Data da visita</label>
        <input id="dataVisita" appData formControlName="dataVisita" [attr.aria-invalid]="!!erros()['dataVisita']" />
        @if (erros()['dataVisita']; as m) { <p class="erro-campo">{{ m }}</p> }
      </div>

      <div class="campo">
        <label for="horarioVisita">Horário</label>
        <input id="horarioVisita" appHora formControlName="horarioVisita" [attr.aria-invalid]="!!erros()['horarioVisita']" />
        @if (erros()['horarioVisita']; as m) { <p class="erro-campo">{{ m }}</p> }
      </div>

      <div class="campo">
        <label for="prioridade">Prioridade</label>
        <select id="prioridade" formControlName="prioridade" [attr.aria-invalid]="!!erros()['prioridade']">
          <option value="" disabled>Selecione</option>
          @for (p of prioridades; track p) { <option [value]="p">{{ rotuloPrioridade[p] }}</option> }
        </select>
        @if (erros()['prioridade']; as m) { <p class="erro-campo" data-teste="erro-prioridade">{{ m }}</p> }
      </div>

      <div class="campo campo-largo">
        <label for="observacoes">Observações para a visita (opcional)</label>
        <textarea id="observacoes" placeholder="Ex.: Ligar antes de ir; portão azul." formControlName="observacoes" maxlength="500" rows="2"></textarea>
      </div>

      @if (modo() === 'reagendar') {
        <div class="campo campo-largo">
          <label for="motivo">Motivo do reagendamento</label>
          <textarea id="motivo" placeholder="Ex.: Cliente pediu outro horário." formControlName="motivo" maxlength="300" rows="2"
                    [attr.aria-invalid]="!!erros()['motivo']"></textarea>
          @if (erros()['motivo']; as m) { <p class="erro-campo" data-teste="erro-motivo">{{ m }}</p> }
        </div>
      }

      @if (erroGeral()) { <p class="erro campo-largo" role="alert" data-teste="erro-agendamento">{{ erroGeral() }}</p> }

      <div class="acoes campo-largo">
        <button type="submit" class="primario" [disabled]="enviando()">
          {{ modo() === 'agendar' ? 'Agendar' : 'Salvar reagendamento' }}
        </button>
        <button type="button" (click)="cancelado.emit()">Cancelar</button>
      </div>
    </form>
  `,
})
export class FormAgendamento implements OnInit {
  readonly modo = input.required<Modo>();
  readonly os = input.required<OsDetalhe>();
  /** Mensagem de sucesso (MSGS-08 ou MSGS-07) depois de gravar. */
  readonly concluido = output<string>();
  readonly cancelado = output<void>();

  private readonly http = inject(HttpClient);
  protected readonly prioridades = ['BAIXA', 'MEDIA', 'ALTA'] as const;
  protected readonly rotuloPrioridade = ROTULO_PRIORIDADE;
  protected readonly tecnicos = signal<{ id: string; nome: string }[]>([]);
  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    tecnicoId: '',
    dataVisita: '',
    horarioVisita: '',
    prioridade: '',
    observacoes: '',
    motivo: '',
  });
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  async ngOnInit(): Promise<void> {
    const os = this.os();
    // No reagendamento, o formulário começa com os valores atuais da visita.
    if (this.modo() === 'reagendar' && os.agendamento) {
      this.formulario.patchValue({
        tecnicoId: os.agendamento.tecnico.id,
        dataVisita: os.agendamento.dataVisita,
        horarioVisita: os.agendamento.horarioVisita,
        prioridade: os.prioridade ?? '',
        observacoes: os.agendamento.observacoes ?? '',
      });
    }
    try {
      const resposta = await firstValueFrom(this.http.get<{ itens: { id: string; nome: string }[] }>('/api/tecnicos'));
      this.tecnicos.set(resposta.itens);
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  fecharComEscape(evento?: Event): void {
    evento?.preventDefault();
    this.cancelado.emit();
  }

  async salvar(): Promise<void> {
    if (this.enviando()) return;
    const { motivo, ...visita } = this.formulario.getRawValue();
    const corpo = this.modo() === 'reagendar' ? { ...visita, motivo } : visita;
    const url = `/api/ordens-servico/${this.os().numero}/agendamento`;

    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = await firstValueFrom(
        this.modo() === 'agendar'
          ? this.http.post<{ mensagem: string }>(url, corpo)
          : this.http.patch<{ mensagem: string }>(url, corpo),
      );
      this.concluido.emit(resposta.mensagem);
    } catch (falha) {
      // Dados mantidos para correção.
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erroGeral.set(erro.mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
