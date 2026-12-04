import { Component, HostListener, OnInit, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errosPorCampo, lerErro } from '../../core/api';
import { CatalogoApiService, TipoServico } from './catalogo-api.service';

/** UC-06: cadastro e edição de tipo de serviço. Cancelar ou Escape não gravam nada. */
@Component({
  selector: 'app-formulario-tipo',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <h2>{{ id() ? 'Editar tipo de serviço' : 'Cadastrar tipo de serviço' }}</h2>
      @if (original(); as t) {
        <p>Código: <strong>{{ t.id }}</strong> · Planos vinculados: <strong>{{ t.quantidadePlanos }}</strong></p>
      }

      @if (carregando()) {
        <p>Carregando…</p>
      } @else {
        <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate>
          <label for="nome">Nome</label>
          <input id="nome" placeholder="Ex.: Internet fibra óptica" formControlName="nome" maxlength="80" [attr.aria-invalid]="!!erros()['nome']" />
          <small class="dica">Não pode repetir outro tipo, mesmo com diferença de maiúsculas ou acentos.</small>
          @if (erros()['nome']; as m) { <p class="erro-campo" data-teste="erro-nome">{{ m }}</p> }

          <label for="descricao">Descrição (opcional)</label>
          <input id="descricao" placeholder="Ex.: Acesso à internet por fibra óptica" formControlName="descricao" maxlength="500" [attr.aria-invalid]="!!erros()['descricao']" />
          @if (erros()['descricao']; as m) { <p class="erro-campo">{{ m }}</p> }

          @if (erroGeral()) { <p class="erro" role="alert">{{ erroGeral() }}</p> }

          <div class="acoes">
            <button type="submit" class="primario" [disabled]="enviando()">Salvar</button>
            <a routerLink="/catalogo/tipos" class="botao">Cancelar</a>
          </div>
        </form>
      }
    </section>
  `,
})
export class FormularioTipo implements OnInit {
  readonly id = input<string>();

  private readonly api = inject(CatalogoApiService);
  private readonly router = inject(Router);

  protected readonly formulario = inject(FormBuilder).nonNullable.group({ nome: '', descricao: '' });
  protected readonly original = signal<TipoServico | null>(null);
  protected readonly carregando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) return;
    this.carregando.set(true);
    try {
      const tipo = await this.api.obterTipo(id);
      this.original.set(tipo);
      this.formulario.patchValue({ nome: tipo.nome, descricao: tipo.descricao ?? '' });
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  cancelar(): void {
    void this.router.navigate(['/catalogo/tipos']);
  }

  async salvar(): Promise<void> {
    if (this.enviando()) return;
    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = await this.api.salvarTipo(this.id(), this.formulario.getRawValue());
      await this.router.navigate(['/catalogo/tipos'], { state: { sucesso: resposta.mensagem } });
    } catch (falha) {
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erroGeral.set(erro.mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
