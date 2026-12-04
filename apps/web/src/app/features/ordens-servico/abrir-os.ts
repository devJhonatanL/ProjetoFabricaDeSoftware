import { Component, HostListener, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errosPorCampo, lerErro } from '../../core/api';
import { Cliente, ClientesApiService, formatarDocumento } from '../clientes/clientes-api.service';
import { Contratacao, ContratacoesApiService } from '../contratacoes/contratacoes-api.service';
import { OsApiService } from './os-api.service';

/**
 * UC-10: abertura de OS numa única tela (bem abaixo do limite de oito etapas
 * do RNF-03): cliente → contratação ativa → serviço solicitado e descrição →
 * registrar. Número, status inicial e endereço de atendimento são definidos
 * pelo servidor. Cancelar ou Escape não gravam nada.
 */
@Component({
  selector: 'app-abrir-os',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <h2>Abrir ordem de serviço</h2>

      @if (carregando()) {
        <p>Carregando…</p>
      } @else {
        <form [formGroup]="formulario" (ngSubmit)="registrar()" novalidate>
          <label for="clienteId">1. Cliente</label>
          <select id="clienteId" formControlName="clienteId" (change)="carregarContratacoes()"
                  [attr.aria-invalid]="!!erros()['clienteId']">
            <option value="" disabled>Selecione</option>
            @for (c of clientes(); track c.id) {
              <option [value]="c.id">{{ c.nomeOuRazaoSocial }} — {{ formatarDocumento(c.cpfOuCnpj) }}</option>
            }
          </select>
          @if (erros()['clienteId']; as m) { <p class="erro-campo">{{ m }}</p> }

          @if (formulario.controls.clienteId.value) {
            <fieldset class="opcoes-contratacao" [attr.aria-invalid]="!!erros()['servicoContratadoId']">
              <legend>2. Serviço contratado atendido</legend>
              @if (carregandoContratacoes()) {
                <p>Carregando contratações…</p>
              } @else if (contratacoes().length === 0) {
                <p class="aviso" data-teste="sem-contratacao">
                  Este cliente não tem serviço contratado ativo. Cadastre a contratação antes de abrir a OS.
                </p>
                <a [routerLink]="['/contratacoes/nova']" [queryParams]="{ clienteId: formulario.controls.clienteId.value }"
                   class="botao" data-teste="cadastrar-contratacao">Cadastrar contratação</a>
              } @else {
                @for (c of contratacoes(); track c.id) {
                  <label class="opcao">
                    <input type="radio" formControlName="servicoContratadoId" [value]="c.id" />
                    <span><strong>{{ c.plano.nome }}</strong> ({{ c.tipoServico.nome }})<br />{{ c.enderecoInstalacao }}</span>
                  </label>
                }
              }
              @if (erros()['servicoContratadoId']; as m) { <p class="erro-campo" data-teste="erro-contratacao">{{ m }}</p> }
            </fieldset>
          }

          @if (contratacaoSelecionada(); as c) {
            <p class="dica" data-teste="endereco-atendimento">
              Endereço de atendimento (copiado da contratação): <strong>{{ c.enderecoInstalacao }}</strong>
            </p>
          }

          <label for="servicoSolicitado">3. Serviço solicitado</label>
          <input id="servicoSolicitado" placeholder="Ex.: Instalação, Reparo, Troca de equipamento" formControlName="servicoSolicitado" maxlength="60" list="sugestoes-servico"
                 [attr.aria-invalid]="!!erros()['servicoSolicitado']" />
          <datalist id="sugestoes-servico">
            <option value="Instalação"></option>
            <option value="Reparo"></option>
            <option value="Mudança de endereço"></option>
          </datalist>
          @if (erros()['servicoSolicitado']; as m) { <p class="erro-campo">{{ m }}</p> }

          <label for="descricao">4. Descrição da solicitação</label>
          <textarea id="descricao" placeholder="Ex.: Cliente relata que a internet cai várias vezes ao dia." formControlName="descricao" maxlength="1000" rows="4"
                    [attr.aria-invalid]="!!erros()['descricao']"></textarea>
          @if (erros()['descricao']; as m) { <p class="erro-campo" data-teste="erro-descricao">{{ m }}</p> }

          <p class="dica">Status inicial: <strong>Aberta</strong> (definido pelo sistema).</p>

          @if (erroGeral()) { <p class="erro" role="alert">{{ erroGeral() }}</p> }

          <div class="acoes">
            <button type="submit" class="primario" [disabled]="enviando()">Registrar OS</button>
            <a routerLink="/ordens-servico" class="botao">Cancelar</a>
          </div>
        </form>
      }
    </section>
  `,
})
export class AbrirOs implements OnInit {
  /** Parâmetro de consulta opcional: cliente já escolhido. */
  readonly clienteId = input<string>();

  private readonly api = inject(OsApiService);
  private readonly clientesApi = inject(ClientesApiService);
  private readonly contratacoesApi = inject(ContratacoesApiService);
  private readonly router = inject(Router);

  protected readonly formatarDocumento = formatarDocumento;
  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    clienteId: '',
    servicoContratadoId: '',
    servicoSolicitado: '',
    descricao: '',
  });
  protected readonly clientes = signal<Cliente[]>([]);
  protected readonly contratacoes = signal<Contratacao[]>([]);
  private readonly contratacaoId = signal('');
  protected readonly contratacaoSelecionada = computed(
    () => this.contratacoes().find((c) => c.id === this.contratacaoId()) ?? null,
  );
  protected readonly carregando = signal(true);
  protected readonly carregandoContratacoes = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  constructor() {
    this.formulario.controls.servicoContratadoId.valueChanges.subscribe((id) => this.contratacaoId.set(id));
  }

  async ngOnInit(): Promise<void> {
    try {
      this.clientes.set((await this.clientesApi.listar({ status: 'ATIVO' })).itens);
      if (this.clienteId()) {
        this.formulario.controls.clienteId.setValue(this.clienteId()!);
        await this.carregarContratacoes();
      }
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  /** Só contratações ativas do cliente escolhido podem ser atendidas (RN-08, RN-09). */
  async carregarContratacoes(): Promise<void> {
    const clienteId = this.formulario.controls.clienteId.value;
    this.formulario.controls.servicoContratadoId.setValue('');
    this.contratacoes.set([]);
    if (!clienteId) return;
    this.carregandoContratacoes.set(true);
    try {
      const resposta = await this.contratacoesApi.listar({ clienteId, status: 'ATIVO' });
      this.contratacoes.set(resposta.itens);
      // Com uma única contratação, ela já vem escolhida (menos uma etapa).
      if (resposta.itens.length === 1) this.formulario.controls.servicoContratadoId.setValue(resposta.itens[0].id);
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregandoContratacoes.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  cancelar(): void {
    void this.router.navigate(['/ordens-servico']);
  }

  async registrar(): Promise<void> {
    if (this.enviando()) return; // impede duplo envio
    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = await this.api.abrir(this.formulario.getRawValue());
      await this.router.navigate(['/ordens-servico', resposta.numero], { state: { sucesso: resposta.mensagem } });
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
