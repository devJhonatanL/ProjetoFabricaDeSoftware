import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { errosPorCampo, lerErro } from '../../core/api';
import { SessaoService } from '../../core/sessao.service';

@Component({
  selector: 'app-trocar-senha',
  imports: [ReactiveFormsModule],
  template: `
    <section class="cartao estreito">
      <h2>Trocar senha</h2>

      @if (temporaria()) {
        <p class="aviso" role="status" data-teste="msgi-03">Altere a senha temporária para continuar.</p>
      }

      <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate>
        <label for="novaSenha">Nova senha</label>
        <input id="novaSenha" type="password" formControlName="novaSenha" placeholder="Mínimo de 8 caracteres" autocomplete="new-password"
               [attr.aria-invalid]="!!erros()['novaSenha']" aria-describedby="erro-novaSenha" />
        <small class="dica">Pelo menos oito caracteres, diferente da senha temporária.</small>
        @if (erros()['novaSenha']; as mensagem) {
          <p class="erro-campo" id="erro-novaSenha" data-teste="erro-novaSenha">{{ mensagem }}</p>
        }

        <label for="confirmacao">Confirmação da nova senha</label>
        <input id="confirmacao" type="password" formControlName="confirmacao" placeholder="Repita a nova senha" autocomplete="new-password"
               [attr.aria-invalid]="!!erros()['confirmacao']" aria-describedby="erro-confirmacao" />
        @if (erros()['confirmacao']; as mensagem) {
          <p class="erro-campo" id="erro-confirmacao" data-teste="erro-confirmacao">{{ mensagem }}</p>
        }

        @if (erroGeral()) {
          <p class="erro" role="alert">{{ erroGeral() }}</p>
        }

        <div class="acoes">
          <button type="submit" class="primario" [disabled]="enviando()">Salvar</button>
          <button type="button" (click)="sair()">Sair</button>
        </div>
      </form>
    </section>
  `,
})
export class TrocarSenha {
  private readonly sessao = inject(SessaoService);
  private readonly router = inject(Router);

  protected readonly temporaria = computed(() => this.sessao.usuario()?.senhaTemporaria ?? false);
  protected readonly formulario = inject(FormBuilder).nonNullable.group({ novaSenha: '', confirmacao: '' });
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');
  protected readonly enviando = signal(false);

  async salvar(): Promise<void> {
    if (this.enviando()) return;
    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const { novaSenha, confirmacao } = this.formulario.getRawValue();
      const resposta = await this.sessao.trocarSenha(novaSenha, confirmacao);
      await this.router.navigate(['/'], { state: { sucesso: resposta.mensagem } });
    } catch (falha) {
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erroGeral.set(erro.mensagem);
    } finally {
      this.enviando.set(false);
    }
  }

  /** Sair sem trocar mantém a senha temporária para o próximo acesso. */
  async sair(): Promise<void> {
    await this.sessao.sair();
    await this.router.navigate(['/login']);
  }
}
