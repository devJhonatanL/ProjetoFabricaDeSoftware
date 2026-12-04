import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { Navegador, criarAppTeste, limparBanco } from './apoio.js';

/** Proteção contra tentativas excessivas de login (RNF-02). */
describe('Limite de tentativas de login', () => {
  let app: INestApplication<App>;
  const limiteOriginal = process.env.LOGIN_LIMITE_POR_MINUTO;

  beforeAll(async () => {
    process.env.LOGIN_LIMITE_POR_MINUTO = '3';
    app = await criarAppTeste();
    await limparBanco(app);
  });

  afterAll(async () => {
    await app.close();
    process.env.LOGIN_LIMITE_POR_MINUTO = limiteOriginal;
  });

  it('depois do limite por minuto, responde 429 com MSGE-31 mesmo para credenciais válidas', async () => {
    const navegador = await new Navegador(app).preparar();
    for (let i = 0; i < 3; i++) {
      await navegador.entrar('alguem@teste.local', 'SenhaErrada#1').expect(401);
    }
    const resposta = await navegador.entrar('alguem@teste.local', 'SenhaErrada#1').expect(429);
    expect(resposta.body).toMatchObject({ codigo: 'MSGE-31' });

    // Outras rotas não são afetadas.
    await navegador.get('/api/saude').expect(200);
  });
});
