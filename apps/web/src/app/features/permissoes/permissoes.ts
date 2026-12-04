import { Component, OnInit, inject, signal } from '@angular/core';
import { ROTULO_PERFIL, ROTULO_STATUS, lerErro } from '../../core/api';
import { FuncionariosApiService, Permissoes as DadosPermissoes } from '../funcionarios/funcionarios-api.service';

/** UC-22: consulta somente leitura da matriz de perfis e da equipe. */
@Component({
  selector: 'app-permissoes',
  template: `
    <section class="cartao">
      <h2>Perfis de acesso</h2>
      <p class="dica">Permissões definidas pelo sistema — somente leitura.</p>

      @if (erro()) {
        <p class="erro" role="alert">{{ erro() }}</p>
      }

      @if (dados(); as d) {
        <h3>Matriz de permissões</h3>
        <dl class="matriz">
          @for (p of d.perfis; track p.perfil) {
            <dt>{{ rotuloPerfil[p.perfil] }}</dt>
            <dd>{{ p.descricao }}</dd>
          }
        </dl>

        <h3>Equipe</h3>
        <div class="tabela-rolagem">
          <table>
            <thead><tr><th>Nome</th><th>Perfil</th><th>Status</th><th>Acesso ao sistema</th></tr></thead>
            <tbody>
              @for (m of d.equipe; track m.id) {
                <tr>
                  <td data-rotulo="Nome">{{ m.nome }}</td>
                  <td data-rotulo="Perfil">{{ rotuloPerfil[m.perfil] }}</td>
                  <td data-rotulo="Status">{{ rotuloStatus[m.status] }}</td>
                  <td data-rotulo="Acesso">{{ m.possuiAcesso ? 'Sim' : 'Não' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (!erro()) {
        <p>Carregando…</p>
      }
    </section>
  `,
})
export class Permissoes implements OnInit {
  private readonly api = inject(FuncionariosApiService);
  protected readonly rotuloPerfil = ROTULO_PERFIL;
  protected readonly rotuloStatus = ROTULO_STATUS;
  protected readonly dados = signal<DadosPermissoes | null>(null);
  protected readonly erro = signal('');

  async ngOnInit(): Promise<void> {
    try {
      this.dados.set(await this.api.permissoes());
    } catch (falha) {
      this.erro.set(lerErro(falha).mensagem);
    }
  }
}
