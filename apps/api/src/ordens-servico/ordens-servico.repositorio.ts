import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { status_os } from '../generated/prisma/enums.js';

type Transacao = Prisma.TransactionClient;

const resumo = {
  cliente: true,
  agendamento: { include: { funcionario: true } },
} satisfies Prisma.ordem_servicoInclude;

const completo = {
  cliente: true,
  servico_contratado: { include: { plano: { include: { tipo_servico: true } } } },
  agendamento: { include: { funcionario: true } },
  execucao: { include: { material_utilizado: { orderBy: { id: 'asc' } } } },
  historico_status: { include: { funcionario: true }, orderBy: [{ data_hora: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ordem_servicoInclude;

export type OsResumo = Prisma.ordem_servicoGetPayload<{ include: typeof resumo }>;
export type OsCompleta = Prisma.ordem_servicoGetPayload<{ include: typeof completo }>;

export interface FiltroOs {
  numero?: string;
  clienteId?: bigint;
  cliente?: string;
  tecnicoId?: bigint;
  status?: status_os;
  periodo?: { gte: Date; lt: Date };
}

/** Acesso a dados das ordens de serviço e do histórico (somente inclusão). */
@Injectable()
export class OrdensServicoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  private where(filtro: FiltroOs): Prisma.ordem_servicoWhereInput {
    return {
      ...(filtro.numero ? { numero: { contains: filtro.numero.trim(), mode: 'insensitive' } } : {}),
      ...(filtro.clienteId ? { cliente_id: filtro.clienteId } : {}),
      ...(filtro.cliente
        ? { cliente: { nome_ou_razao_social: { contains: filtro.cliente.trim(), mode: 'insensitive' } } }
        : {}),
      ...(filtro.tecnicoId ? { agendamento: { tecnico_id: filtro.tecnicoId } } : {}),
      ...(filtro.status ? { status: filtro.status } : {}),
      ...(filtro.periodo ? { data_abertura: filtro.periodo } : {}),
    };
  }

  async listar(filtro: FiltroOs, pagina: number, tamanho: number): Promise<{ itens: OsResumo[]; total: number }> {
    const where = this.where(filtro);
    const [itens, total] = await this.prisma.$transaction([
      this.prisma.ordem_servico.findMany({
        where,
        include: resumo,
        orderBy: [{ data_abertura: 'desc' }, { numero: 'desc' }],
        skip: (pagina - 1) * tamanho,
        take: tamanho,
      }),
      this.prisma.ordem_servico.count({ where }),
    ]);
    return { itens, total };
  }

  buscar(numero: string): Promise<OsCompleta | null> {
    return this.prisma.ordem_servico.findUnique({ where: { numero }, include: completo });
  }

  buscarContratacao(id: bigint, tx: Transacao = this.prisma) {
    return tx.servico_contratado.findUnique({ where: { id } });
  }

  async clienteExiste(id: bigint): Promise<boolean> {
    return (await this.prisma.cliente.count({ where: { id } })) > 0;
  }

  /** Número único gerado no banco (migração 0005), seguro sob concorrência. */
  async proximoNumero(tx: Transacao): Promise<string> {
    const [linha] = await tx.$queryRaw<{ numero: string }[]>`SELECT fn_proximo_numero_os() AS numero`;
    return linha.numero;
  }

  criar(
    dados: {
      numero: string;
      cliente_id: bigint;
      servico_contratado_id: bigint;
      servico_solicitado: string;
      descricao: string;
      endereco_atendimento: string;
    },
    tx: Transacao,
  ) {
    // O status inicial ABERTA é o DEFAULT da coluna: nunca vem do cliente.
    return tx.ordem_servico.create({ data: dados });
  }

  registrarHistorico(
    dados: {
      ordem_servico_numero: string;
      funcionario_id: bigint;
      status_anterior: status_os | null;
      status_novo: status_os;
      motivo_ou_observacoes?: string | null;
    },
    tx: Transacao,
  ) {
    return tx.historico_status.create({ data: dados });
  }

  /**
   * UC-12: atualiza só a solicitação e só se a OS ainda estiver nos estados
   * informados. A condição na própria instrução evita corrida com o início do
   * atendimento. Devolve quantas linhas foram alteradas (0 ou 1).
   */
  async atualizarSolicitacao(
    numero: string,
    estadosPermitidos: status_os[],
    dados: { servico_solicitado: string; descricao: string },
  ): Promise<number> {
    const resultado = await this.prisma.ordem_servico.updateMany({
      where: { numero, status: { in: estadosPermitidos } },
      data: dados,
    });
    return resultado.count;
  }
}
