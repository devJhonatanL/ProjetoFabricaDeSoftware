import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ROTULO_STATUS, lerErro } from '../../core/api';
import { CONFIRMACOES, ConfirmacaoService } from '../../core/confirmacao.service';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { Cliente, ClientesApiService, formatarDocumento } from './clientes-api.service';

/** UC-04 (consultar) para quatro perfis; comandos de manutenção só para Administrador e Atendente. */
@Component({
  selector: 'app-lista-clientes',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <div class="titulo-acoes">
        <h2>Clientes</h2>
        @if (podeManter()) {
          <a routerLink="/clientes/novo" class="botao primario" data-teste="novo">Cadastrar cliente</a>
        }
      </div>

      @if (sucesso()) {
        <p class="sucesso" role="status">{{ sucesso() }}</p>
      }
      @if (erro()) {
        <p class="erro" role="alert">{{ erro() }}</p>
      }

      <form [formGroup]="filtros" (ngSubmit)="pesquisar()" class="filtros" role="search">
        <div>
          <label for="busca">Nome, razão social ou e-mail</label>
          <input id="busca" placeholder="Ex.: José, 123.456.789-09 ou e-mail" type="search" formControlName="busca" />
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
        <div class="tabela-rolagem">
          <table>
            <thead>
              <tr><th>Nome / razão social</th><th>Tipo</th><th>CPF / CNPJ</th><th>E-mail</th><th>Cidade/UF</th><th>Status</th><th>Ações</th></tr>
            </thead>
            <tbody>
              @for (c of itens(); track c.id) {
                <tr>
                  <td data-rotulo="Nome">{{ c.nomeOuRazaoSocial }}</td>
                  <td data-rotulo="Tipo">{{ c.tipoPessoa }}</td>
                  <td data-rotulo="Documento">{{ formatarDocumento(c.cpfOuCnpj) }}</td>
                  <td data-rotulo="E-mail">{{ c.email }}</td>
                  <td data-rotulo="Cidade">{{ c.cidade }}/{{ c.uf }}</td>
                  <td data-rotulo="Status">{{ rotuloStatus[c.status] }}</td>
                  <td class="acoes-linha">
                    <a [routerLink]="['/clientes', c.id]">{{ podeManter() ? 'Editar' : 'Ver' }}</a>
                    @if (podeManter()) {
                      @if (c.status === 'ATIVO') {
                        <button type="button" (click)="alterarStatus(c, 'INATIVO')">Inativar</button>
                      } @else {
                        <button type="button" (click)="alterarStatus(c, 'ATIVO')">Reativar</button>
                      }
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class ListaClientes implements OnInit {
  private readonly api = inject(ClientesApiService);
  private readonly confirmacao = inject(ConfirmacaoService);
  private readonly sessao = inject(SessaoService);

  protected readonly formatarDocumento = formatarDocumento;
  protected readonly rotuloStatus = ROTULO_STATUS;
  protected readonly podeManter = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO'));
  protected readonly filtros = inject(FormBuilder).nonNullable.group({ busca: '', status: '' });
  protected readonly itens = signal<Cliente[]>([]);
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

  async alterarStatus(cliente: Cliente, status: 'ATIVO' | 'INATIVO'): Promise<void> {
    if (!this.confirmacao.confirmar(status === 'INATIVO' ? CONFIRMACOES.inativar : CONFIRMACOES.reativar)) return;
    this.sucesso.set('');
    this.erro.set('');
    try {
      const resposta = await this.api.alterarStatus(cliente.id, status);
      this.sucesso.set(resposta.mensagem);
      await this.pesquisar();
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    }
  }
}
