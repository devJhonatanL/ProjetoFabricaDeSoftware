import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

export interface EstadoSaude {
  api: 'ok';
  banco: 'ok' | 'indisponivel';
}

@Injectable()
export class SaudeService {
  private readonly logger = new Logger(SaudeService.name);

  constructor(private readonly prisma: PrismaService) {}

  async verificar(): Promise<EstadoSaude> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { api: 'ok', banco: 'ok' };
    } catch (erro) {
      // Registra o motivo no log do servidor, sem expô-lo na resposta.
      this.logger.error(`Falha ao consultar o banco: ${(erro as Error).message}`);
      return { api: 'ok', banco: 'indisponivel' };
    }
  }
}
