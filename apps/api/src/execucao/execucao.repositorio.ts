import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { status_os } from '../generated/prisma/enums.js';

type Transacao = Prisma.TransactionClient;

export interface DadosExecucao {
  atividades: string | null;
  observacoes: string | null;
  resultado: string | null;
  data_conclusao: Date | null;
}

export interface Material {
  descricao: string;
  quantidade: string;
  unidade: string | null;
}

/** Acesso a dados da execução (uma por OS) e dos materiais utilizados. */
@Injectable()
export class ExecucaoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  /** Dados para conferir permissão: status e técnico atribuído. */
  buscarOsResumo(numero: string) {
    return this.prisma.ordem_servico.findUnique({
      where: { numero },
      select: { status: true, agendamento: { select: { tecnico_id: true } } },
    });
  }

  buscarExecucao(numero: string, tx: Transacao) {
    return tx.execucao.findUnique({ where: { ordem_servico_numero: numero } });
  }

  criarExecucao(numero: string, tx: Transacao) {
    // O início é o DEFAULT now() da coluna: registrado pelo banco no momento da transição.
    return tx.execucao.create({ data: { ordem_servico_numero: numero } });
  }

  atualizarExecucao(numero: string, dados: Partial<DadosExecucao>, tx: Transacao) {
    return tx.execucao.update({ where: { ordem_servico_numero: numero }, data: dados });
  }

  /** Substitui a lista de materiais da execução (a tela sempre envia a lista completa). */
  async substituirMateriais(execucaoId: bigint, materiais: Material[], tx: Transacao): Promise<void> {
    await tx.material_utilizado.deleteMany({ where: { execucao_id: execucaoId } });
    if (materiais.length > 0) {
      await tx.material_utilizado.createMany({
        data: materiais.map((m) => ({ execucao_id: execucaoId, ...m })),
      });
    }
  }

  atualizarOs(
    numero: string,
    dados: { status: status_os; justificativa_cancelamento?: string },
    tx: Transacao,
  ) {
    return tx.ordem_servico.update({ where: { numero }, data: dados });
  }
}
