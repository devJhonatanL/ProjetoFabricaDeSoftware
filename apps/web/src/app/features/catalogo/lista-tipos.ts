import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { lerErro } from '../../core/api';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { AbasCatalogo } from './abas-catalogo';
import { CatalogoApiService, TipoServico } from './catalogo-api.service';

/** UC-07, FA-01: tipos com código, nome, descrição e quantidade de planos vinculados. */
@Component({
  selector: 'app-lista-tipos',
  imports: [ReactiveFormsModule, RouterLink, AbasCatalogo],
  template: `
    <section class="cartao">
      <div class="titulo-acoes">
        <h2>Catálogo</h2>
        @if (ehAdministrador()) {
          <a routerLink="/catalogo/tipos/novo" class="botao primario" data-teste="novo">Cadastrar tipo de serviço</a>
        }
      </div>
      <app-abas-catalogo />

      @if (sucesso()) { <p class="sucesso" role="status">{{ sucesso() }}</p> }
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

      <form [formGroup]="filtros" (ngSubmit)="pesquisar()" class="filtros" role="search">
        <div>
          <label for="busca">Nome ou descrição</label>
          <input id="busca" placeholder="Ex.: Internet" type="search" formControlName="busca" />
        </div>
        <div class="acoes-filtro">
          <button type="submit">Pesquisar</button>
          <button type="button" (click)="limpar()">Limpar</button>
        </div>
      </form>

      @if (carregando()) {
        <p>Carregando…</p>
      } @else if (itens().length === 0) {
        <p data-teste="vazio">{{ mensagemVazia() }}</p>
      } @else {
        <div class="tabela-rolagem">
          <table>
            <thead><tr><th>Código</th><th>Tipo de serviço</th><th>Descrição</th><th>Planos vinculados</th>@if (ehAdministrador()) { <th>Ações</th> }</tr></thead>
            <tbody>
              @for (t of itens(); track t.id) {
                <tr>
                  <td data-rotulo="Código">{{ t.id }}</td>
                  <td data-rotulo="Tipo">{{ t.nome }}</td>
                  <td data-rotulo="Descrição">{{ t.descricao ?? '—' }}</td>
                  <td data-rotulo="Planos">{{ t.quantidadePlanos }}</td>
                  @if (ehAdministrador()) {
                    <td class="acoes-linha"><a [routerLink]="['/catalogo/tipos', t.id]">Editar</a></td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class ListaTipos implements OnInit {
  private readonly api = inject(CatalogoApiService);
  private readonly sessao = inject(SessaoService);

  protected readonly ehAdministrador = computed(() => this.sessao.temPerfil('ADMINISTRADOR'));
  protected readonly filtros = inject(FormBuilder).nonNullable.group({ busca: '' });
  protected readonly itens = signal<TipoServico[]>([]);
  protected readonly mensagemVazia = signal('Nenhum registro encontrado para os filtros informados.');
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly sucesso = signal(consumirMensagemSucesso());

  ngOnInit(): void {
    void this.pesquisar();
  }

  async pesquisar(): Promise<void> {
    this.carregando.set(true);
    this.erro.set('');
    try {
      const resposta = await this.api.listarTipos(this.filtros.getRawValue().busca);
      this.itens.set(resposta.itens);
      if (resposta.mensagem) this.mensagemVazia.set(resposta.mensagem);
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  limpar(): void {
    this.filtros.reset();
    void this.pesquisar();
  }
}
