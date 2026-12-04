import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  Navegador,
  cookieDaResposta,
  criarAppTeste,
  criarFuncionario,
  limparBanco,
  navegadorLogado,
} from './apoio.js';

/** UC-01 / RF-09 / RNF-02: login, senha temporária, sessão de 30 minutos, CSRF e JWT. */
describe('Autenticação e sessões (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await limparBanco(app);
  });

  async function sessaoAtual(funcionarioId: bigint) {
    return prisma.sessao.findFirstOrThrow({
      where: { revogada: false, credencial_acesso: { funcionario_id: funcionarioId } },
    });
  }

  describe('login', () => {
    it('entra com e-mail e senha, devolve o usuário e define cookie HttpOnly sem expor o token', async () => {
      const { email, senha } = await criarFuncionario(app, { perfil: 'ATENDENTE' });
      const navegador = await new Navegador(app).preparar();

      const resposta = await navegador.entrar(email.toUpperCase(), senha).expect(200);

      expect(resposta.body).toEqual({
        usuario: { id: expect.any(String), nome: expect.any(String), perfil: 'ATENDENTE', senhaTemporaria: false },
      });
      const cookie = ([] as string[]).concat(resposta.headers['set-cookie']).find((c) => c.startsWith('sessao_os='));
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(JSON.stringify(resposta.body)).not.toMatch(/eyJ|senha_hash|\$2[aby]\$/);
      await navegador.get('/api/auth/me').expect(200);
    });

    it.each<[string, { email?: string; senha?: string }]>([
      ['senha errada', { senha: 'SenhaErrada#1' }],
      ['e-mail inexistente', { email: 'ninguem@teste.local' }],
    ])('recusa %s com MSGE-21 sem criar sessão', async (_caso, alteracao) => {
      const { email, senha } = await criarFuncionario(app);
      const navegador = await new Navegador(app).preparar();

      const resposta = await navegador.entrar(alteracao.email ?? email, alteracao.senha ?? senha).expect(401);

      expect(resposta.body).toMatchObject({ codigo: 'MSGE-21' });
      expect(await prisma.sessao.count()).toBe(0);
    });

    it('recusa funcionário inativo com a mesma mensagem genérica', async () => {
      const { email, senha } = await criarFuncionario(app, { status: 'INATIVO' });
      const navegador = await new Navegador(app).preparar();
      const resposta = await navegador.entrar(email, senha).expect(401);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-21' });
    });

    it('recusa perfil Outros (sem credencial) com a mesma mensagem genérica', async () => {
      const { email } = await criarFuncionario(app, { perfil: 'OUTROS' });
      const navegador = await new Navegador(app).preparar();
      const resposta = await navegador.entrar(email, 'QualquerSenha1').expect(401);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-21' });
    });

    it('recusa perfil Outros mesmo com credencial mantida e senha correta (MSGE-21)', async () => {
      const { id, email, senha } = await criarFuncionario(app, { perfil: 'ATENDENTE' });
      await prisma.funcionario.update({ where: { id }, data: { perfil: 'OUTROS' } });
      const navegador = await new Navegador(app).preparar();

      const resposta = await navegador.entrar(email, senha).expect(401);

      expect(resposta.body).toMatchObject({ codigo: 'MSGE-21' });
      expect(await prisma.sessao.count()).toBe(0);
    });

    it('exige e-mail e senha preenchidos (400 com lista de erros por campo)', async () => {
      const navegador = await new Navegador(app).preparar();
      const resposta = await navegador.post('/api/auth/login', {}).expect(400);
      expect(resposta.body.erros.map((e: { campo: string }) => e.campo)).toEqual(['email', 'senha']);
    });
  });

  describe('senha temporária (UC-01, FA-01)', () => {
    it('permite /auth/me, mas bloqueia operações de negócio com 403 MSGE-29', async () => {
      const { email, senha } = await criarFuncionario(app, { senhaTemporaria: true });
      const navegador = await navegadorLogado(app, email, senha);

      const eu = await navegador.get('/api/auth/me').expect(200);
      expect(eu.body.usuario.senhaTemporaria).toBe(true);

      const bloqueio = await navegador.get('/api/funcionarios').expect(403);
      expect(bloqueio.body).toMatchObject({ codigo: 'MSGE-29' });
    });

    it.each([
      ['curta', { novaSenha: 'curta1', confirmacao: 'curta1' }, 'MSGE-08', 'novaSenha'],
      ['confirmação diferente', { novaSenha: 'NovaSenha#2026', confirmacao: 'Outra#2026' }, 'MSGE-26', 'confirmacao'],
      ['igual à temporária', { novaSenha: 'Temporaria#1', confirmacao: 'Temporaria#1' }, 'MSGE-25', 'novaSenha'],
    ])('recusa nova senha %s', async (_caso, corpo, codigo, campo) => {
      const { email, senha } = await criarFuncionario(app, { senha: 'Temporaria#1', senhaTemporaria: true });
      const navegador = await navegadorLogado(app, email, senha);

      const resposta = await navegador.post('/api/auth/trocar-senha', corpo).expect(400);

      expect(resposta.body).toMatchObject({ codigo, campo });
      const credencial = await prisma.credencial_acesso.findFirstOrThrow();
      expect(credencial.senha_temporaria).toBe(true);
    });

    it('troca a senha, libera o perfil, gira a sessão e invalida o token anterior', async () => {
      const { id, email, senha } = await criarFuncionario(app, { senhaTemporaria: true });
      const navegador = await navegadorLogado(app, email, senha);
      const sessaoAntiga = await sessaoAtual(id);

      const resposta = await navegador
        .post('/api/auth/trocar-senha', { novaSenha: 'NovaSenha#2026', confirmacao: 'NovaSenha#2026' })
        .expect(200);

      expect(resposta.body).toEqual({ codigo: 'MSGS-09', mensagem: 'Senha alterada com sucesso.' });
      expect(cookieDaResposta(resposta, 'sessao_os')).toBeTruthy();
      expect((await prisma.sessao.findUniqueOrThrow({ where: { id: sessaoAntiga.id } })).revogada).toBe(true);
      const credencial = await prisma.credencial_acesso.findFirstOrThrow();
      expect(credencial.senha_temporaria).toBe(false);
      expect(credencial.senha_hash).toMatch(/^\$2[aby]\$/);

      await navegador.get('/api/funcionarios').expect(200);
      const novoLogin = await new Navegador(app).preparar();
      await novoLogin.entrar(email, 'NovaSenha#2026').expect(200);
      await (await new Navegador(app).preparar()).entrar(email, senha).expect(401);
    });

    it('sair sem trocar mantém a senha temporária no próximo acesso', async () => {
      const { email, senha } = await criarFuncionario(app, { senhaTemporaria: true });
      const navegador = await navegadorLogado(app, email, senha);
      await navegador.post('/api/auth/logout').expect(204);
      await navegador.get('/api/auth/me').expect(401);

      const novo = await navegadorLogado(app, email, senha);
      const eu = await novo.get('/api/auth/me').expect(200);
      expect(eu.body.usuario.senhaTemporaria).toBe(true);
    });
  });

  describe('sessão por inatividade (30 minutos)', () => {
    it('aceita a sessão com 29 minutos sem atividade e renova a última atividade', async () => {
      const { id, email, senha } = await criarFuncionario(app);
      const navegador = await navegadorLogado(app, email, senha);
      const sessao = await sessaoAtual(id);
      await prisma.$executeRaw`UPDATE sessao SET ultima_atividade = now() - interval '29 minutes' WHERE id = ${sessao.id}::uuid`;

      await navegador.get('/api/auth/me').expect(200);

      const renovada = await prisma.sessao.findUniqueOrThrow({ where: { id: sessao.id } });
      expect(Date.now() - renovada.ultima_atividade.getTime()).toBeLessThan(60_000);
    });

    it('encerra a sessão após 30 minutos sem atividade (401 MSGE-28) e a revoga', async () => {
      const { id, email, senha } = await criarFuncionario(app);
      const navegador = await navegadorLogado(app, email, senha);
      const sessao = await sessaoAtual(id);
      await prisma.$executeRaw`UPDATE sessao SET ultima_atividade = now() - interval '31 minutes' WHERE id = ${sessao.id}::uuid`;

      const resposta = await navegador.get('/api/auth/me').expect(401);

      expect(resposta.body).toMatchObject({ codigo: 'MSGE-28' });
      expect((await prisma.sessao.findUniqueOrThrow({ where: { id: sessao.id } })).revogada).toBe(true);
      // A sessão expirada não volta a valer, mesmo que alguém altere a data depois.
      await prisma.$executeRaw`UPDATE sessao SET ultima_atividade = now() WHERE id = ${sessao.id}::uuid`;
      await navegador.get('/api/auth/me').expect(401);
    });

    it('logout revoga a sessão no banco', async () => {
      const { id, email, senha } = await criarFuncionario(app);
      const navegador = await navegadorLogado(app, email, senha);
      const sessao = await sessaoAtual(id);

      await navegador.post('/api/auth/logout').expect(204);

      expect((await prisma.sessao.findUniqueOrThrow({ where: { id: sessao.id } })).revogada).toBe(true);
    });
  });

  describe('JWT e CSRF', () => {
    it('recusa requisição sem cookie de sessão (401)', async () => {
      await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    });

    it('recusa JWT adulterado', async () => {
      const { email, senha } = await criarFuncionario(app);
      const navegador = await navegadorLogado(app, email, senha);
      const resposta = await navegador.get('/api/auth/me');
      expect(resposta.status).toBe(200);

      const sessao = await prisma.sessao.findFirstOrThrow();
      const falso = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from(
        JSON.stringify({ sid: sessao.id }),
      ).toString('base64url')}.assinatura-falsa`;
      await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', `sessao_os=${falso}`).expect(401);
    });

    it('recusa escrita sem o cabeçalho X-XSRF-TOKEN (403), mesmo com sessão válida', async () => {
      const { email, senha } = await criarFuncionario(app);
      const navegador = await navegadorLogado(app, email, senha);

      const resposta = await navegador.agente
        .post('/api/funcionarios')
        .send({ nome: 'X' })
        .expect(403);

      expect(resposta.body).toMatchObject({ codigo: 'MSGE-07' });
    });

    it('perfil sem permissão recebe 403 MSGE-07 em rota de Administrador', async () => {
      const { email, senha } = await criarFuncionario(app, { perfil: 'TECNICO' });
      const navegador = await navegadorLogado(app, email, senha);
      const resposta = await navegador.get('/api/funcionarios').expect(403);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-07' });
    });
  });
});
