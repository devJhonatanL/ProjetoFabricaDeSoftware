import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { lerErro } from '../../core/api';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { Contratacao, ContratacoesApiService } from './contratacoes-api.service';
import { TabelaContratacoes } from './tabela-contratacoes';

/** UC-09: consulta de contratações; manutenção (UC-08) para Administrador e Atendente. */
@Component({
  selector: 'app-lista-contratacoes',
  imports: [ReactiveFormsModule, RouterLink, TabelaContratacoes],
  template: `
    <section class="cartao">
      <div class="titulo-acoes">
        <h2>Serviços contratados</h2>
        @if (podeManter()) {
          <a routerLink="/contratacoes/nova" class="botao primario" data-teste="novo">Cadastrar contratação</a>
        }
      </div>

      @if (sucesso()) { <p class="sucesso" role="status">{{ sucesso() }}</p> }
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

      <form [formGroup]="filtros" (ngSubmit)="pesquisar()" class="filtros" role="search">
        <div>
          <label for="busca">Cliente, plano ou endereço</label>
          <input id="busca" placeholder="Ex.: nome do cliente ou plano" type="search" formControlName="busca" />
        </div>
        <div>
          <label for="filtro-status">Status</label>
          <select id="filtro-status" formControlName="status">
            <option value="">Todos</option>
            <option value="ATIVO">Ativo</option>
            <option value="INATIVO">Inativo</option>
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
        <app-tabela-contratacoes [itens]="itens()" (alterarStatus)="alterarStatus($event.contratacao, $event.status)" />
      }
    </section>
  `,
})
export class ListaContratacoes implements OnInit {
  private readonly api = inject(ContratacoesApiService);
  private readonly sessao = inject(SessaoService);

  protected readonly podeManter = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO'));
  protected readonly filtros = inject(FormBuilder).nonNullable.group({ busca: '', status: '' });
  protected readonly itens = signal<Contratacao[]>([]);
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
      const resposta = await this.api.listar(this.filtros.getRawValue());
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

  async alterarStatus(contratacao: Contratacao, status: 'ATIVO' | 'INATIVO'): Promise<void> {
    this.sucesso.set('');
    this.erro.set('');
    try {
      this.sucesso.set((await this.api.alterarStatus(contratacao.id, status)).mensagem);
      await this.pesquisar();
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    }
  }
}
