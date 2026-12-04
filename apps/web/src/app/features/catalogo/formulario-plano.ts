import { Component, HostListener, OnInit, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errosPorCampo, lerErro } from '../../core/api';
import { CatalogoApiService, TipoServico } from './catalogo-api.service';

/**
 * UC-05: cadastro e edição de plano vinculado a um tipo já cadastrado.
 * Sem tipo disponível (VA-01), não exibe o formulário e orienta a cadastrar o tipo antes.
 */
@Component({
  selector: 'app-formulario-plano',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <h2>{{ id() ? 'Editar plano' : 'Cadastrar plano' }}</h2>

      @if (carregando()) {
        <p>Carregando…</p>
      } @else if (tipos().length === 0 && !erroGeral()) {
        <p class="aviso" data-teste="sem-tipos">
          Não há tipo de serviço cadastrado. Cadastre o tipo antes de cadastrar o plano.
        </p>
        <div class="acoes">
          <a routerLink="/catalogo/tipos/novo" class="botao primario">Cadastrar tipo de serviço</a>
          <a routerLink="/catalogo/planos" class="botao">Voltar</a>
        </div>
      } @else {
        <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate>
          <label for="nome">Nome</label>
          <input id="nome" placeholder="Ex.: Fibra 500 Mega" formControlName="nome" maxlength="80" [attr.aria-invalid]="!!erros()['nome']" />
          @if (erros()['nome']; as m) { <p class="erro-campo" data-teste="erro-nome">{{ m }}</p> }

          <label for="descricao">Descrição</label>
          <input id="descricao" placeholder="Ex.: Residencial, 500 Mbps de download, roteador Wi-Fi incluso" formControlName="descricao" maxlength="500" [attr.aria-invalid]="!!erros()['descricao']" />
          @if (erros()['descricao']; as m) { <p class="erro-campo">{{ m }}</p> }

          <label for="tipoServicoId">Tipo de serviço</label>
          <select id="tipoServicoId" formControlName="tipoServicoId" [attr.aria-invalid]="!!erros()['tipoServicoId']">
            <option value="" disabled>Selecione</option>
            @for (tipo of tipos(); track tipo.id) { <option [value]="tipo.id">{{ tipo.nome }}</option> }
          </select>
          @if (erros()['tipoServicoId']; as m) { <p class="erro-campo" data-teste="erro-tipo">{{ m }}</p> }

          @if (erroGeral()) { <p class="erro" role="alert">{{ erroGeral() }}</p> }

          <div class="acoes">
            <button type="submit" class="primario" [disabled]="enviando()">Salvar</button>
            <a routerLink="/catalogo/planos" class="botao">Cancelar</a>
          </div>
        </form>
      }
    </section>
  `,
})
export class FormularioPlano implements OnInit {
  readonly id = input<string>();

  private readonly api = inject(CatalogoApiService);
  private readonly router = inject(Router);

  protected readonly formulario = inject(FormBuilder).nonNullable.group({ nome: '', descricao: '', tipoServicoId: '' });
  protected readonly tipos = signal<TipoServico[]>([]);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  async ngOnInit(): Promise<void> {
    try {
      const id = this.id();
      const [tipos, plano] = await Promise.all([this.api.listarTipos(), id ? this.api.obterPlano(id) : null]);
      this.tipos.set(tipos.itens);
      if (plano) {
        this.formulario.patchValue({ nome: plano.nome, descricao: plano.descricao, tipoServicoId: plano.tipoServico.id });
      }
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  cancelar(): void {
    void this.router.navigate(['/catalogo/planos']);
  }

  async salvar(): Promise<void> {
    if (this.enviando()) return;
    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = await this.api.salvarPlano(this.id(), this.formulario.getRawValue());
      await this.router.navigate(['/catalogo/planos'], { state: { sucesso: resposta.mensagem } });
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
