import { CampoData } from '../../core/campos-data';
import { Component, HostListener, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ROTULO_STATUS, errosPorCampo, lerErro } from '../../core/api';
import { consumirMensagemSucesso } from '../../core/mensagem-navegacao';
import { SessaoService } from '../../core/sessao.service';
import { Contratacao, ContratacoesApiService } from '../contratacoes/contratacoes-api.service';
import { TabelaContratacoes } from '../contratacoes/tabela-contratacoes';
import {
  Cliente,
  ClientesApiService,
  DadosCliente,
  TipoPessoa,
  UFS,
  formatarDocumento,
  formatarTelefone,
} from './clientes-api.service';

/**
 * UC-03: cadastro e edição de clientes PF/PJ, com campos conforme o tipo.
 * Supervisor técnico e Gestor abrem o mesmo formulário só para leitura (UC-04).
 * Cancelar, Voltar ou Escape não gravam nada.
 */
@Component({
  selector: 'app-formulario-cliente',
  imports: [ReactiveFormsModule, RouterLink, TabelaContratacoes, CampoData],
  template: `
    <section class="cartao">
      <h2>{{ titulo() }}</h2>
      @if (original(); as c) {
        <p>Status: <strong>{{ rotuloStatus[c.status] }}</strong></p>
      }

      @if (carregando()) {
        <p>Carregando…</p>
      } @else {
        <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate class="grade-formulario">
          <fieldset class="campo-largo tipo-pessoa">
            <legend>Tipo de pessoa</legend>
            <label><input type="radio" formControlName="tipoPessoa" value="PF" /> Pessoa física</label>
            <label><input type="radio" formControlName="tipoPessoa" value="PJ" /> Pessoa jurídica</label>
            @if (erros()['tipoPessoa']; as m) { <p class="erro-campo">{{ m }}</p> }
          </fieldset>

          <div class="campo campo-largo">
            <label for="nomeOuRazaoSocial">{{ ehPf() ? 'Nome completo' : 'Razão social' }}</label>
            <input id="nomeOuRazaoSocial" placeholder="Ex.: José da Silva ou Empresa Exemplo Ltda" formControlName="nomeOuRazaoSocial" maxlength="150"
                   [attr.aria-invalid]="!!erros()['nomeOuRazaoSocial']" />
            @if (erros()['nomeOuRazaoSocial']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="cpfOuCnpj">{{ ehPf() ? 'CPF' : 'CNPJ' }}</label>
            <input id="cpfOuCnpj" formControlName="cpfOuCnpj" class="documento"
                   [attr.inputmode]="ehPf() ? 'numeric' : 'text'"
                   [placeholder]="ehPf() ? '000.000.000-00' : '00.000.000/0000-00'"
                   [attr.aria-invalid]="!!erros()['cpfOuCnpj']" aria-describedby="dica-documento" />
            @if (!ehPf()) {
              <small class="dica" id="dica-documento">Aceita o CNPJ alfanumérico (ex.: 12.ABC.345/01DE-35).</small>
            }
            @if (erros()['cpfOuCnpj']; as m) { <p class="erro-campo" data-teste="erro-documento">{{ m }}</p> }
          </div>

          @if (ehPf()) {
            <div class="campo">
              <label for="nascimento">Data de nascimento</label>
              <input id="nascimento" appData formControlName="nascimento"
                     [attr.aria-invalid]="!!erros()['nascimento']" />
              @if (erros()['nascimento']; as m) { <p class="erro-campo" data-teste="erro-nascimento">{{ m }}</p> }
            </div>
          }

          <div class="campo">
            <label for="telefone">Telefone com DDD</label>
            <input id="telefone" type="tel" formControlName="telefone" placeholder="(62) 99999-9999"
                   [attr.aria-invalid]="!!erros()['telefone']" />
            @if (erros()['telefone']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="email">E-mail</label>
            <input id="email" placeholder="Ex.: cliente@exemplo.com.br" type="email" formControlName="email" maxlength="254"
                   [attr.aria-invalid]="!!erros()['email']" />
            @if (erros()['email']; as m) { <p class="erro-campo" data-teste="erro-email">{{ m }}</p> }
          </div>

          <div class="campo campo-largo">
            <label for="endereco">Endereço</label>
            <input id="endereco" placeholder="Ex.: Rua 12, nº 345, Setor Central" formControlName="endereco" maxlength="200" [attr.aria-invalid]="!!erros()['endereco']" />
            @if (erros()['endereco']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="cidade">Cidade</label>
            <input id="cidade" placeholder="Ex.: Goianésia" formControlName="cidade" maxlength="80" [attr.aria-invalid]="!!erros()['cidade']" />
            @if (erros()['cidade']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          <div class="campo">
            <label for="uf">UF</label>
            <select id="uf" formControlName="uf" [attr.aria-invalid]="!!erros()['uf']">
              <option value="" disabled>Selecione</option>
              @for (uf of ufs; track uf) { <option [value]="uf">{{ uf }}</option> }
            </select>
            @if (erros()['uf']; as m) { <p class="erro-campo">{{ m }}</p> }
          </div>

          @if (erroGeral()) {
            <p class="erro campo-largo" role="alert">{{ erroGeral() }}</p>
          }

          <div class="acoes campo-largo">
            @if (podeManter()) {
              <button type="submit" class="primario" [disabled]="enviando()">Salvar</button>
              <a routerLink="/clientes" class="botao">Cancelar</a>
            } @else {
              <a routerLink="/clientes" class="botao">Voltar</a>
            }
          </div>
        </form>
      }
    </section>

    @if (original(); as c) {
      <!-- UC-09: contratações do cliente, com plano, tipo, endereço de instalação e status. -->
      <section class="cartao secao-relacionada" aria-labelledby="titulo-contratacoes">
        <div class="titulo-acoes">
          <h3 id="titulo-contratacoes">Serviços contratados</h3>
          @if (podeManter()) {
            <a [routerLink]="['/contratacoes/nova']" [queryParams]="{ clienteId: c.id }" class="botao primario"
               data-teste="nova-contratacao">Nova contratação</a>
          }
        </div>
        @if (sucesso()) { <p class="sucesso" role="status">{{ sucesso() }}</p> }
        @if (erroContratacoes()) { <p class="erro" role="alert">{{ erroContratacoes() }}</p> }
        @if (contratacoes().length === 0) {
          <p data-teste="sem-contratacoes">{{ mensagemSemContratacoes() }}</p>
        } @else {
          <app-tabela-contratacoes [itens]="contratacoes()" [exibirCliente]="false"
                                   (alterarStatus)="alterarStatusContratacao($event.contratacao, $event.status)" />
        }
      </section>
    }
  `,
})
export class FormularioCliente implements OnInit {
  /** Parâmetro de rota (withComponentInputBinding). Ausente no cadastro. */
  readonly id = input<string>();

