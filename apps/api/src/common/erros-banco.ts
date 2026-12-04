import { CodigoMensagem, ehCodigoMensagem } from './mensagens.js';

interface CausaDriver {
  originalCode?: unknown;
  originalMessage?: unknown;
  code?: unknown;
  message?: unknown;
  kind?: unknown;
}

/** Converte só valores primitivos em texto; objetos viram '' (nunca "[object Object]"). */
function texto(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
}

/**
 * Lê os dados estruturados de um erro do Prisma (com o driver adapter do
 * PostgreSQL) ou do próprio driver: código do Prisma (P2002...), SQLSTATE do
 * PostgreSQL (23505...) e a mensagem original do banco. A mensagem do Prisma
 * não é usada para classificar, porque inclui trechos do código-fonte.
 */
function lerErro(erro: unknown): { prisma: string; sqlstate: string; mensagemBanco: string; nome: string; meta: string } | null {
  if (!erro || typeof erro !== 'object') return null;
  const e = erro as { code?: unknown; name?: unknown; meta?: Record<string, unknown>; cause?: unknown; message?: unknown };
  const adaptador = e.meta?.driverAdapterError as { cause?: CausaDriver } | undefined;
  const causa: CausaDriver = adaptador?.cause ?? ((e.cause && typeof e.cause === 'object' ? e.cause : {}) as CausaDriver);
  const code = typeof e.code === 'string' ? e.code : '';
  const sqlstate = texto(causa.originalCode) || texto(causa.code) || (/^[0-9A-Z]{5}$/.test(code) ? code : '');
  return {
    prisma: /^P\d{4}$/.test(code) ? code : '',
    sqlstate,
    mensagemBanco: texto(causa.originalMessage) || texto(causa.message),
    nome: `${texto(e.name)} ${texto(causa.kind)} ${code}`,
    meta: JSON.stringify(e.meta ?? {}),
  };
}

/** Identifica violação de unicidade de um índice específico (SQLSTATE 23505 ou P2002). */
export function violouIndiceUnico(erro: unknown, nomeIndice: string): boolean {
  const p = lerErro(erro);
  if (!p || (p.prisma !== 'P2002' && p.sqlstate !== '23505')) return false;
  return `${p.mensagemBanco} ${p.meta}`.includes(nomeIndice);
}

/**
 * Identifica a exceção lançada por um gatilho do banco (RAISE EXCEPTION
 * 'MSGE-18', por exemplo). Os gatilhos usam o código da mensagem como texto,
 * o que permite traduzi-los para o envelope da API.
 */
export function erroDeGatilho(erro: unknown, codigo: string): boolean {
  const p = lerErro(erro);
  return !!p && p.mensagemBanco.includes(codigo);
}

/** Situação do banco que a API sabe explicar ao usuário. */
export interface FalhaBanco {
  status: number;
  codigo: CodigoMensagem;
}

const SQLSTATE_CONEXAO = /^(08\d{3}|57P0[123])$/;

/**
 * Classifica erros do banco que chegam ao filtro global sem tratamento no
 * serviço. Cada situação recebe uma mensagem própria, em vez da genérica MSGE-11:
 * - gatilho do banco com código de mensagem (RAISE EXCEPTION 'MSGE-18'): 409 com o próprio código;
 * - unicidade (23505, P2002) ou chave estrangeira (23503, P2003): 409, MSGE-40;
 * - restrição CHECK ou NOT NULL (23514, 23502, P2004, P2011): 400, MSGE-41;
 * - registro inexistente (P2025): 404, MSGE-42;
 * - banco fora do ar ou conexão perdida: 503, MSGE-39.
 * Retorna null quando o erro não vem do banco.
 */
export function classificarErroBanco(erro: unknown): FalhaBanco | null {
  const p = lerErro(erro);
  if (!p) return null;
  const { prisma, sqlstate, mensagemBanco, nome } = p;

  const gatilho = /^MSGE-\d{2}$/.exec(mensagemBanco.trim())?.[0];
  if (gatilho && ehCodigoMensagem(gatilho)) return { status: 409, codigo: gatilho };
  if (prisma === 'P2002' || prisma === 'P2003' || sqlstate === '23505' || sqlstate === '23503') {
    return { status: 409, codigo: 'MSGE-40' };
  }
  if (prisma === 'P2004' || prisma === 'P2011' || sqlstate === '23514' || sqlstate === '23502') {
    return { status: 400, codigo: 'MSGE-41' };
  }
  if (prisma === 'P2025') return { status: 404, codigo: 'MSGE-42' };
  if (
    ['P1001', 'P1002', 'P1008', 'P1017'].includes(prisma) ||
    SQLSTATE_CONEXAO.test(sqlstate) ||
    /PrismaClientInitializationError|ECONNREFUSED|ECONNRESET|ETIMEDOUT|DatabaseNotReachable/.test(nome)
  ) {
    return { status: 503, codigo: 'MSGE-39' };
  }
  return null;
}
