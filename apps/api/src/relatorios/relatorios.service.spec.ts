import { vi } from 'vitest';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { ErroApi } from '../common/erro-api.js';
import type { PrismaService } from '../database/prisma.service.js';
import { RelatoriosService } from './relatorios.service.js';

const usuario = { nome: 'Gestor', perfil: 'GESTOR' } as UsuarioSessao;

describe('RelatoriosService: falha na geração do PDF (UC-21, FE-02)', () => {
  it('converte a falha em MSGE-23 (500), sem expor o erro interno', async () => {
    const prisma = { ordem_servico: { findMany: vi.fn().mockResolvedValue([]) } };
    const servico = new RelatoriosService(prisma as unknown as PrismaService);
    vi.spyOn(servico as unknown as { desenhar: () => Promise<Buffer> }, 'desenhar').mockRejectedValue(
      new Error('fonte corrompida'),
    );

    const erro = await servico
      .gerarPdf({ dataInicial: '2026-11-01', dataFinal: '2026-11-30' }, usuario)
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ErroApi);
    expect((erro as ErroApi).getStatus()).toBe(500);
    expect((erro as ErroApi).getResponse()).toEqual({
      codigo: 'MSGE-23',
      mensagem: 'Não foi possível gerar a impressão ou o PDF. Tente novamente.',
    });
  });

  it('gera um PDF válido com o cabeçalho %PDF', async () => {
    const prisma = { ordem_servico: { findMany: vi.fn().mockResolvedValue([]) } };
    const servico = new RelatoriosService(prisma as unknown as PrismaService);
    const { conteudo, nome } = await servico.gerarPdf({ dataInicial: '2026-11-01', dataFinal: '2026-11-30' }, usuario);
    expect(conteudo.subarray(0, 4).toString()).toBe('%PDF');
    expect(nome).toBe('relatorio-os_2026-11-01_a_2026-11-30.pdf');
  });
});
