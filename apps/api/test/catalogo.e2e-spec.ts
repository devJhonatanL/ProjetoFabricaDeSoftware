import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** RF-08 (UC-06 tipos), RF-03 (UC-05 planos) e UC-07 (consultar catálogo). */
describe('Catálogo: tipos de serviço e planos (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let admin: Navegador;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await limparBanco(app);
    const usuario = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
    admin = await navegadorLogado(app, usuario.email, usuario.senha);
  });

  async function criarTipo(nome = 'Fibra Óptica', descricao?: string): Promise<string> {
    const resposta = await admin.post('/api/tipos-servico', { nome, descricao });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
    return resposta.body.id as string;
  }

  async function criarPlano(tipoServicoId: string, nome = 'Fibra 500 Mega'): Promise<string> {
    const resposta = await admin.post('/api/planos', { nome, descricao: 'Internet residencial', tipoServicoId });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
    return resposta.body.id as string;
  }

  describe('tipos de serviço (UC-06)', () => {
    it('cadastra com descrição opcional', async () => {
      const resposta = await admin.post('/api/tipos-servico', { nome: '  Rádio  ' }).expect(201);
      expect(resposta.body).toEqual({ codigo: 'MSGS-01', mensagem: 'Cadastro realizado com sucesso.', id: expect.any(String) });
      const salvo = await prisma.tipo_servico.findUniqueOrThrow({ where: { id: BigInt(resposta.body.id) } });
      expect(salvo).toMatchObject({ nome: 'Rádio', descricao: null });
    });

    it('exige nome (MSGE-01), inclusive só com espaços', async () => {
      const resposta = await admin.post('/api/tipos-servico', { nome: '   ', descricao: 'x' }).expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-01', campo: 'nome' });
    });

    it.each(['FIBRA ÓPTICA', 'fibra optica', 'Fibra Optica', 'fíbrá óptica'])(
      'recusa nome repetido sem diferenciar maiúsculas nem acentos: "%s" (MSGE-06)',
      async (repetido) => {
        await criarTipo('Fibra Óptica');
        const resposta = await admin.post('/api/tipos-servico', { nome: repetido }).expect(409);
        expect(resposta.body).toMatchObject({ codigo: 'MSGE-06', campo: 'nome' });
        expect(await prisma.tipo_servico.count()).toBe(1);
      },
    );

    it('o banco também barra nome repetido sem acento em gravações simultâneas', async () => {
      const respostas = await Promise.all(
        ['Rádio', 'radio', 'RÁDIO', 'Radio', 'rádio'].map((nome) => admin.post('/api/tipos-servico', { nome })),
      );
      expect(respostas.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409, 409, 409, 409]);
      expect(await prisma.tipo_servico.count()).toBe(1);
    });

    it('edita preservando o id e os planos vinculados, ignorando o próprio nome', async () => {
      const tipoId = await criarTipo();
      const planoId = await criarPlano(tipoId);

      const resposta = await admin
        .put(`/api/tipos-servico/${tipoId}`, { nome: 'fibra óptica', descricao: 'FTTH' })
        .expect(200);

      expect(resposta.body.codigo).toBe('MSGS-02');
      const plano = await prisma.plano.findUniqueOrThrow({ where: { id: BigInt(planoId) } });
      expect(plano.tipo_servico_id).toBe(BigInt(tipoId));
      expect((await prisma.tipo_servico.findUniqueOrThrow({ where: { id: BigInt(tipoId) } })).descricao).toBe('FTTH');
    });

    it('recusa renomear para o nome de outro tipo', async () => {
      await criarTipo('Rádio');
      const id = await criarTipo('Fibra');
      await admin.put(`/api/tipos-servico/${id}`, { nome: 'RADIO' }).expect(409);
    });

    it('lista com código, nome, descrição e quantidade de planos; pesquisa por nome ou descrição', async () => {
      const fibra = await criarTipo('Fibra', 'Fibra até a casa');
      await criarTipo('Rádio', 'Enlace sem fio');
      await criarPlano(fibra, 'Fibra 300');
      await criarPlano(fibra, 'Fibra 600');

      const todos = await admin.get('/api/tipos-servico').expect(200);
      expect(todos.body.itens).toEqual([
        { id: fibra, nome: 'Fibra', descricao: 'Fibra até a casa', quantidadePlanos: 2 },
        expect.objectContaining({ nome: 'Rádio', quantidadePlanos: 0 }),
      ]);

      const porDescricao = await admin.get('/api/tipos-servico?busca=sem fio').expect(200);
      expect(porDescricao.body.itens.map((t: { nome: string }) => t.nome)).toEqual(['Rádio']);

      const vazio = await admin.get('/api/tipos-servico?busca=satelite').expect(200);
      expect(vazio.body).toMatchObject({ itens: [], codigo: 'MSGE-27' });
    });
  });

  describe('planos (UC-05)', () => {
    it('cria um tipo e vincula a um plano', async () => {
      const tipoId = await criarTipo();
      const resposta = await admin
        .post('/api/planos', { nome: 'Fibra 500 Mega', descricao: 'Internet residencial', tipoServicoId: tipoId })
        .expect(201);

      const plano = await admin.get(`/api/planos/${resposta.body.id}`).expect(200);
      expect(plano.body).toEqual({
        id: resposta.body.id,
        nome: 'Fibra 500 Mega',
        descricao: 'Internet residencial',
        tipoServico: { id: tipoId, nome: 'Fibra Óptica' },
      });
    });

    it.each([
      ['inexistente', '999999'],
      ['ausente', undefined],
      ['inválido', 'abc'],
    ])('recusa tipo %s com MSGE-12, sem gravar', async (_caso, tipoServicoId) => {
      const resposta = await admin
        .post('/api/planos', { nome: 'Plano X', descricao: 'Descrição', tipoServicoId })
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-12', campo: 'tipoServicoId' });
      expect(await prisma.plano.count()).toBe(0);
    });

    it('informa todos os erros juntos, inclusive tipo inexistente', async () => {
      const resposta = await admin
        .post('/api/planos', { nome: '', descricao: '   ', tipoServicoId: '999999' })
        .expect(400);
      expect(Object.fromEntries(resposta.body.erros.map((e: { campo: string; codigo: string }) => [e.campo, e.codigo]))).toEqual({
        nome: 'MSGE-01',
        descricao: 'MSGE-01',
        tipoServicoId: 'MSGE-12',
      });
      const descricao = resposta.body.erros.find((e: { campo: string }) => e.campo === 'descricao');
      expect(descricao.mensagem).toBe('Preencha o campo obrigatório: descrição.');
    });

    it('recusa nome de plano repetido com outra caixa (MSGE-06)', async () => {
      const tipoId = await criarTipo();
      await criarPlano(tipoId, 'Fibra 500 Mega');
      const resposta = await admin
        .post('/api/planos', { nome: 'FIBRA 500 MEGA', descricao: 'Outra', tipoServicoId: tipoId })
        .expect(409);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-06', campo: 'nome' });
    });

    it('edita nome, descrição e tipo preservando o id; ignora o próprio nome', async () => {
      const fibra = await criarTipo('Fibra');
      const radio = await criarTipo('Rádio');
      const planoId = await criarPlano(fibra, 'Plano Básico');

      await admin
        .put(`/api/planos/${planoId}`, { nome: 'plano básico', descricao: 'Nova descrição', tipoServicoId: radio })
        .expect(200);

      const plano = await prisma.plano.findUniqueOrThrow({ where: { id: BigInt(planoId) } });
      expect(plano).toMatchObject({ nome: 'plano básico', descricao: 'Nova descrição', tipo_servico_id: BigInt(radio) });
    });

    it('edição também recusa tipo inexistente', async () => {
      const tipoId = await criarTipo();
      const planoId = await criarPlano(tipoId);
      await admin
        .put(`/api/planos/${planoId}`, { nome: 'Fibra 500 Mega', descricao: 'x', tipoServicoId: '999999' })
        .expect(400);
      expect((await prisma.plano.findUniqueOrThrow({ where: { id: BigInt(planoId) } })).tipo_servico_id).toBe(BigInt(tipoId));
    });

    it('pesquisa por nome ou descrição e filtra por tipo (UC-07)', async () => {
      const fibra = await criarTipo('Fibra');
      const radio = await criarTipo('Rádio');
      await criarPlano(fibra, 'Fibra 300');
      await admin.post('/api/planos', { nome: 'Rural 10', descricao: 'Para zona rural', tipoServicoId: radio }).expect(201);

      const porTipo = await admin.get(`/api/planos?tipoServicoId=${radio}`).expect(200);
      expect(porTipo.body.itens.map((p: { nome: string }) => p.nome)).toEqual(['Rural 10']);

      const porDescricao = await admin.get('/api/planos?busca=zona rural').expect(200);
      expect(porDescricao.body.itens).toHaveLength(1);

      await admin.get('/api/planos?tipoServicoId=abc').expect(400);
    });
  });

  describe('autorização', () => {
    it.each(['ATENDENTE', 'SUPERVISOR_TECNICO', 'TECNICO', 'GESTOR'] as const)(
      '%s consulta o catálogo, mas não cria nem edita tipos e planos (403 MSGE-07)',
      async (perfil) => {
        const tipoId = await criarTipo();
        const planoId = await criarPlano(tipoId);
        const usuario = await criarFuncionario(app, { perfil });
        const navegador = await navegadorLogado(app, usuario.email, usuario.senha);

        await navegador.get('/api/tipos-servico').expect(200);
        await navegador.get(`/api/planos/${planoId}`).expect(200);
        const criar = await navegador.post('/api/tipos-servico', { nome: 'Satélite' }).expect(403);
        expect(criar.body).toMatchObject({ codigo: 'MSGE-07' });
        await navegador.put(`/api/tipos-servico/${tipoId}`, { nome: 'Alterado' }).expect(403);
        await navegador.post('/api/planos', { nome: 'P', descricao: 'D', tipoServicoId: tipoId }).expect(403);
        await navegador.put(`/api/planos/${planoId}`, { nome: 'Alterado', descricao: 'D', tipoServicoId: tipoId }).expect(403);

        expect(await prisma.tipo_servico.count()).toBe(1);
        expect((await prisma.plano.findUniqueOrThrow({ where: { id: BigInt(planoId) } })).nome).toBe('Fibra 500 Mega');
      },
    );
  });
});
