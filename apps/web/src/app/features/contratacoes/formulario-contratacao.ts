import { Component, HostListener, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ROTULO_STATUS, errosPorCampo, lerErro } from '../../core/api';
import { SessaoService } from '../../core/sessao.service';
import { CatalogoApiService, Plano } from '../catalogo/catalogo-api.service';
import { Cliente, ClientesApiService, formatarDocumento } from '../clientes/clientes-api.service';
import { Contratacao, ContratacoesApiService } from './contratacoes-api.service';

/**
 * UC-08: cadastro e edição de contratação (cliente + plano + endereço de
 * instalação). O tipo de serviço é exibido a partir do plano, não escolhido.
 * Com OS vinculada, cliente e plano ficam bloqueados (MSGE-18); o endereço
 * continua editável. Supervisor técnico e Gestor veem só para leitura (UC-09).
 */
@Component({
  selector: 'app-formulario-contratacao',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cartao">
      <h2>{{ titulo() }}</h2>
      @if (original(); as c) {
        <p>Status: <strong>{{ rotuloStatus[c.status] }}</strong></p>
      }

      @if (carregando()) {
        <p>Carregando…</p>
      } @else {
        <form [formGroup]="formulario" (ngSubmit)="salvar()" novalidate>
          @if (vinculoBloqueado()) {
            <p class="aviso" data-teste="vinculo-bloqueado">
              Esta contratação já possui ordens de serviço; cliente e plano não podem ser alterados.
              O endereço pode ser alterado: as OS já abertas mantêm o endereço registrado na abertura.
            </p>
          }

          <label for="clienteId">Cliente</label>
          <select id="clienteId" formControlName="clienteId" [attr.aria-invalid]="!!erros()['clienteId']">
            <option value="" disabled>Selecione</option>
            @for (c of clientes(); track c.id) {
              <option [value]="c.id">{{ c.nomeOuRazaoSocial }} — {{ formatarDocumento(c.cpfOuCnpj) }}</option>
            }
          </select>
          @if (erros()['clienteId']; as m) { <p class="erro-campo" data-teste="erro-cliente">{{ m }}</p> }

          <label for="planoId">Plano</label>
          <select id="planoId" formControlName="planoId" [attr.aria-invalid]="!!erros()['planoId']">
            <option value="" disabled>Selecione</option>
            @for (p of planos(); track p.id) { <option [value]="p.id">{{ p.nome }}</option> }
          </select>
          @if (tipoDerivado(); as tipo) {
            <small class="dica" data-teste="tipo-derivado">Tipo de serviço: {{ tipo }}</small>
          }
          @if (erros()['planoId']; as m) { <p class="erro-campo">{{ m }}</p> }

          <label for="enderecoInstalacao">Endereço de instalação</label>
          <input id="enderecoInstalacao" placeholder="Ex.: Rua 12, nº 345, Setor Central, Goianésia - GO" formControlName="enderecoInstalacao" maxlength="250"
                 [attr.aria-invalid]="!!erros()['enderecoInstalacao']" />
          <small class="dica">Endereço onde o serviço é instalado; pode ser diferente do endereço cadastral do cliente.</small>
          @if (erros()['enderecoInstalacao']; as m) { <p class="erro-campo" data-teste="erro-endereco">{{ m }}</p> }

          @if (erroGeral()) { <p class="erro" role="alert" data-teste="erro-geral">{{ erroGeral() }}</p> }

          <div class="acoes">
            @if (podeManter()) {
              <button type="submit" class="primario" [disabled]="enviando()">Salvar</button>
              <a [routerLink]="voltarPara()" class="botao">Cancelar</a>
            } @else {
              <a [routerLink]="voltarPara()" class="botao">Voltar</a>
            }
          </div>
        </form>
      }
    </section>
  `,
})
export class FormularioContratacao implements OnInit {
  /** Parâmetro de rota (edição). */
  readonly id = input<string>();
  /** Parâmetro de consulta: cliente já escolhido ao partir do cadastro do cliente. */
  readonly clienteId = input<string>();

  private readonly api = inject(ContratacoesApiService);
  private readonly clientesApi = inject(ClientesApiService);
  private readonly catalogoApi = inject(CatalogoApiService);
  private readonly router = inject(Router);
  private readonly sessao = inject(SessaoService);

  protected readonly formatarDocumento = formatarDocumento;
  protected readonly rotuloStatus = ROTULO_STATUS;
  protected readonly podeManter = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO'));
  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    clienteId: '',
    planoId: '',
    enderecoInstalacao: '',
  });
  protected readonly clientes = signal<Cliente[]>([]);
  protected readonly planos = signal<Plano[]>([]);
  protected readonly original = signal<Contratacao | null>(null);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erros = signal<Record<string, string>>({});
  protected readonly erroGeral = signal('');

  private readonly planoSelecionado = toSignal(this.formulario.controls.planoId.valueChanges, { initialValue: '' });
  protected readonly tipoDerivado = computed(
    () => this.planos().find((p) => p.id === this.planoSelecionado())?.tipoServico.nome ?? '',
  );
  protected readonly vinculoBloqueado = computed(() => this.original()?.possuiOrdensServico ?? false);
  protected readonly titulo = computed(() =>
    !this.id() ? 'Cadastrar contratação' : this.podeManter() ? 'Editar contratação' : 'Dados da contratação',
  );
  /** Volta ao cadastro do cliente quando a contratação foi aberta a partir dele. */
  protected readonly voltarPara = computed(() =>
    this.clienteId() ? ['/clientes', this.clienteId()!] : ['/contratacoes'],
  );

  async ngOnInit(): Promise<void> {
    try {
      const id = this.id();
      const [clientes, planos, contratacao] = await Promise.all([
        this.clientesApi.listar({ status: 'ATIVO' }),
        this.catalogoApi.listarPlanos({}),
        id ? this.api.obter(id) : null,
      ]);
      const opcoes = clientes.itens;
      // Na edição, o cliente atual aparece mesmo que esteja inativo.
      if (contratacao && !opcoes.some((c) => c.id === contratacao.cliente.id)) {
        opcoes.push({ ...contratacao.cliente } as Cliente);
      }
      this.clientes.set(opcoes);
      this.planos.set(planos.itens);

      if (contratacao) {
        this.original.set(contratacao);
        this.formulario.setValue({
          clienteId: contratacao.cliente.id,
          planoId: contratacao.plano.id,
          enderecoInstalacao: contratacao.enderecoInstalacao,
        });
        if (contratacao.possuiOrdensServico) {
          this.formulario.controls.clienteId.disable();
          this.formulario.controls.planoId.disable();
        }
      } else if (this.clienteId()) {
        this.formulario.controls.clienteId.setValue(this.clienteId()!);
      }
      if (!this.podeManter()) this.formulario.disable();
    } catch (falha) {
      this.erroGeral.set(lerErro(falha).mensagem);
    } finally {
      this.carregando.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  cancelar(): void {
    void this.router.navigate(this.voltarPara());
  }

  async salvar(): Promise<void> {
    if (this.enviando() || !this.podeManter()) return;
    this.enviando.set(true);
    this.erros.set({});
    this.erroGeral.set('');
    try {
      const resposta = await this.api.salvar(this.id(), this.formulario.getRawValue());
      await this.router.navigate(this.voltarPara(), { state: { sucesso: resposta.mensagem } });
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
