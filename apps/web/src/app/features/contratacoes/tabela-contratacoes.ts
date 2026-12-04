import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ROTULO_STATUS } from '../../core/api';
import { CONFIRMACOES, ConfirmacaoService } from '../../core/confirmacao.service';
import { SessaoService } from '../../core/sessao.service';
import { Contratacao } from './contratacoes-api.service';

/**
 * Tabela de contratações, usada na lista geral e no cadastro do cliente
 * (UC-09). Comandos de manutenção só para Administrador e Atendente.
 */
@Component({
  selector: 'app-tabela-contratacoes',
  imports: [RouterLink],
  template: `
    <div class="tabela-rolagem">
      <table>
        <thead>
          <tr>
            @if (exibirCliente()) { <th>Cliente</th> }
            <th>Plano</th><th>Tipo de serviço</th><th>Endereço de instalação</th><th>Status</th><th>Ações</th>
          </tr>
        </thead>
        <tbody>
          @for (c of itens(); track c.id) {
            <tr>
              @if (exibirCliente()) { <td data-rotulo="Cliente">{{ c.cliente.nomeOuRazaoSocial }}</td> }
              <td data-rotulo="Plano">{{ c.plano.nome }}</td>
              <td data-rotulo="Tipo">{{ c.tipoServico.nome }}</td>
              <td data-rotulo="Instalação">{{ c.enderecoInstalacao }}</td>
              <td data-rotulo="Status">{{ rotuloStatus[c.status] }}</td>
              <td class="acoes-linha">
                <a [routerLink]="['/contratacoes', c.id]">{{ podeManter() ? 'Editar' : 'Ver' }}</a>
                @if (podeManter()) {
                  @if (c.status === 'ATIVO') {
                    <button type="button" (click)="pedirStatus(c, 'INATIVO')">Inativar</button>
                  } @else {
                    <button type="button" (click)="pedirStatus(c, 'ATIVO')">Reativar</button>
                  }
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class TabelaContratacoes {
  readonly itens = input.required<Contratacao[]>();
  readonly exibirCliente = input(true);
  /** Emitido só depois que o usuário confirmar MSGC-01/MSGC-02. */
  readonly alterarStatus = output<{ contratacao: Contratacao; status: 'ATIVO' | 'INATIVO' }>();

  private readonly sessao = inject(SessaoService);
  private readonly confirmacao = inject(ConfirmacaoService);
  protected readonly rotuloStatus = ROTULO_STATUS;
  protected readonly podeManter = computed(() => this.sessao.temPerfil('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO'));

  protected pedirStatus(contratacao: Contratacao, status: 'ATIVO' | 'INATIVO'): void {
    const pergunta = status === 'INATIVO' ? CONFIRMACOES.inativar : CONFIRMACOES.reativar;
    if (this.confirmacao.confirmar(pergunta)) this.alterarStatus.emit({ contratacao, status });
  }
}
