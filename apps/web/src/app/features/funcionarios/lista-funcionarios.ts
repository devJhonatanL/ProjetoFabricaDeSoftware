import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { PERFIS, ROTULO_PERFIL, ROTULO_STATUS, lerErro } from '../../core/api';
import { CONFIRMACOES, ConfirmacaoService } from '../../core/confirmacao.service';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { Funcionario, FuncionariosApiService } from './funcionarios-api.service';

@Component({
  selector: 'app-lista-funcionarios',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <div class="titulo-acoes">
        <h2>Funcionários</h2>
        <div class="acoes-linha">
          <a routerLink="/permissoes" class="botao" data-teste="perfis-acesso">Perfis de acesso</a>
          <a routerLink="/funcionarios/novo" class="botao primario">Cadastrar funcionário</a>
        </div>
      </div>

      @if (sucesso()) {
        <p class="sucesso" role="status">{{ sucesso() }}</p>
      }
      @if (erro()) {
        <p class="erro" role="alert">{{ erro() }}</p>
      }

      <form [formGroup]="filtros" (ngSubmit)="pesquisar()" class="filtros" role="search">
        <div>
          <label for="busca">Nome ou e-mail</label>
          <input id="busca" placeholder="Ex.: Maria ou maria@empresa.com.br" type="search" formControlName="busca" />
        </div>
        <div>
          <label for="filtro-perfil">Perfil</label>
          <select id="filtro-perfil" formControlName="perfil">
            <option value="">Todos</option>
            @for (perfil of perfis; track perfil) {
              <option [value]="perfil">{{ rotuloPerfil[perfil] }}</option>
            }
          </select>
        </div>
        <div>
          <label for="filtro-status">Status</label>
          <select id="filtro-status" formControlName="status">
            <option value="">Todos</option>
            <option value="ATIVO">Ativo</option>
            <option value="INATIVO">Inativo</option>
          </select>
        </div>
        <button type="submit">Pesquisar</button>
      </form>

      @if (carregando()) {
        <p>Carregando…</p>
      } @else if (itens().length === 0) {
        <p data-teste="vazio">{{ mensagemVazia() }}</p>
      } @else {
        <div class="tabela-rolagem">
          <table>
            <thead>
              <tr>
                <th>Código</th><th>Nome</th><th>Cargo</th><th>E-mail</th><th>Perfil</th><th>Status</th><th>Ações</th>
              </tr>
            </thead>
            <tbody>
              @for (f of itens(); track f.id) {
                <tr>
                  <td data-rotulo="Código">{{ f.codigoInterno }}</td>
                  <td data-rotulo="Nome">{{ f.nome }}</td>
                  <td data-rotulo="Cargo">{{ f.cargo }}</td>
                  <td data-rotulo="E-mail">{{ f.email }}</td>
                  <td data-rotulo="Perfil">{{ rotuloPerfil[f.perfil] }}</td>
                  <td data-rotulo="Status">{{ rotuloStatus[f.status] }}</td>
                  <td class="acoes-linha">
                    <a [routerLink]="['/funcionarios', f.id]">Editar</a>
                    @if (f.status === 'ATIVO') {
                      @if (f.id !== usuarioId()) {
                        <button type="button" (click)="alterarStatus(f, 'INATIVO')">Inativar</button>
                      }
                    } @else {
                      <button type="button" (click)="alterarStatus(f, 'ATIVO')">Reativar</button>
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
export class ListaFuncionarios implements OnInit {
  private readonly api = inject(FuncionariosApiService);
  private readonly confirmacao = inject(ConfirmacaoService);
  private readonly sessao = inject(SessaoService);

  protected readonly perfis = PERFIS;
  protected readonly rotuloPerfil = ROTULO_PERFIL;
  protected readonly rotuloStatus = ROTULO_STATUS;
  protected readonly filtros = inject(FormBuilder).nonNullable.group({ busca: '', perfil: '', status: '' });
  protected readonly itens = signal<Funcionario[]>([]);
  protected readonly mensagemVazia = signal('Nenhum registro encontrado para os filtros informados.');
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly sucesso = signal<string>(consumirMensagemSucesso());
  protected readonly usuarioId = () => this.sessao.usuario()?.id;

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

  async alterarStatus(funcionario: Funcionario, status: 'ATIVO' | 'INATIVO'): Promise<void> {
    const pergunta = status === 'INATIVO' ? CONFIRMACOES.inativar : CONFIRMACOES.reativar;
    if (!this.confirmacao.confirmar(pergunta)) return;
    this.sucesso.set('');
    this.erro.set('');
    try {
      const resposta = await this.api.alterarStatus(funcionario.id, status);
      this.sucesso.set(resposta.mensagem);
      await this.pesquisar();
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    }
  }
}
