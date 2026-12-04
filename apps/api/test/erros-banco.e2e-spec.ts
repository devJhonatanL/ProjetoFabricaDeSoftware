import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { classificarErroBanco } from '../src/common/erros-banco.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { criarAppTeste, limparBanco } from './apoio.js';

/**
 * Confere, com erros reais do PostgreSQL de teste, que as falhas do banco não
 * tratadas pelos serviços recebem mensagens próprias em vez da genérica MSGE-11.
 */
describe('Erros reais do banco (PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const cliente = (documento: string, email: string) => ({
    tipo_pessoa: 'PF' as const,
    nome_ou_razao_social: 'Cliente de Teste',
    cpf_ou_cnpj: documento,
    nascimento: new Date('1990-01-01'),
    telefone: '62999990000',
    email,
    endereco: 'Rua 1, nº 10',
    cidade: 'Goianésia',
    uf: 'GO',
  });

  async function falha(operacao: () => Promise<unknown>): Promise<unknown> {
    try {
      await operacao();
    } catch (erro) {
      return erro;
    }
    throw new Error('a operação deveria ter falhado');
  }

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await limparBanco(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('unicidade violada no banco: 409, MSGE-40', async () => {
    await prisma.cliente.create({ data: cliente('52998224725', 'a@exemplo.com') });
    const erro = await falha(() => prisma.cliente.create({ data: cliente('52998224725', 'b@exemplo.com') }));
    expect(classificarErroBanco(erro)).toEqual({ status: 409, codigo: 'MSGE-40' });
  });

  it('chave estrangeira inexistente: 409, MSGE-40', async () => {
    const erro = await falha(() =>
      prisma.servico_contratado.create({
        data: { cliente_id: 999999n, plano_id: 999999n, endereco_instalacao: 'Rua 2' },
      }),
    );
    expect(classificarErroBanco(erro)).toEqual({ status: 409, codigo: 'MSGE-40' });
  });

  it('restrição CHECK violada: 400, MSGE-41', async () => {
    const erro = await falha(() =>
      prisma.cliente.create({ data: { ...cliente('123', 'c@exemplo.com') } }),
    );
    expect(classificarErroBanco(erro)).toEqual({ status: 400, codigo: 'MSGE-41' });
  });
});
