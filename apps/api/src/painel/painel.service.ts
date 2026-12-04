import { Injectable } from '@nestjs/common';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { deColunaDate, hojeNoFuso, intervaloDoPeriodo } from '../common/datas.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

/** Quantas OS aparecem em cada lista de atenção do painel. */
const LIMITE_LISTA = 5;
const ESTADOS_PENDENTES = Prisma.sql`('AGENDADA', 'EM_ATENDIMENTO')`;

export interface OsDoPainel {
  numero: string;
  cliente: string;
  status: string;
  prioridade: string | null;
  tecnico: string | null;
  dataVisita: string | null;
  horarioVisita: string | null;
}

interface LinhaOs {
  numero: string;
  cliente: string;
  status: string;
  prioridade: string | null;
  tecnico: string | null;
  data_visita: Date | null;
  horario_visita: Date | null;
}

const paraItem = (l: LinhaOs): OsDoPainel => ({
  numero: l.numero,
  cliente: l.cliente,
  status: l.status,
  prioridade: l.prioridade,
  tecnico: l.tecnico,
  dataVisita: l.data_visita ? deColunaDate(l.data_visita) : null,
  horarioVisita: l.horario_visita ? l.horario_visita.toISOString().slice(11, 16) : null,
});

/**
 * Painel da página inicial (ajuste do responsável, 30/11/2026). Números do
 * momento (agendadas, alta prioridade pendente, em atraso: não concluída com a visita
 * vencida há mais de 1 dia) e do mês corrente
 * (concluídas e canceladas, pela data da transição no histórico), no horário
 * de Brasília. O Técnico vê só as OS atribuídas a ele, como na consulta de OS.
 */
@Injectable()
export class PainelService {
  constructor(private readonly prisma: PrismaService) {}

  async resumo(usuario: UsuarioSessao, agora: Date = new Date()) {
    const doTecnico =
      usuario.perfil === 'TECNICO' ? Prisma.sql`AND a.tecnico_id = ${usuario.funcionarioId}` : Prisma.empty;
    const hoje = hojeNoFuso(agora);
    const mes = hoje.slice(0, 7);
    const ultimoDia = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
    const { gte, lt } = intervaloDoPeriodo(`${mes}-01`, `${mes}-${String(ultimoDia).padStart(2, '0')}`);
    // Em atraso (decisão do responsável, 30/11/2026): OS ainda não concluída (Agendada ou
    // Em Atendimento) cuja data da visita passou há mais de 1 dia. Visita no dia 10 →
    // em atraso a partir do dia 12 (horário de Brasília).
    const atrasada = Prisma.sql`o.status IN ${ESTADOS_PENDENTES} AND a.data_visita < (${hoje}::date - 1)`;
    const altaPendente = Prisma.sql`o.prioridade = 'ALTA' AND o.status IN ${ESTADOS_PENDENTES}`;

    const [contagem] = await this.prisma.$queryRaw<
      { agendadas: number; alta: number; atrasadas: number; concluidas: number; canceladas: number }[]
    >`
      SELECT
        count(*) FILTER (WHERE o.status = 'AGENDADA')::int AS agendadas,
        count(*) FILTER (WHERE ${altaPendente})::int AS alta,
        count(*) FILTER (WHERE ${atrasada})::int AS atrasadas,
        count(*) FILTER (WHERE o.status = 'CONCLUIDA' AND EXISTS (
          SELECT 1 FROM historico_status h WHERE h.ordem_servico_numero = o.numero
            AND h.status_novo = 'CONCLUIDA' AND h.data_hora >= ${gte} AND h.data_hora < ${lt}))::int AS concluidas,
        count(*) FILTER (WHERE o.status = 'CANCELADA' AND EXISTS (
          SELECT 1 FROM historico_status h WHERE h.ordem_servico_numero = o.numero
            AND h.status_novo = 'CANCELADA' AND h.data_hora >= ${gte} AND h.data_hora < ${lt}))::int AS canceladas
      FROM ordem_servico o
      LEFT JOIN agendamento a ON a.ordem_servico_numero = o.numero
      WHERE true ${doTecnico}`;

    const lista = (condicao: Prisma.Sql, ordem: Prisma.Sql) => this.prisma.$queryRaw<LinhaOs[]>`
      SELECT o.numero, c.nome_ou_razao_social AS cliente, o.status::text AS status, o.prioridade::text AS prioridade,
             f.nome AS tecnico, a.data_visita, a.horario_visita
      FROM ordem_servico o
      JOIN cliente c ON c.id = o.cliente_id
      LEFT JOIN agendamento a ON a.ordem_servico_numero = o.numero
      LEFT JOIN funcionario f ON f.id = a.tecnico_id
      WHERE ${condicao} ${doTecnico}
      ORDER BY ${ordem}
      LIMIT ${LIMITE_LISTA}`;
    const [emAtraso, altaPrioridade] = await Promise.all([
      lista(atrasada, Prisma.sql`a.data_visita, a.horario_visita, o.numero`),
      lista(altaPendente, Prisma.sql`a.data_visita NULLS LAST, a.horario_visita, o.numero`),
    ]);

    return {
      referencia: { hoje, mes },
      agendadas: contagem.agendadas,
      concluidasNoMes: contagem.concluidas,
      canceladasNoMes: contagem.canceladas,
      altaPrioridadePendentes: contagem.alta,
      emAtraso: contagem.atrasadas,
      listas: { emAtraso: emAtraso.map(paraItem), altaPrioridade: altaPrioridade.map(paraItem) },
    };
  }
}
