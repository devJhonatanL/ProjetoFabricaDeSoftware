import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Perfil, RespostaOperacao } from '../../core/api';

export interface Funcionario {
  id: string;
  codigoInterno: string;
  nome: string;
  cargo: string;
  telefone: string;
  email: string;
  perfil: Perfil;
  status: 'ATIVO' | 'INATIVO';
  possuiAcesso: boolean;
  senhaTemporaria: boolean | null;
}

export interface DadosFuncionario {
  nome: string;
  cargo: string;
  telefone: string;
  email: string;
  perfil: Perfil | '';
  status?: 'ATIVO' | 'INATIVO';
  senhaTemporaria?: string;
}

export interface FiltroFuncionarios {
  busca?: string;
  perfil?: string;
  status?: string;
}

export interface Permissoes {
  perfis: { perfil: Perfil; descricao: string }[];
  equipe: { id: string; nome: string; perfil: Perfil; status: string; possuiAcesso: boolean }[];
}

@Injectable({ providedIn: 'root' })
export class FuncionariosApiService {
  private readonly http = inject(HttpClient);

  listar(filtro: FiltroFuncionarios): Promise<{ itens: Funcionario[]; mensagem?: string }> {
    let params = new HttpParams();
    for (const [chave, valor] of Object.entries(filtro)) {
      if (valor) params = params.set(chave, valor);
    }
    return firstValueFrom(this.http.get<{ itens: Funcionario[]; mensagem?: string }>('/api/funcionarios', { params }));
  }

  obter(id: string): Promise<Funcionario> {
    return firstValueFrom(this.http.get<Funcionario>(`/api/funcionarios/${id}`));
  }

  criar(dados: DadosFuncionario): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.post<RespostaOperacao>('/api/funcionarios', dados));
  }

  editar(id: string, dados: DadosFuncionario): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.put<RespostaOperacao>(`/api/funcionarios/${id}`, dados));
  }

  alterarStatus(id: string, status: 'ATIVO' | 'INATIVO'): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.patch<RespostaOperacao>(`/api/funcionarios/${id}/status`, { status }));
  }

  permissoes(): Promise<Permissoes> {
    return firstValueFrom(this.http.get<Permissoes>('/api/permissoes'));
  }
}
