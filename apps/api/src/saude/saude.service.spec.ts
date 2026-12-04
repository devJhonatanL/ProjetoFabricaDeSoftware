import { vi } from 'vitest';
import { PrismaService } from '../database/prisma.service.js';
import { SaudeService } from './saude.service.js';

describe('SaudeService', () => {
  it('informa banco ok quando a consulta ao PostgreSQL responde', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const servico = new SaudeService(prisma as unknown as PrismaService);

    await expect(servico.verificar()).resolves.toEqual({ api: 'ok', banco: 'ok' });
  });

  it('informa banco indisponível, sem expor o erro, quando a consulta falha', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('senha: segredo123')) };
    const servico = new SaudeService(prisma as unknown as PrismaService);

    const estado = await servico.verificar();

    expect(estado).toEqual({ api: 'ok', banco: 'indisponivel' });
    expect(JSON.stringify(estado)).not.toContain('segredo123');
  });
});
