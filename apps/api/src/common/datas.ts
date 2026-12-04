/**
 * Fuso do negócio: horário de Brasília, usado em Goianésia-GO.
 */
export const FUSO_NEGOCIO = 'America/Sao_Paulo';

/** Data de hoje no fuso do negócio, no formato AAAA-MM-DD. */
export function hojeNoFuso(agora: Date = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_NEGOCIO }).format(agora);
}

/** Confere se AAAA-MM-DD é uma data de calendário real (rejeita 2026-02-30). */
export function dataValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}

/**
 * Datas sem hora (colunas DATE) trafegam como AAAA-MM-DD e são gravadas à
 * meia-noite UTC, para não mudarem de dia por conversão de fuso.
 */
export function paraColunaDate(valor: string): Date {
  return new Date(`${valor}T00:00:00Z`);
}

export function deColunaDate(valor: Date): string {
  return valor.toISOString().slice(0, 10);
}

/** Deslocamento do fuso do negócio em relação ao UTC, em minutos, num instante. */
function deslocamentoMinutos(instante: Date): number {
  const nome = new Intl.DateTimeFormat('en-US', { timeZone: FUSO_NEGOCIO, timeZoneName: 'longOffset' })
    .formatToParts(instante)
    .find((parte) => parte.type === 'timeZoneName')?.value;
  const partes = /GMT([+-])(\d{2}):(\d{2})/.exec(nome ?? '');
  if (!partes) return 0; // "GMT" puro = UTC
  const minutos = Number(partes[2]) * 60 + Number(partes[3]);
  return partes[1] === '-' ? -minutos : minutos;
}

/** Instante em que começa o dia AAAA-MM-DD no fuso do negócio (00:00 local). */
export function inicioDoDiaNoFuso(data: string): Date {
  const meiaNoiteUtc = new Date(`${data}T00:00:00Z`);
  return new Date(meiaNoiteUtc.getTime() - deslocamentoMinutos(meiaNoiteUtc) * 60_000);
}

/** Instante de uma data (AAAA-MM-DD) e hora (HH:MM) no fuso do negócio. */
export function instanteNoFuso(data: string, hora: string): Date {
  const comoUtc = new Date(`${data}T${hora}:00Z`);
  return new Date(comoUtc.getTime() - deslocamentoMinutos(comoUtc) * 60_000);
}

/**
 * Intervalo do período com os dois dias incluídos (UC-11, RN-13): do início
 * do dia inicial até o início do dia seguinte ao final (limite superior
 * exclusivo), no fuso do negócio.
 */
export function intervaloDoPeriodo(dataInicial: string, dataFinal: string): { gte: Date; lt: Date } {
  const diaSeguinte = new Date(`${dataFinal}T00:00:00Z`);
  diaSeguinte.setUTCDate(diaSeguinte.getUTCDate() + 1);
  return { gte: inicioDoDiaNoFuso(dataInicial), lt: inicioDoDiaNoFuso(deColunaDate(diaSeguinte)) };
}

/** Hora (HH:MM, 24 h) de um instante no fuso do negócio. */
export function horaNoFuso(instante: Date): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_NEGOCIO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instante);
}

/** Data e hora no fuso do negócio, para exibição em listas e relatórios (dd/mm/aaaa hh:mm). */
export function formatarDataHora(instante: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO_NEGOCIO,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(instante);
}
