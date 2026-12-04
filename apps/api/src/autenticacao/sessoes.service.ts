import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { perfil_acesso } from '../generated/prisma/enums.js';
import type { UsuarioSessao } from './decoradores.js';

/** Tempo máximo sem atividade (RNF-02). */
export const MINUTOS_INATIVIDADE = 30;

type Transacao = Prisma.TransactionClient;

interface LinhaSessao {
  funcionario_id: bigint;
  credencial_id: bigint;
  nome: string;
  perfil: perfil_acesso;
  senha_temporaria: boolean;
}

@Injectable()
export class SessoesService {
  constructor(private readonly prisma: PrismaService) {}

  async criar(credencialId: bigint, tx: Transacao = this.prisma): Promise<string> {
    const sessao = await tx.sessao.create({ data: { credencial_id: credencialId } });
    return sessao.id;
  }

  /**
   * Valida e renova a sessão numa única instrução: confere revogação, prazo de
   * inatividade, status e perfil do funcionário ANTES de atualizar a última
   * atividade. Devolve null se a sessão não vale mais (e a revoga).
   */
  async validarERenovar(sessaoId: string): Promise<UsuarioSessao | null> {
    const linhas = await this.prisma.$queryRaw<LinhaSessao[]>`
      UPDATE sessao s
         SET ultima_atividade = now()
        FROM credencial_acesso c
        JOIN funcionario f ON f.id = c.funcionario_id
       WHERE s.id = ${sessaoId}::uuid
         AND s.credencial_id = c.id
         AND NOT s.revogada
         AND s.ultima_atividade > now() - make_interval(mins => ${MINUTOS_INATIVIDADE})
         AND f.status = 'ATIVO'
         AND f.perfil <> 'OUTROS'
      RETURNING f.id AS funcionario_id, c.id AS credencial_id, f.nome, f.perfil, c.senha_temporaria`;

    const linha = linhas[0];
    if (!linha) {
      await this.revogar(sessaoId);
      return null;
    }
    return {
      funcionarioId: linha.funcionario_id,
      credencialId: linha.credencial_id,
      sessaoId,
      nome: linha.nome,
      perfil: linha.perfil,
      senhaTemporaria: linha.senha_temporaria,
    };
  }

  async revogar(sessaoId: string, tx: Transacao = this.prisma): Promise<void> {
    await tx.sessao.updateMany({ where: { id: sessaoId, revogada: false }, data: { revogada: true } });
  }

  /** Revoga todas as sessões do funcionário (inativação, nova senha). */
  async revogarDoFuncionario(funcionarioId: bigint, tx: Transacao = this.prisma): Promise<void> {
    await tx.sessao.updateMany({
      where: { revogada: false, credencial_acesso: { funcionario_id: funcionarioId } },
      data: { revogada: true },
    });
  }
}
