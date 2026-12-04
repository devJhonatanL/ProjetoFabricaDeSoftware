import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RespostaOperacao } from '../../core/api';

export type TipoPessoa = 'PF' | 'PJ';

export interface Cliente {
  id: string;
  tipoPessoa: TipoPessoa;
  nomeOuRazaoSocial: string;
  cpfOuCnpj: string;
  nascimento: string | null;
  telefone: string;
  email: string;
  endereco: string;
  cidade: string;
  uf: string;
  status: 'ATIVO' | 'INATIVO';
}

export type DadosCliente = Omit<Cliente, 'id' | 'status' | 'nascimento'> & { nascimento?: string };

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

/**
 * Exibe CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00) a partir do valor
 * gravado. O CNPJ pode ser alfanumérico (ex.: 12.ABC.345/01DE-35).
 */
export function formatarDocumento(documento: string): string {
  if (/^\d{11}$/.test(documento)) return documento.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (/^[0-9A-Z]{12}\d{2}$/.test(documento)) {
    return documento.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/, '$1.$2.$3/$4-$5');
  }
  return documento;
}

/** Exibe telefone (00) 0000-0000 ou (00) 00000-0000. */
export function formatarTelefone(telefone: string): string {
  return telefone.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
}

@Injectable({ providedIn: 'root' })
export class ClientesApiService {
  private readonly http = inject(HttpClient);

  listar(filtro: { busca?: string; status?: string }): Promise<{ itens: Cliente[]; mensagem?: string }> {
    let params = new HttpParams();
    for (const [chave, valor] of Object.entries(filtro)) {
      if (valor) params = params.set(chave, valor);
    }
    return firstValueFrom(this.http.get<{ itens: Cliente[]; mensagem?: string }>('/api/clientes', { params }));
  }

  obter(id: string): Promise<Cliente> {
    return firstValueFrom(this.http.get<Cliente>(`/api/clientes/${id}`));
  }

  criar(dados: DadosCliente): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.post<RespostaOperacao>('/api/clientes', dados));
  }

  editar(id: string, dados: DadosCliente): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.put<RespostaOperacao>(`/api/clientes/${id}`, dados));
  }

  alterarStatus(id: string, status: 'ATIVO' | 'INATIVO'): Promise<RespostaOperacao> {
    return firstValueFrom(this.http.patch<RespostaOperacao>(`/api/clientes/${id}/status`, { status }));
  }
}
