import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RespostaOperacao } from '../../core/api';

export interface TipoServico {
  id: string;
  nome: string;
  descricao: string | null;
  quantidadePlanos: number;
}

export interface Plano {
  id: string;
  nome: string;
  descricao: string;
  tipoServico: { id: string; nome: string };
}

interface Lista<T> {
  itens: T[];
  mensagem?: string;
}

function parametros(filtro: Record<string, string | undefined>): HttpParams {
  let params = new HttpParams();
  for (const [chave, valor] of Object.entries(filtro)) {
    if (valor) params = params.set(chave, valor);
  }
  return params;
}

@Injectable({ providedIn: 'root' })
export class CatalogoApiService {
  private readonly http = inject(HttpClient);

  listarTipos(busca?: string): Promise<Lista<TipoServico>> {
    return firstValueFrom(this.http.get<Lista<TipoServico>>('/api/tipos-servico', { params: parametros({ busca }) }));
  }

  obterTipo(id: string): Promise<TipoServico> {
    return firstValueFrom(this.http.get<TipoServico>(`/api/tipos-servico/${id}`));
  }

  salvarTipo(id: string | undefined, dados: { nome: string; descricao: string }): Promise<RespostaOperacao> {
    return firstValueFrom(
      id
        ? this.http.put<RespostaOperacao>(`/api/tipos-servico/${id}`, dados)
        : this.http.post<RespostaOperacao>('/api/tipos-servico', dados),
    );
  }

  listarPlanos(filtro: { busca?: string; tipoServicoId?: string }): Promise<Lista<Plano>> {
    return firstValueFrom(this.http.get<Lista<Plano>>('/api/planos', { params: parametros(filtro) }));
  }

  obterPlano(id: string): Promise<Plano> {
    return firstValueFrom(this.http.get<Plano>(`/api/planos/${id}`));
  }

  salvarPlano(
    id: string | undefined,
    dados: { nome: string; descricao: string; tipoServicoId: string },
  ): Promise<RespostaOperacao> {
    return firstValueFrom(
      id
        ? this.http.put<RespostaOperacao>(`/api/planos/${id}`, dados)
        : this.http.post<RespostaOperacao>('/api/planos', dados),
    );
  }
}
