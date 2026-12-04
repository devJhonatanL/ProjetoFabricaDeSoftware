import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { StatusOs } from '../../core/api';

export interface OsItem {
  numero: string;
  status: StatusOs;
  prioridade: string | null;
  dataAbertura: string;
  servicoSolicitado: string;
  enderecoAtendimento: string;
  cliente: { id: string; nomeOuRazaoSocial: string };
  tecnico: { id: string; nome: string } | null;
}

export interface OsDetalhe {
  numero: string;
  status: StatusOs;
  prioridade: string | null;
  dataAbertura: string;
  servicoSolicitado: string;
  descricao: string;
  enderecoAtendimento: string;
  justificativaCancelamento: string | null;
  cliente: {
    id?: string;
    tipoPessoa?: string;
    nomeOuRazaoSocial: string;
    cpfOuCnpj?: string;
    telefone: string;
    email?: string;
  };
  contratacao: { id: string; plano: { id: string; nome: string }; tipoServico: { id: string; nome: string } };
  agendamento: {
    tecnico: { id: string; nome: string };
    dataVisita: string;
    horarioVisita: string;
    observacoes: string | null;
  } | null;
  execucao: {
    inicio: string;
    atividades: string | null;
    observacoes: string | null;
    resultado: string | null;
    dataConclusao: string | null;
    horaConclusao: string | null;
    materiais: { descricao: string; quantidade: string; unidade: string | null }[];
  } | null;
  historico: {
    statusAnterior: StatusOs | null;
    statusNovo: StatusOs;
    dataHora: string;
    funcionario: { id: string; nome: string };
    motivoOuObservacoes: string | null;
  }[];
}

export interface FiltroOs {
  numero?: string;
  cliente?: string;
  status?: string;
  dataInicial?: string;
  dataFinal?: string;
  pagina?: number;
  tamanho?: number;
}

export interface ListaOs {
  itens: OsItem[];
  total: number;
  pagina: number;
  tamanho: number;
  mensagem?: string;
}

@Injectable({ providedIn: 'root' })
export class OsApiService {
  private readonly http = inject(HttpClient);

  listar(filtro: FiltroOs): Promise<ListaOs> {
    let params = new HttpParams();
    for (const [chave, valor] of Object.entries(filtro)) {
      if (valor !== undefined && valor !== '') params = params.set(chave, String(valor));
    }
    return firstValueFrom(this.http.get<ListaOs>('/api/ordens-servico', { params }));
  }

  obter(numero: string): Promise<OsDetalhe> {
    return firstValueFrom(this.http.get<OsDetalhe>(`/api/ordens-servico/${numero}`));
  }

  abrir(dados: {
    clienteId: string;
    servicoContratadoId: string;
    servicoSolicitado: string;
    descricao: string;
  }): Promise<{ codigo: string; mensagem: string; numero: string }> {
    return firstValueFrom(
      this.http.post<{ codigo: string; mensagem: string; numero: string }>('/api/ordens-servico', dados),
    );
  }

  editarSolicitacao(
    numero: string,
    dados: { servicoSolicitado: string; descricao: string },
  ): Promise<{ codigo: string; mensagem: string }> {
    return firstValueFrom(this.http.put<{ codigo: string; mensagem: string }>(`/api/ordens-servico/${numero}`, dados));
  }
}
