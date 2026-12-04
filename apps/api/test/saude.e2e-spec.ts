import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configurarApp } from '../src/configurar-app.js';

describe('GET /api/saude (API + Prisma + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('consulta o PostgreSQL pelo Prisma e responde 200', async () => {
    const resposta = await request(app.getHttpServer()).get('/api/saude').expect(200);
    expect(resposta.body).toEqual({ api: 'ok', banco: 'ok' });
  });

  it('não expõe a rota fora do prefixo /api', async () => {
    await request(app.getHttpServer()).get('/saude').expect(404);
  });
});
