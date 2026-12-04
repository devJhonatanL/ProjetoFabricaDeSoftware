import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

const planoComTipo = { tipo_servico: true } as const;
export type PlanoComTipo = Prisma.planoGetPayload<{ include: typeof planoComTipo }>;
export type TipoComContagem = Prisma.tipo_servicoGetPayload<{ include: { _count: { select: { plano: true } } } }>;

/** Acesso a dados do catálogo (tipos de serviço e planos). Não há exclusão física. */
@Injectable()
export class CatalogoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- Tipos de serviço ----------

  listarTipos(busca?: string): Promise<TipoComContagem[]> {
    const termo = busca?.trim();
    return this.prisma.tipo_servico.findMany({
      where: termo
        ? {
            OR: [
              { nome: { contains: termo, mode: 'insensitive' } },
              { descricao: { contains: termo, mode: 'insensitive' } },
            ],
          }
        : {},
      include: { _count: { select: { plano: true } } },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    });
  }

  buscarTipo(id: bigint): Promise<TipoComContagem | null> {
    return this.prisma.tipo_servico.findUnique({
      where: { id },
      include: { _count: { select: { plano: true } } },
    });
  }

  /** RN-07: compara sem diferenciar maiúsculas nem acentos (mesma regra do índice do banco). */
  async nomeDeTipoEmUso(nome: string, ignorarId?: bigint): Promise<boolean> {
    const linhas = await this.prisma.$queryRaw<{ id: bigint }[]>`
      SELECT id FROM tipo_servico
       WHERE f_sem_acento(lower(nome)) = f_sem_acento(lower(${nome}))
         AND (${ignorarId ?? null}::bigint IS NULL OR id <> ${ignorarId ?? null}::bigint)
       LIMIT 1`;
    return linhas.length > 0;
  }

  criarTipo(dados: { nome: string; descricao: string | null }) {
    return this.prisma.tipo_servico.create({ data: dados });
  }

  atualizarTipo(id: bigint, dados: { nome: string; descricao: string | null }) {
    return this.prisma.tipo_servico.update({ where: { id }, data: dados });
  }

  // ---------- Planos ----------

  listarPlanos(filtro: { busca?: string; tipoServicoId?: bigint }): Promise<PlanoComTipo[]> {
    const termo = filtro.busca?.trim();
    return this.prisma.plano.findMany({
      where: {
        ...(termo
          ? {
              OR: [
                { nome: { contains: termo, mode: 'insensitive' } },
                { descricao: { contains: termo, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(filtro.tipoServicoId ? { tipo_servico_id: filtro.tipoServicoId } : {}),
      },
      include: planoComTipo,
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    });
  }

  buscarPlano(id: bigint): Promise<PlanoComTipo | null> {
    return this.prisma.plano.findUnique({ where: { id }, include: planoComTipo });
  }

  async nomeDePlanoEmUso(nome: string, ignorarId?: bigint): Promise<boolean> {
    const existente = await this.prisma.plano.findFirst({
      where: { nome: { equals: nome, mode: 'insensitive' }, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
      select: { id: true },
    });
    return existente !== null;
  }

  async tipoExiste(id: bigint): Promise<boolean> {
    return (await this.prisma.tipo_servico.count({ where: { id } })) > 0;
  }

  criarPlano(dados: { nome: string; descricao: string; tipo_servico_id: bigint }) {
    return this.prisma.plano.create({ data: dados });
  }

  atualizarPlano(id: bigint, dados: { nome: string; descricao: string; tipo_servico_id: bigint }) {
    return this.prisma.plano.update({ where: { id }, data: dados });
  }
}
