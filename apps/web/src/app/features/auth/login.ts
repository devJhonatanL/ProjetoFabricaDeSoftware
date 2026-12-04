import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { lerErro } from '../../core/api';
import { SessaoService } from '../../core/sessao.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  template: `
    <section class="cartao estreito">
      <h2>Entrar</h2>

      @if (sessaoExpirada) {
        <p class="aviso" role="status" data-teste="msgi-02">Sua sessão expirou. Entre novamente.</p>
      }

      <form [formGroup]="formulario" (ngSubmit)="entrar()" novalidate>
        <label for="email">E-mail</label>
        <input id="email" placeholder="Ex.: seu.nome@empresa.com.br" type="email" formControlName="email" autocomplete="username" />

        <label for="senha">Senha</label>
        <input id="senha" type="password" formControlName="senha" placeholder="Sua senha" autocomplete="current-password" />

        @if (erro()) {
          <p class="erro" role="alert" data-teste="erro-login">{{ erro() }}</p>
        }

        <button type="submit" class="primario" [disabled]="enviando()">
          {{ enviando() ? 'Entrando…' : 'Entrar' }}
        </button>
      </form>
    </section>
  `,
})
export class Login {
  private readonly sessao = inject(SessaoService);
  private readonly router = inject(Router);
  protected readonly sessaoExpirada =
    inject(ActivatedRoute).snapshot.queryParamMap.get('motivo') === 'sessao-expirada';

  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    email: ['', Validators.required],
    senha: ['', Validators.required],
  });
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);

  async entrar(): Promise<void> {
    if (this.enviando()) return; // impede duplo envio
    const { email, senha } = this.formulario.getRawValue();
    if (!email.trim() || !senha) {
      this.erro.set('Preencha o e-mail e a senha.');
      return;
    }
    this.enviando.set(true);
    this.erro.set('');
    try {
      const usuario = await this.sessao.entrar(email, senha);
      await this.router.navigate([usuario.senhaTemporaria ? '/trocar-senha' : '/']);
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
      this.formulario.controls.senha.reset();
    } finally {
      this.enviando.set(false);
    }
  }
}
