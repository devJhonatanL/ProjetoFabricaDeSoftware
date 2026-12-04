import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { cliente, Prisma } from '../generated/prisma/client.js';
import type { status_cadastro, tipo_pessoa } from '../generated/prisma/enums.js';

export interface DadosCliente {
  tipo_pessoa: tipo_pessoa;
  nome_ou_razao_social: string;
  cpf_ou_cnpj: string;
  nascimento: Date | null;
  telefone: string;
  email: string;
  endereco: string;
  cidade: string;
  uf: string;
}

export interface FiltroClientes {
  busca?: string;
  status?: status_cadastro;
}

/** Acesso a dados de clientes. Não há exclusão física (RN-14). */
@Injectable()
export class ClientesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  buscarPorId(id: bigint): Promise<cliente | null> {
    return this.prisma.cliente.findUnique({ where: { id } });
  }

  async emailEmUso(email: string, ignorarId?: bigint): Promise<boolean> {
    const existente = await this.prisma.cliente.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
      select: { id: true },
    });
    return existente !== null;
  }

  async documentoEmUso(documento: string, ignorarId?: bigint): Promise<boolean> {
    const existente = await this.prisma.cliente.findFirst({
      where: { cpf_ou_cnpj: documento, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
      select: { id: true },
    });
    return existente !== null;
  }

  /** UC-04: pesquisa por nome/razão social ou e-mail, com filtro opcional de status. */
  listar(filtro: FiltroClientes): Promise<cliente[]> {
    const busca = filtro.busca?.trim();
    const where: Prisma.clienteWhereInput = {
      ...(busca
        ? {
            OR: [
              { nome_ou_razao_social: { contains: busca, mode: 'insensitive' } },
              { email: { contains: busca, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(filtro.status ? { status: filtro.status } : {}),
    };
    return this.prisma.cliente.findMany({ where, orderBy: [{ nome_ou_razao_social: 'asc' }, { id: 'asc' }] });
  }

  criar(dados: DadosCliente): Promise<cliente> {
    return this.prisma.cliente.create({ data: dados });
  }

  atualizar(id: bigint, dados: Partial<DadosCliente> & { status?: status_cadastro }): Promise<cliente> {
    return this.prisma.cliente.update({ where: { id }, data: dados });
  }
}
