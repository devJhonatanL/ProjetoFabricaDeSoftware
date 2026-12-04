import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { status_cadastro } from '../generated/prisma/enums.js';

const completo = {
  cliente: true,
  plano: { include: { tipo_servico: true } },
  _count: { select: { ordem_servico: true } },
} as const;

export type ContratacaoCompleta = Prisma.servico_contratadoGetPayload<{ include: typeof completo }>;

export interface FiltroContratacoes {
  clienteId?: bigint;
  busca?: string;
  status?: status_cadastro;
}

/** Acesso a dados das contratações (serviço contratado). Não há exclusão física. */
@Injectable()
export class ContratacoesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  buscar(id: bigint): Promise<ContratacaoCompleta | null> {
    return this.prisma.servico_contratado.findUnique({ where: { id }, include: completo });
  }

  listar(filtro: FiltroContratacoes): Promise<ContratacaoCompleta[]> {
    const busca = filtro.busca?.trim();
    return this.prisma.servico_contratado.findMany({
      where: {
        ...(filtro.clienteId ? { cliente_id: filtro.clienteId } : {}),
        ...(filtro.status ? { status: filtro.status } : {}),
        ...(busca
          ? {
              OR: [
                { cliente: { nome_ou_razao_social: { contains: busca, mode: 'insensitive' } } },
                { endereco_instalacao: { contains: busca, mode: 'insensitive' } },
                { plano: { nome: { contains: busca, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: completo,
      orderBy: [{ cliente: { nome_ou_razao_social: 'asc' } }, { id: 'asc' }],
    });
  }

  async clienteExiste(id: bigint): Promise<boolean> {
    return (await this.prisma.cliente.count({ where: { id } })) > 0;
  }

  async planoExiste(id: bigint): Promise<boolean> {
    return (await this.prisma.plano.count({ where: { id } })) > 0;
  }

  criar(dados: { cliente_id: bigint; plano_id: bigint; endereco_instalacao: string }) {
    return this.prisma.servico_contratado.create({ data: dados });
  }

  atualizar(
    id: bigint,
    dados: Partial<{ cliente_id: bigint; plano_id: bigint; endereco_instalacao: string; status: status_cadastro }>,
  ) {
    return this.prisma.servico_contratado.update({ where: { id }, data: dados });
  }
}
