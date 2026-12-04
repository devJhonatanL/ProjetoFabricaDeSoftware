import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { prioridade_os, status_os } from '../generated/prisma/enums.js';

type Transacao = Prisma.TransactionClient;

export interface DadosVisita {
  tecnico_id: bigint;
  data_visita: Date;
  horario_visita: Date;
  observacoes: string | null;
}

/** Acesso a dados de agendamento (uma visita por OS) e de técnicos disponíveis. */
@Injectable()
export class AgendamentoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Bloqueia a linha da OS até o fim da transação e devolve o status atual.
   * Duas operações simultâneas sobre a mesma OS (agendar, reagendar, iniciar,
   * cancelar) passam a ser executadas uma depois da outra, e a segunda vê o
   * estado já alterado pela primeira.
   */
  async bloquearOs(numero: string, tx: Transacao): Promise<status_os | null> {
    const linhas = await tx.$queryRaw<{ status: status_os }[]>`
      SELECT status FROM ordem_servico WHERE numero = ${numero} FOR UPDATE`;
    return linhas[0]?.status ?? null;
  }

  async osExiste(numero: string): Promise<boolean> {
    return (await this.prisma.ordem_servico.count({ where: { numero } })) > 0;
  }

  /** Técnico apto: existe, está ativo e tem perfil Técnico (MSGE-24). */
  buscarTecnicoApto(id: bigint) {
    return this.prisma.funcionario.findFirst({ where: { id, status: 'ATIVO', perfil: 'TECNICO' } });
  }

  listarTecnicosAptos() {
    return this.prisma.funcionario.findMany({
      where: { status: 'ATIVO', perfil: 'TECNICO' },
      select: { id: true, nome: true },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    });
  }

  buscarVisita(numero: string, tx: Transacao) {
    return tx.agendamento.findUnique({ where: { ordem_servico_numero: numero }, include: { funcionario: true } });
  }

  buscarPrioridade(numero: string, tx: Transacao) {
    return tx.ordem_servico.findUnique({ where: { numero }, select: { prioridade: true } });
  }

  criarVisita(numero: string, dados: DadosVisita, tx: Transacao) {
    return tx.agendamento.create({ data: { ordem_servico_numero: numero, ...dados } });
  }

  atualizarVisita(numero: string, dados: DadosVisita, tx: Transacao) {
    return tx.agendamento.update({ where: { ordem_servico_numero: numero }, data: dados });
  }

  atualizarOs(numero: string, dados: { status?: status_os; prioridade: prioridade_os | null }, tx: Transacao) {
    return tx.ordem_servico.update({ where: { numero }, data: dados });
  }
}
