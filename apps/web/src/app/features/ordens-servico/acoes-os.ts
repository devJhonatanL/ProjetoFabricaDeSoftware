import { HttpClient } from '@angular/common/http';
import { CampoData, CampoHora } from '../../core/campos-data';
import { Component, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { FormArray, FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { agoraNoFuso, errosPorCampo, lerErro } from '../../core/api';
import { ConfirmacaoService } from '../../core/confirmacao.service';
import { SessaoService } from '../../core/sessao.service';
import { OsDetalhe } from './os-api.service';

type Formulario = 'execucao' | 'concluir' | 'cancelar';

const MSGC_03 = 'Deseja cancelar esta ordem de serviço? Informe a justificativa.';
const OPERACOES: Record<string, string> = {
  execucao: 'salvar a execução',
  concluir: 'concluir o atendimento',
  cancelar: 'cancelar a OS',
  iniciar: 'iniciar o atendimento',
};

/**
 * Ações do ciclo de vida (UC-14 a UC-20), exibidas conforme perfil, técnico
 * atribuído e status (diagrama de estados da OS). A API repete todas as
 * verificações; esconder um botão é só conveniência.
 */
@Component({
  selector: 'app-acoes-os',
  imports: [ReactiveFormsModule, CampoData, CampoHora],
  template: `
    @if (erroGeral()) { <p class="erro" role="alert" data-teste="erro-acao">{{ erroGeral() }}</p> }

    @switch (formulario()) {
      @case ('execucao') {
        <form [formGroup]="execucao" (ngSubmit)="salvarExecucao()" novalidate class="painel-acao" aria-label="Registrar execução">
          <h3>Registrar execução</h3>
          <label for="atividades">Atividades realizadas</label>
          <textarea id="atividades" placeholder="Ex.: Troca dos conectores e teste de velocidade." formControlName="atividades" maxlength="2000" rows="3"
                    [attr.aria-invalid]="!!erros()['atividades']"></textarea>
          @if (erros()['atividades']; as m) { <p class="erro-campo">{{ m }}</p> }
          <label for="observacoesExecucao">Observações</label>
          <textarea id="observacoesExecucao" placeholder="Ex.: Cliente acompanhou o serviço." formControlName="observacoes" maxlength="500" rows="2"
                    [attr.aria-invalid]="!!erros()['observacoes']"></textarea>
          @if (erros()['observacoes']; as m) { <p class="erro-campo">{{ m }}</p> }

          <fieldset class="materiais">
            <legend>Materiais utilizados</legend>
            <p class="dica">Registro do atendimento; não movimenta estoque.</p>
            @for (item of materiais.controls; track $index; let i = $index) {
              <div class="linha-material" [formGroup]="item">
                <input formControlName="descricao" placeholder="Descrição" maxlength="120" [attr.aria-label]="'Descrição do material ' + (i + 1)" />
                <input formControlName="quantidade" placeholder="Qtd." inputmode="decimal" [attr.aria-label]="'Quantidade do material ' + (i + 1)" />
                <input formControlName="unidade" placeholder="Unid." maxlength="20" [attr.aria-label]="'Unidade do material ' + (i + 1)" />
                <button type="button" (click)="materiais.removeAt(i)" [attr.aria-label]="'Remover material ' + (i + 1)">Remover</button>
                @if (erros()['materiais.' + i]; as m) { <p class="erro-campo" [attr.data-teste]="'erro-material-' + i">{{ m }}</p> }
              </div>
            }
            <button type="button" (click)="adicionarMaterial()" data-teste="adicionar-material">Adicionar material</button>
          </fieldset>

          <label for="resultadoExecucao">Resultado (obrigatório para concluir)</label>
          <textarea id="resultadoExecucao" placeholder="Ex.: Conexão normalizada e testada com o cliente." formControlName="resultado" maxlength="1000" rows="2"
                    [attr.aria-invalid]="!!erros()['resultado']"></textarea>
          @if (erros()['resultado']; as m) { <p class="erro-campo" data-teste="erro-resultado-execucao">{{ m }}</p> }
          <div class="grade-formulario">
            <div>
              <label for="dataConclusaoExecucao">Data de conclusão</label>
              <input id="dataConclusaoExecucao" appData formControlName="dataConclusao" [attr.aria-invalid]="!!erros()['dataConclusao']" />
              @if (erros()['dataConclusao']; as m) { <p class="erro-campo" data-teste="erro-data-execucao">{{ m }}</p> }
            </div>
            <div>
              <label for="horaConclusaoExecucao">Hora de conclusão</label>
              <input id="horaConclusaoExecucao" appHora formControlName="horaConclusao" [attr.aria-invalid]="!!erros()['horaConclusao']" />
              @if (erros()['horaConclusao']; as m) { <p class="erro-campo">{{ m }}</p> }
            </div>
          </div>
          <small class="dica">Preenchidas com o momento atual; ajuste se o atendimento terminou em outro horário.</small>

          <div class="acoes">
            <button type="submit" class="primario" [disabled]="enviando()">Salvar execução</button>
            <button type="button" (click)="fechar()">Cancelar</button>
          </div>
        </form>
      }
      @case ('concluir') {
        <form [formGroup]="conclusao" (ngSubmit)="concluir()" novalidate class="painel-acao" aria-label="Concluir atendimento">
          <h3>Concluir atendimento</h3>
          <label for="resultado">Resultado</label>
          <textarea id="resultado" placeholder="Ex.: Serviço instalado e funcionando." formControlName="resultado" maxlength="1000" rows="3"
                    [attr.aria-invalid]="!!erros()['resultado']"></textarea>
          @if (erros()['resultado']; as m) { <p class="erro-campo" data-teste="erro-resultado">{{ m }}</p> }
          <div class="grade-formulario">
            <div>
              <label for="dataConclusao">Data de conclusão</label>
              <input id="dataConclusao" appData formControlName="dataConclusao" [attr.aria-invalid]="!!erros()['dataConclusao']" />
              @if (erros()['dataConclusao']; as m) { <p class="erro-campo" data-teste="erro-data">{{ m }}</p> }
            </div>
            <div>
              <label for="horaConclusao">Hora de conclusão</label>
              <input id="horaConclusao" appHora formControlName="horaConclusao" [attr.aria-invalid]="!!erros()['horaConclusao']" />
              @if (erros()['horaConclusao']; as m) { <p class="erro-campo" data-teste="erro-hora">{{ m }}</p> }
            </div>
          </div>
          <small class="dica">Preenchidas com o momento atual; não podem ser anteriores ao início nem futuras.</small>
          <div class="acoes">
            <button type="submit" class="primario" [disabled]="enviando()">Concluir</button>
            <button type="button" (click)="fechar()">Cancelar</button>
          </div>
        </form>
      }
      @case ('cancelar') {
        <form [formGroup]="cancelamento" (ngSubmit)="cancelar()" novalidate class="painel-acao" aria-label="Cancelar ordem de serviço">
          <h3>Cancelar ordem de serviço</h3>
          <label for="justificativa">Justificativa</label>
          <textarea id="justificativa" placeholder="Ex.: Cliente desistiu do atendimento." formControlName="justificativa" maxlength="500" rows="3"
                    [attr.aria-invalid]="!!erros()['justificativa']"></textarea>
          @if (erros()['justificativa']; as m) { <p class="erro-campo" data-teste="erro-justificativa">{{ m }}</p> }
          <div class="acoes">
            <button type="submit" class="perigo" [disabled]="enviando()">Confirmar cancelamento</button>
            <button type="button" (click)="fechar()">Voltar</button>
          </div>
        </form>
      }
      @default {
        <div class="acoes" data-teste="acoes">
          @if (pode().iniciar) {
            <button type="button" class="primario" (click)="executar('iniciar')" data-teste="iniciar">Iniciar atendimento</button>
          }
          @if (pode().executar) {
            <button type="button" class="primario" (click)="abrirExecucao()" data-teste="registrar-execucao">Registrar execução</button>
            <button type="button" (click)="abrirConclusao()" data-teste="concluir">Concluir</button>
          }
          @if (pode().cancelar) {
            <button type="button" class="perigo" (click)="abrir('cancelar')" data-teste="cancelar">Cancelar OS</button>
          }
        </div>
      }
    }
  `,
})
export class AcoesOs {
  readonly os = input.required<OsDetalhe>();
  /** Mensagem de sucesso depois de gravar; o detalhe recarrega a OS. */
  readonly concluido = output<string>();

  private readonly http = inject(HttpClient);
  private readonly sessao = inject(SessaoService);
  private readonly confirmacao = inject(ConfirmacaoService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly formulario = signal<Formulario | null>(null);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  protected readonly execucao = this.fb.group({
    atividades: '',
    observacoes: '',
    resultado: '',
    dataConclusao: '',
    horaConclusao: '',
    materiais: this.fb.array<FormGroup>([]),
  });
  protected readonly conclusao = this.fb.group({ resultado: '', dataConclusao: '', horaConclusao: '' });
  protected readonly cancelamento = this.fb.group({ justificativa: '' });

  protected get materiais(): FormArray<FormGroup> {
    return this.execucao.controls.materiais;
  }

  /** Quais comandos o usuário atual pode ver (regras da Tabela 77). */
  protected readonly pode = computed(() => {
    const os = this.os();
    const usuario = this.sessao.usuario();
    const admin = this.sessao.temPerfil('ADMINISTRADOR');
    const tecnicoAtribuido = this.sessao.temPerfil('TECNICO') && os.agendamento?.tecnico.id === usuario?.id;
    const executor = admin || tecnicoAtribuido;
    const supervisao = admin || this.sessao.temPerfil('SUPERVISOR_TECNICO');
    const inicial = os.status === 'ABERTA' || os.status === 'AGENDADA';
    const emCurso = os.status === 'EM_ATENDIMENTO';
    return {
      iniciar: executor && os.status === 'AGENDADA',
      executar: executor && os.status === 'EM_ATENDIMENTO',
      cancelar:
        (inicial && (supervisao || this.sessao.temPerfil('ATENDENTE'))) ||
        (emCurso && supervisao),
    };
  });

  /** Escape fecha só o formulário aberto (camada de cima) e avisa as camadas de baixo. */
  @HostListener('document:keydown.escape', ['$event'])
  protected aoEscape(evento: Event): void {
    if (!this.formulario()) return;
    evento.preventDefault();
    this.fechar();
  }

  /** Usado pelo detalhe/painel para não fechar junto com um formulário. */
  readonly formularioAberto = computed(() => this.formulario() !== null);

  fechar(): void {
    this.formulario.set(null);
    this.erros.set({});
    this.erroGeral.set('');
  }

  protected abrir(formulario: Formulario): void {
    this.erros.set({});
    this.erroGeral.set('');
    this.formulario.set(formulario);
  }

  protected abrirExecucao(): void {
    const e = this.os().execucao;
    this.materiais.clear();
    for (const m of e?.materiais ?? []) this.adicionarMaterial(m.descricao, m.quantidade, m.unidade ?? '');
    this.execucao.patchValue({
      atividades: e?.atividades ?? '',
      observacoes: e?.observacoes ?? '',
      resultado: e?.resultado ?? '',
      ...this.conclusaoOuAgora(),
    });
    this.abrir('execucao');
  }

  /** "Informa ou confere resultado e data" (UC-18): começa com o que já foi registrado. */
  protected abrirConclusao(): void {
    this.conclusao.setValue({ resultado: this.os().execucao?.resultado ?? '', ...this.conclusaoOuAgora() });
    this.abrir('concluir');
  }

  /** Data e hora já registradas ou, se ainda não houver, o momento atual (decisão do responsável, 30/11/2026). */
  private conclusaoOuAgora(): { dataConclusao: string; horaConclusao: string } {
    const e = this.os().execucao;
    if (e?.dataConclusao) return { dataConclusao: e.dataConclusao, horaConclusao: e.horaConclusao ?? '' };
    const { data, hora } = agoraNoFuso();
    return { dataConclusao: data, horaConclusao: hora };
  }

  protected adicionarMaterial(descricao = '', quantidade = '', unidade = ''): void {
    this.materiais.push(this.fb.group({ descricao, quantidade, unidade }));
  }

  protected salvarExecucao(): Promise<void> {
    return this.enviar('PUT', 'execucao', this.execucao.getRawValue());
  }

  protected concluir(): Promise<void> {
    return this.enviar('POST', 'concluir', this.conclusao.getRawValue());
  }

  /** UC-20: MSGC-03 antes de gravar; recusar mantém a OS sem alterações. */
  protected async cancelar(): Promise<void> {
    // Sem justificativa não faz sentido pedir a confirmação (a API também recusa com MSGE-01).
    if (!this.cancelamento.getRawValue().justificativa.trim()) {
      this.erros.set({ justificativa: 'Preencha o campo obrigatório: justificativa.' });
      return;
    }
    if (!this.confirmacao.confirmar(MSGC_03)) return;
    await this.enviar('POST', 'cancelar', this.cancelamento.getRawValue());
  }

  protected executar(acao: 'iniciar'): Promise<void> {
    return this.enviar('POST', acao, {});
  }

  private async enviar(metodo: 'POST' | 'PUT', acao: string, corpo: object): Promise<void> {
    if (this.enviando()) return; // impede duplo envio
    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    const url = `/api/ordens-servico/${this.os().numero}/${acao}`;
    try {
      const resposta = await firstValueFrom(
        metodo === 'PUT'
          ? this.http.put<{ mensagem: string }>(url, corpo)
          : this.http.post<{ mensagem: string }>(url, corpo),
      );
      this.formulario.set(null);
      this.concluido.emit(resposta.mensagem);
    } catch (falha) {
      // Os dados digitados permanecem para correção ou nova tentativa.
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      // Sempre há um aviso geral: mesmo quando o erro é de um campo, fica claro que nada foi gravado.
      const detalhes = [...new Set(Object.values(porCampo))];
      this.erroGeral.set(
        detalhes.length > 0 ? `Não foi possível ${OPERACOES[acao] ?? 'salvar'}: ${detalhes.join(' ')}` : erro.mensagem,
      );
    } finally {
      this.enviando.set(false);
    }
  }
}