  private readonly api = inject(ClientesApiService);
  private readonly router = inject(Router);
  private readonly sessao = inject(SessaoService);

  protected readonly ufs = UFS;
  protected readonly rotuloStatus = ROTULO_STATUS;
  protected readonly podeManter = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO'));
  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    tipoPessoa: 'PF' as TipoPessoa,
    nomeOuRazaoSocial: '',
    cpfOuCnpj: '',
    nascimento: '',
    telefone: '',
    email: '',
    endereco: '',
    cidade: '',
    uf: '',
  });
  protected readonly tipo = toSignal(this.formulario.controls.tipoPessoa.valueChanges, {
    initialValue: this.formulario.controls.tipoPessoa.value,
  });
  protected readonly ehPf = computed(() => this.tipo() === 'PF');
  protected readonly original = signal<Cliente | null>(null);
  protected readonly titulo = computed(() =>
    !this.id() ? 'Cadastrar cliente' : this.podeManter() ? 'Editar cliente' : 'Dados do cliente',
  );
  protected readonly carregando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  private readonly contratacoesApi = inject(ContratacoesApiService);
  protected readonly contratacoes = signal<Contratacao[]>([]);
  protected readonly mensagemSemContratacoes = signal('Nenhum registro encontrado para os filtros informados.');
  protected readonly erroContratacoes = signal('');
  protected readonly sucesso = signal(consumirMensagemSucesso());

  async ngOnInit(): Promise<void> {
    if (!this.podeManter()) this.formulario.disable();
    const id = this.id();
    if (!id) return;
    this.carregando.set(true);
    void this.carregarContratacoes(id);
    try {
      const cliente = await this.api.obter(id);
      this.original.set(cliente);
      this.formulario.patchValue({
        ...cliente,
        cpfOuCnpj: formatarDocumento(cliente.cpfOuCnpj),
        nascimento: cliente.nascimento ?? '',
        telefone: formatarTelefone(cliente.telefone),
      });
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  cancelar(): void {
    void this.router.navigate(['/clientes']);
  }

  private async carregarContratacoes(clienteId: string): Promise<void> {
    try {
      const resposta = await this.contratacoesApi.listar({ clienteId });
      this.contratacoes.set(resposta.itens);
      if (resposta.mensagem) this.mensagemSemContratacoes.set(resposta.mensagem);
    } catch (falha) {
      this.erroContratacoes.set(lerErro(falha).mensagem);
    }
  }

  async alterarStatusContratacao(contratacao: Contratacao, status: 'ATIVO' | 'INATIVO'): Promise<void> {
    this.sucesso.set('');
    this.erroContratacoes.set('');
    try {
      this.sucesso.set((await this.contratacoesApi.alterarStatus(contratacao.id, status)).mensagem);
      await this.carregarContratacoes(contratacao.cliente.id);
    } catch (falha) {
      this.erroContratacoes.set(lerErro(falha).mensagem);
    }
  }

  async salvar(): Promise<void> {
    if (this.enviando() || !this.podeManter()) return;
    const { nascimento, ...valores } = this.formulario.getRawValue();
    // Nascimento só existe para PF.
    const dados: DadosCliente = { ...valores, ...(valores.tipoPessoa === 'PF' ? { nascimento } : {}) };
    const original = this.original();

    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = original ? await this.api.editar(original.id, dados) : await this.api.criar(dados);
      await this.router.navigate(['/clientes'], { state: { sucesso: resposta.mensagem } });
    } catch (falha) {
      // Os dados digitados permanecem para correção.
      const erro = lerErro(falha);
      const porCampo = errosPorCampo(erro);
      this.erros.set(porCampo);
      if (Object.keys(porCampo).length === 0) this.erroGeral.set(erro.mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
