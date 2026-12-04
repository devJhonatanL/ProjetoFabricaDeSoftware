import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { lerErro } from '../../core/api';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { AbasCatalogo } from './abas-catalogo';
import { CatalogoApiService, Plano, TipoServico } from './catalogo-api.service';

/** UC-07: consulta de planos para todos os perfis; manutenção (UC-05) só para o Administrador. */
@Component({
  selector: 'app-lista-planos',
  imports: [ReactiveFormsModule, RouterLink, AbasCatalogo],
  template: `
    <section class="cartao">
      <div class="titulo-acoes">
        <h2>Catálogo</h2>
        @if (ehAdministrador()) {
          <a routerLink="/catalogo/planos/novo" class="botao primario" data-teste="novo">Cadastrar plano</a>
        }
      </div>
      <app-abas-catalogo />

      @if (sucesso()) { <p class="sucesso" role="status">{{ sucesso() }}</p> }
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

      <form [formGroup]="filtros" (ngSubmit)="pesquisar()" class="filtros" role="search">
        <div>
          <label for="busca">Nome ou descrição</label>
          <input id="busca" placeholder="Ex.: Fibra" type="search" formControlName="busca" />
        </div>
        <div>
          <label for="filtro-tipo">Tipo de serviço</label>
          <select id="filtro-tipo" formControlName="tipoServicoId">
            <option value="">Todos</option>
            @for (tipo of tipos(); track tipo.id) { <option [value]="tipo.id">{{ tipo.nome }}</option> }
          </select>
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
            <thead><tr><th>Plano</th><th>Descrição</th><th>Tipo de serviço</th>@if (ehAdministrador()) { <th>Ações</th> }</tr></thead>
            <tbody>
              @for (p of itens(); track p.id) {
                <tr>
                  <td data-rotulo="Plano">{{ p.nome }}</td>
                  <td data-rotulo="Descrição">{{ p.descricao }}</td>
                  <td data-rotulo="Tipo">{{ p.tipoServico.nome }}</td>
                  @if (ehAdministrador()) {
                    <td class="acoes-linha"><a [routerLink]="['/catalogo/planos', p.id]">Editar</a></td>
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
export class ListaPlanos implements OnInit {
  private readonly api = inject(CatalogoApiService);
  private readonly sessao = inject(SessaoService);

  protected readonly ehAdministrador = computed(() => this.sessao.temPerfil('ADMINISTRADOR'));
  protected readonly filtros = inject(FormBuilder).nonNullable.group({ busca: '', tipoServicoId: '' });
  protected readonly itens = signal<Plano[]>([]);
  protected readonly tipos = signal<TipoServico[]>([]);
  protected readonly mensagemVazia = signal('Nenhum registro encontrado para os filtros informados.');
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly sucesso = signal(consumirMensagemSucesso());

  async ngOnInit(): Promise<void> {
    await Promise.all([this.pesquisar(), this.carregarTipos()]);
  }

  private async carregarTipos(): Promise<void> {
    try {
      this.tipos.set((await this.api.listarTipos()).itens);
    } catch {
      // O filtro por tipo fica vazio; a lista de planos continua utilizável.
    }
  }

  async pesquisar(): Promise<void> {
    this.carregando.set(true);
    this.erro.set('');
    try {
      const resposta = await this.api.listarPlanos(this.filtros.getRawValue());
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
