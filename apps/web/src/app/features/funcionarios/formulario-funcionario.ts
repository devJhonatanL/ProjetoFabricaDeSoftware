import { Component, HostListener, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { PERFIS, Perfil, ROTULO_PERFIL, errosPorCampo, lerErro } from '../../core/api';
import { CONFIRMACOES, ConfirmacaoService } from '../../core/confirmacao.service';
import { SessaoService } from '../../core/sessao.service';
import { Funcionario, FuncionariosApiService } from './funcionarios-api.service';

/** Cadastro e edição de funcionário (UC-02). Cancelar, Fechar ou Escape não gravam nada. */
@Component({
  selector: 'app-formulario-funcionario',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <h2>{{ edicao() ? 'Editar funcionário' : 'Cadastrar funcionário' }}</h2>
      @if (original(); as f) {
        <p>Código interno: <strong>{{ f.codigoInterno }}</strong></p>
      }

      @if (carregando()) {
        <p>Carregando…</p>
      } @else {
        <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate class="grade-formulario">
          <div class="campo">
            <label for="nome">Nome</label>
            <input id="nome" formControlName="nome" maxlength="120" placeholder="Ex.: Maria da Silva" [attr.aria-invalid]="!!erros()['nome']" />
            @if (erros()['nome']; as m) { <p class="erro-campo" data-teste="erro-nome">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="cargo">Cargo</label>
            <input id="cargo" formControlName="cargo" maxlength="80" placeholder="Ex.: Técnico de campo" [attr.aria-invalid]="!!erros()['cargo']" />
            @if (erros()['cargo']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="telefone">Telefone com DDD</label>
            <input id="telefone" type="tel" formControlName="telefone" placeholder="(62) 99999-9999"
                   [attr.aria-invalid]="!!erros()['telefone']" />
            @if (erros()['telefone']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="email">E-mail (login)</label>
            <input id="email" type="email" formControlName="email" maxlength="254" placeholder="Ex.: maria.silva@empresa.com.br" [attr.aria-invalid]="!!erros()['email']" />
            @if (erros()['email']; as m) { <p class="erro-campo" data-teste="erro-email">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="perfil">Perfil de acesso</label>
            <select id="perfil" formControlName="perfil" [attr.aria-invalid]="!!erros()['perfil']">
              <option value="" disabled>Selecione</option>
              @for (perfil of perfisDisponiveis(); track perfil) {
                <option [value]="perfil">{{ rotuloPerfil[perfil] }}</option>
              }
            </select>
            @if (ehProprioUsuario()) {
              <small class="dica" data-teste="perfil-bloqueado">Você não pode alterar o seu próprio perfil de acesso.</small>
            }
            @if (erros()['perfil']; as m) { <p class="erro-campo">{{ m }}</p> }
            <button type="button" class="link-secundario" (click)="alternarPerfis()" [attr.aria-expanded]="mostrarPerfis()"
                    aria-controls="explicacao-perfis" data-teste="ver-perfis">
              {{ mostrarPerfis() ? 'Ocultar os perfis de acesso' : 'O que cada perfil pode fazer?' }}
            </button>
          </div>

          @if (mostrarPerfis()) {
            <div id="explicacao-perfis" class="campo-largo explicacao-perfis" data-teste="perfis">
              @if (descricoesPerfis(); as perfis) {
                <dl class="matriz">
                  @for (p of perfis; track p.perfil) {
                    <dt>{{ rotuloPerfil[p.perfil] }}</dt>
                    <dd>{{ p.descricao }}</dd>
                  }
                </dl>
              } @else if (erroPerfis()) {
                <p class="erro">{{ erroPerfis() }}</p>
              } @else {
                <p>Carregando…</p>
              }
            </div>
          }

          @if (!edicao()) {
            <div class="campo">
              <label for="status">Status</label>
              <select id="status" formControlName="status">
                <option value="ATIVO">Ativo</option>
                <option value="INATIVO">Inativo</option>
              </select>
            </div>
          }

          @if (exibeSenha()) {
            <div class="campo">
              <label for="senhaTemporaria">
                {{ senhaObrigatoria() ? 'Senha temporária' : 'Nova senha temporária (opcional)' }}
              </label>
              <input id="senhaTemporaria" type="password" formControlName="senhaTemporaria" autocomplete="new-password" placeholder="Mínimo de 8 caracteres"
                     [attr.aria-invalid]="!!erros()['senhaTemporaria']" />
              <small class="dica">Pelo menos oito caracteres. O funcionário deverá trocá-la no primeiro acesso.</small>
              @if (erros()['senhaTemporaria']; as m) { <p class="erro-campo" data-teste="erro-senha">{{ m }}</p> }
            </div>
          } @else if (perfilSelecionado() === 'OUTROS') {
            <p class="dica campo-largo">O perfil Outros não tem credencial nem acesso ao sistema.</p>
          }

          @if (erroGeral()) {
            <p class="erro campo-largo" role="alert" data-teste="erro-geral">{{ erroGeral() }}</p>
          }

          <div class="acoes campo-largo">
            <button type="submit" class="primario" [disabled]="enviando()">Salvar</button>
            <a routerLink="/funcionarios" class="botao" data-teste="cancelar">Cancelar</a>
          </div>
        </form>
      }
    </section>
  `,
})
export class FormularioFuncionario implements OnInit {
  /** Parâmetro de rota (withComponentInputBinding). Ausente no cadastro. */
  readonly id = input<string>();

  private readonly api = inject(FuncionariosApiService);
  private readonly router = inject(Router);
  private readonly confirmacao = inject(ConfirmacaoService);
  private readonly sessao = inject(SessaoService);

  protected readonly perfis = PERFIS;
  protected readonly rotuloPerfil = ROTULO_PERFIL;
  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    nome: '',
    cargo: '',
    telefone: '',
    email: '',
    perfil: '' as Perfil | '',
    status: 'ATIVO' as 'ATIVO' | 'INATIVO',
    senhaTemporaria: '',
  });
  protected readonly original = signal<Funcionario | null>(null);
  /** UC-22 como informação secundária: os perfis aparecem só quando pedidos (ajuste do responsável, 30/11/2026). */
  protected readonly mostrarPerfis = signal(false);
  protected readonly descricoesPerfis = signal<{ perfil: Perfil; descricao: string }[] | null>(null);
  protected readonly erroPerfis = signal('');
  protected readonly edicao = computed(() => !!this.id());
  /**
   * Decisão do responsável: o sistema tem um único Administrador. O perfil só
   * aparece na edição do próprio Administrador (onde fica bloqueado).
   */
  protected readonly perfisDisponiveis = computed(() =>
    this.original()?.perfil === 'ADMINISTRADOR' ? this.perfis : this.perfis.filter((p) => p !== 'ADMINISTRADOR'),
  );
  protected readonly ehProprioUsuario = computed(
    () => !!this.original() && this.original()?.id === this.sessao.usuario()?.id,
  );
  protected readonly carregando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');
  protected readonly perfilSelecionado = toSignal(this.formulario.controls.perfil.valueChanges, {
    initialValue: this.formulario.controls.perfil.value,
  });

  /** Senha é obrigatória no cadastro com acesso e ao sair de Outros na edição (UC-02). */
  protected readonly senhaObrigatoria = computed(() => {
    const perfil = this.perfilSelecionado();
    if (!perfil || perfil === 'OUTROS') return false;
    const original = this.original();
    // Ao sair de Outros a senha é obrigatória, mesmo com a credencial antiga mantida.
    return !original || original.perfil === 'OUTROS' || original.senhaTemporaria === null;
  });
  protected readonly exibeSenha = computed(() => {
    const perfil = this.perfilSelecionado();
    return !!perfil && perfil !== 'OUTROS';
  });

  protected async alternarPerfis(): Promise<void> {
    this.mostrarPerfis.update((valor) => !valor);
    if (!this.mostrarPerfis() || this.descricoesPerfis()) return;
    try {
      this.descricoesPerfis.set((await this.api.permissoes()).perfis);
    } catch (falha) {
      this.erroPerfis.set(lerErro(falha).mensagem);
    }
  }

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) return;
    this.carregando.set(true);
    try {
      const funcionario = await this.api.obter(id);
      this.original.set(funcionario);
      this.formulario.patchValue({
        nome: funcionario.nome,
        cargo: funcionario.cargo,
        telefone: funcionario.telefone,
        email: funcionario.email,
        perfil: funcionario.perfil,
      });
      // Ninguém altera o próprio perfil (a API também recusa, com MSGE-33).
      if (this.ehProprioUsuario()) this.formulario.controls.perfil.disable();
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  cancelar(): void {
    void this.router.navigate(['/funcionarios']);
  }

  async salvar(): Promise<void> {
    if (this.enviando()) return;
    const valores = this.formulario.getRawValue();
    const original = this.original();

    // MSGC-04 antes de gravar a mudança para Outros; recusar mantém o cadastro anterior.
    if (original && original.perfil !== 'OUTROS' && valores.perfil === 'OUTROS') {
      if (!this.confirmacao.confirmar(CONFIRMACOES.mudarParaOutros)) return;
    }

    const dados = {
      nome: valores.nome,
      cargo: valores.cargo,
      telefone: valores.telefone,
      email: valores.email,
      perfil: valores.perfil,
      ...(original ? {} : { status: valores.status }),
      ...(this.exibeSenha() && valores.senhaTemporaria ? { senhaTemporaria: valores.senhaTemporaria } : {}),
    };

    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = original ? await this.api.editar(original.id, dados) : await this.api.criar(dados);
      await this.router.navigate(['/funcionarios'], { state: { sucesso: resposta.mensagem } });
    } catch (falha) {
      // Os dados digitados permanecem no formulário para correção.
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erroGeral.set(erro.mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
