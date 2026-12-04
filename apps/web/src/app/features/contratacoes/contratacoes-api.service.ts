import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RespostaOperacao } from '../../core/api';

export interface Contratacao {
  id: string;
  cliente: { id: string; nomeOuRazaoSocial: string; cpfOuCnpj: string; status: 'ATIVO' | 'INATIVO' };
  plano: { id: string; nome: string };
  tipoServico: { id: string; nome: string };
  enderecoInstalacao: string;
  status: 'ATIVO' | 'INATIVO';
  possuiOrdensServico: boolean;
}

export interface DadosContratacao {
  clienteId: string;
  planoId: string;
  enderecoInstalacao: string;
}

@Injectable({ providedIn: 'root' })
export class ContratacoesApiService {
  private readonly http = inject(HttpClient);

  listar(filtro: { clienteId?: string; busca?: string; status?: string }): Promise<{ itens: Contratacao[]; mensagem?: string }> {
    let params = new HttpParams();
    for (const [chave, valor] of Object.entries(filtro)) {
      if (valor) params = params.set(chave, valor);
    }
    return firstValueFrom(
      this.http.get<{ itens: Contratacao[]; mensagem?: string }>('/api/servicos-contratados', { params }),
    );
  }

  obter(id: string): Promise<Contratacao> {
    return firstValueFrom(this.http.get<Contratacao>(`/api/servicos-contratados/${id}`));
  }

  salvar(id: string | undefined, dados: DadosContratacao): Promise<RespostaOperacao> {
    return firstValueFrom(
      id
        ? this.http.put<RespostaOperacao>(`/api/servicos-contratados/${id}`, dados)
        : this.http.post<RespostaOperacao>('/api/servicos-contratados', dados),
    );
  }

  alterarStatus(id: string, status: 'ATIVO' | 'INATIVO'): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.patch<RespostaOperacao>(`/api/servicos-contratados/${id}/status`, { status }));
  }
}
