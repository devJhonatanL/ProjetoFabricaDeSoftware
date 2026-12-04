import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { perfil_acesso, status_cadastro } from '../generated/prisma/enums.js';

type Transacao = Prisma.TransactionClient;

export interface DadosFuncionario {
  nome: string;
  cargo: string;
  telefone: string;
  email: string;
  perfil: perfil_acesso;
}

export interface FiltroFuncionarios {
  busca?: string;
  perfil?: perfil_acesso;
  status?: status_cadastro;
}

const comCredencial = { credencial_acesso: true } as const;
export type FuncionarioComCredencial = Prisma.funcionarioGetPayload<{ include: typeof comCredencial }>;

/** Acesso a dados de funcionários e credenciais. */
@Injectable()
export class FuncionariosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  buscarPorId(id: bigint, tx: Transacao = this.prisma): Promise<FuncionarioComCredencial | null> {
    return tx.funcionario.findUnique({ where: { id }, include: comCredencial });
  }

  /** E-mail já usado por outro funcionário (sem diferenciar maiúsculas). */
  async emailEmUso(email: string, ignorarId?: bigint): Promise<boolean> {
    const existente = await this.prisma.funcionario.findFirst({
      where: {
        email: { equals: email, mode: 'insensitive' },
        ...(ignorarId ? { id: { not: ignorarId } } : {}),
      },
      select: { id: true },
    });
    return existente !== null;
  }

  listar(filtro: FiltroFuncionarios): Promise<FuncionarioComCredencial[]> {
    const busca = filtro.busca?.trim();
    return this.prisma.funcionario.findMany({
      where: {
        ...(busca
          ? {
              OR: [
                { nome: { contains: busca, mode: 'insensitive' } },
                { email: { contains: busca, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(filtro.perfil ? { perfil: filtro.perfil } : {}),
        ...(filtro.status ? { status: filtro.status } : {}),
      },
      include: comCredencial,
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    });
  }

  criar(dados: DadosFuncionario & { status: status_cadastro }, tx: Transacao) {
    return tx.funcionario.create({ data: dados });
  }

  atualizar(id: bigint, dados: Partial<DadosFuncionario> & { status?: status_cadastro }, tx: Transacao) {
    return tx.funcionario.update({ where: { id }, data: dados });
  }

  /** Cria ou substitui a credencial; toda senha definida pelo Administrador é temporária. */
  definirSenhaTemporaria(funcionarioId: bigint, senhaHash: string, tx: Transacao) {
    return tx.credencial_acesso.upsert({
      where: { funcionario_id: funcionarioId },
      create: { funcionario_id: funcionarioId, senha_hash: senhaHash, senha_temporaria: true },
      update: { senha_hash: senhaHash, senha_temporaria: true },
    });
  }

  /** O único Administrador (ativo ou inativo), se houver. */
  buscarAdministrador() {
    return this.prisma.funcionario.findFirst({ where: { perfil: 'ADMINISTRADOR' } });
  }

  /** Decisão do responsável: o sistema admite um único Administrador (ativo ou inativo). */
  existeAdministrador(ignorarId?: bigint): Promise<boolean> {
    return this.prisma.funcionario
      .count({ where: { perfil: 'ADMINISTRADOR', ...(ignorarId ? { id: { not: ignorarId } } : {}) } })
      .then((total) => total > 0);
  }
}
