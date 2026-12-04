import { HttpErrorResponse } from '@angular/common/http';

export interface ItemErro {
  codigo: string;
  mensagem: string;
  campo?: string;
}

export interface ErroApi extends ItemErro {
  erros?: ItemErro[];
}

export interface RespostaOperacao {
  codigo: string;
  mensagem: string;
  id?: string;
}

/** Mensagens do catálogo usadas quando a resposta não traz o envelope da API. */
export const SEM_COMUNICACAO: ItemErro = {
  codigo: 'MSGE-38',
  mensagem: 'Não foi possível comunicar com o servidor. Verifique a sua conexão e tente novamente.',
};
export const SERVICO_INDISPONIVEL: ItemErro = {
  codigo: 'MSGE-39',
  mensagem: 'O banco de dados está indisponível no momento. Tente novamente em alguns minutos.',
};
export const FALHA_SERVIDOR: ItemErro = {
  codigo: 'MSGE-11',
  mensagem:
    'Não foi possível concluir a operação por uma falha no servidor. Tente novamente; se o problema continuar, informe o administrador do sistema.',
};

/**
 * Converte qualquer erro HTTP para o envelope da API.
 * Sem resposta do servidor (status 0): MSGE-38. Servidor ou proxy fora do ar
 * (502, 503, 504) sem envelope: MSGE-39. Demais falhas sem envelope: MSGE-11.
 */
export function lerErro(erro: unknown): ErroApi {
  if (erro instanceof HttpErrorResponse && erro.error && typeof erro.error === 'object') {
    const corpo = erro.error as Partial<ErroApi>;
    if (typeof corpo.codigo === 'string' && typeof corpo.mensagem === 'string') {
      return corpo as ErroApi;
    }
  }
  if (erro instanceof HttpErrorResponse && erro.status === 0) return { ...SEM_COMUNICACAO };
  if (erro instanceof HttpErrorResponse && [502, 503, 504].includes(erro.status)) return { ...SERVICO_INDISPONIVEL };
  return { ...FALHA_SERVIDOR };
}

/** Erros por campo, para exibir cada mensagem junto do campo correspondente. */
export function errosPorCampo(erro: ErroApi): Record<string, string> {
  const itens = erro.erros ?? (erro.campo ? [erro] : []);
  return Object.fromEntries(itens.filter((i) => i.campo).map((i) => [i.campo!, i.mensagem]));
}

export const PERFIS = [
  'ADMINISTRADOR',
  'ATENDENTE',
  'SUPERVISOR_TECNICO',
  'TECNICO',
  'GESTOR',
  'OUTROS',
] as const;
export type Perfil = (typeof PERFIS)[number];

export const ROTULO_PERFIL: Record<Perfil, string> = {
  ADMINISTRADOR: 'Administrador',
  ATENDENTE: 'Atendente',
  SUPERVISOR_TECNICO: 'Supervisor técnico',
  TECNICO: 'Técnico',
  GESTOR: 'Gestor',
  OUTROS: 'Outros',
};

export const ROTULO_STATUS: Record<string, string> = { ATIVO: 'Ativo', INATIVO: 'Inativo' };

/** Status da OS. */
export const STATUS_OS = ['ABERTA', 'AGENDADA', 'EM_ATENDIMENTO', 'CONCLUIDA', 'CANCELADA'] as const;
export type StatusOs = (typeof STATUS_OS)[number];

/** Data (AAAA-MM-DD) e hora (HH:MM) atuais no horário de Brasília, para preencher formulários. */
export function agoraNoFuso(agora: Date = new Date()): { data: string; hora: string } {
  const data = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(agora);
  return { data, hora };
}

export const ROTULO_STATUS_OS: Record<string, string> = {
  ABERTA: 'Aberta',
  AGENDADA: 'Agendada',
  EM_ATENDIMENTO: 'Em Atendimento',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
};

export const ROTULO_PRIORIDADE: Record<string, string> = { BAIXA: 'Baixa', MEDIA: 'Média', ALTA: 'Alta' };

/** Data e hora no horário de Brasília (fuso do negócio), formato dd/mm/aaaa hh:mm. */
export function formatarDataHora(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** Data sem hora (AAAA-MM-DD) exibida como dd/mm/aaaa, sem conversão de fuso. */
export function formatarData(data: string): string {
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}
