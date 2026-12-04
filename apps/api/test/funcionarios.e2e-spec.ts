import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { FuncionariosService } from '../src/funcionarios/funcionarios.service.js';
import {
  Navegador,
  criarAppTeste,
  criarFuncionario,
  limparBanco,
  navegadorLogado,
} from './apoio.js';

/** RF-01 / UC-02 / UC-22, com as revogações de sessão que afetam o UC-01. */
describe('Funcionários (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let admin: Navegador;
  let adminId: bigint;

  const novoAtendente = {
    nome: 'Maria Souza',
    cargo: 'Atendente comercial',
    telefone: '(62) 99876-5432',
    email: 'Maria.Souza@Teste.Local',
    perfil: 'ATENDENTE',
    senhaTemporaria: 'Inicial#2026',
  };

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await limparBanco(app);
    const criado = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
    adminId = criado.id;
    admin = await navegadorLogado(app, criado.email, criado.senha);
  });

  async function cadastrar(corpo: object = novoAtendente): Promise<string> {
    const resposta = await admin.post('/api/funcionarios', corpo).expect(201);
    return resposta.body.id as string;
  }

  describe('cadastrar', () => {
    it('cria funcionário com código gerado, telefone só com dígitos, e-mail normalizado e senha temporária em bcrypt', async () => {
      const resposta = await admin.post('/api/funcionarios', novoAtendente).expect(201);

      expect(resposta.body).toEqual({
        codigo: 'MSGS-01',
        mensagem: 'Cadastro realizado com sucesso.',
        id: expect.stringMatching(/^\d+$/),
      });
      const salvo = await prisma.funcionario.findUniqueOrThrow({
        where: { id: BigInt(resposta.body.id) },
        include: { credencial_acesso: true },
      });
      expect(salvo).toMatchObject({
        codigo_interno: 'FUN-0002',
        telefone: '62998765432',
        email: 'maria.souza@teste.local',
        perfil: 'ATENDENTE',
        status: 'ATIVO',
      });
      expect(salvo.credencial_acesso?.senha_temporaria).toBe(true);
      expect(salvo.credencial_acesso?.senha_hash).toMatch(/^\$2[aby]\$/);
      expect(salvo.credencial_acesso?.senha_hash).not.toContain('Inicial#2026');
    });

    it('o funcionário criado entra com a senha temporária e é obrigado a trocá-la', async () => {
      await cadastrar();
      const atendente = await navegadorLogado(app, 'maria.souza@teste.local', 'Inicial#2026');
      const eu = await atendente.get('/api/auth/me').expect(200);
      expect(eu.body.usuario).toMatchObject({ perfil: 'ATENDENTE', senhaTemporaria: true });
    });

    it('cria Outros sem credencial e sem exigir senha', async () => {
      const id = await cadastrar({ ...novoAtendente, perfil: 'OUTROS', senhaTemporaria: undefined });
      const salvo = await prisma.funcionario.findUniqueOrThrow({
        where: { id: BigInt(id) },
        include: { credencial_acesso: true },
      });
      expect(salvo.credencial_acesso).toBeNull();
    });

    it('valida todos os campos e devolve um erro por campo (FE-01)', async () => {
      const resposta = await admin
        .post('/api/funcionarios', {
          nome: '  ',
          telefone: '99876-5432',
          email: 'invalido',
          perfil: 'ATENDENTE',
          senhaTemporaria: 'curta',
        })
        .expect(400);

      const porCampo = Object.fromEntries(
        resposta.body.erros.map((e: { campo: string; codigo: string }) => [e.campo, e.codigo]),
      );
      expect(porCampo).toEqual({
        nome: 'MSGE-01',
        cargo: 'MSGE-01',
        telefone: 'MSGE-09',
        email: 'MSGE-02',
        senhaTemporaria: 'MSGE-08',
      });
      expect(resposta.body.erros[0].mensagem).toBe('Preencha o campo obrigatório: nome.');
      expect(await prisma.funcionario.count()).toBe(1);
    });

    it('exige senha temporária para perfil com acesso', async () => {
      const resposta = await admin
        .post('/api/funcionarios', { ...novoAtendente, senhaTemporaria: '' })
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-01', campo: 'senhaTemporaria' });
    });

    it('recusa perfil inexistente', async () => {
      const resposta = await admin
        .post('/api/funcionarios', { ...novoAtendente, perfil: 'SUPERUSUARIO' })
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-32', campo: 'perfil' });
    });

    it('recusa e-mail já cadastrado com outra caixa (409 MSGE-03)', async () => {
      await cadastrar();
      const resposta = await admin
        .post('/api/funcionarios', { ...novoAtendente, email: 'MARIA.SOUZA@teste.local' })
        .expect(409);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-03', campo: 'email' });
    });

    it('gera códigos internos únicos em cadastros simultâneos', async () => {
      const respostas = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          admin.post('/api/funcionarios', { ...novoAtendente, email: `paralelo${i}@teste.local` }),
        ),
      );
      expect(respostas.map((r) => r.status)).toEqual(Array(8).fill(201));
      const codigos = (await prisma.funcionario.findMany({ select: { codigo_interno: true } })).map(
        (f) => f.codigo_interno,
      );
      expect(new Set(codigos).size).toBe(9);
    });
  });

  describe('consultar', () => {
    it('pesquisa por nome ou e-mail, filtra perfil e status e nunca devolve senha', async () => {
      await cadastrar();
      await cadastrar({ ...novoAtendente, nome: 'João Técnico', email: 'joao@teste.local', perfil: 'TECNICO' });

      const porNome = await admin.get('/api/funcionarios?busca=maria').expect(200);
      expect(porNome.body.itens.map((f: { nome: string }) => f.nome)).toEqual(['Maria Souza']);

      const porPerfil = await admin.get('/api/funcionarios?perfil=TECNICO&status=ATIVO').expect(200);
      expect(porPerfil.body.itens).toHaveLength(1);
      expect(porPerfil.body.itens[0]).toMatchObject({ email: 'joao@teste.local', possuiAcesso: true });
      expect(JSON.stringify(porPerfil.body)).not.toMatch(/hash|\$2[aby]\$|Inicial#2026/);
    });

    it('lista vazia devolve 200 com MSGE-27', async () => {
      const resposta = await admin.get('/api/funcionarios?busca=inexistente').expect(200);
      expect(resposta.body).toEqual({
        itens: [],
        codigo: 'MSGE-27',
        mensagem: 'Nenhum registro encontrado para os filtros informados.',
      });
    });

    it('registro inexistente ou id inválido devolve 404 MSGE-42', async () => {
      await admin.get('/api/funcionarios/999999').expect(404);
      const resposta = await admin.get('/api/funcionarios/abc').expect(404);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-42' });
    });
  });

  describe('editar', () => {
    it('altera dados preservando o código interno, desconsiderando o próprio e-mail na duplicidade', async () => {
      const id = await cadastrar();
      const antes = await prisma.funcionario.findUniqueOrThrow({ where: { id: BigInt(id) } });

      const resposta = await admin
        .put(`/api/funcionarios/${id}`, { ...novoAtendente, cargo: 'Coordenadora', senhaTemporaria: undefined })
        .expect(200);

      expect(resposta.body).toEqual({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
      const depois = await prisma.funcionario.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(depois).toMatchObject({ cargo: 'Coordenadora', codigo_interno: antes.codigo_interno });
    });

    it('nova senha definida pelo Administrador é temporária e derruba as sessões atuais', async () => {
      const id = await cadastrar();
      const atendente = await navegadorLogado(app, 'maria.souza@teste.local', 'Inicial#2026');
      await atendente.post('/api/auth/trocar-senha', { novaSenha: 'Definitiva#1', confirmacao: 'Definitiva#1' }).expect(200);
      await atendente.get('/api/auth/me').expect(200);

      await admin.put(`/api/funcionarios/${id}`, { ...novoAtendente, senhaTemporaria: 'Redefinida#1' }).expect(200);

      await atendente.get('/api/auth/me').expect(401);
      const novo = await navegadorLogado(app, 'maria.souza@teste.local', 'Redefinida#1');
      const eu = await novo.get('/api/auth/me').expect(200);
      expect(eu.body.usuario.senhaTemporaria).toBe(true);
    });

    it('mudar para Outros mantém a credencial, revoga a sessão e recusa novo login (decisão do responsável)', async () => {
      const id = await cadastrar();
      const atendente = await navegadorLogado(app, 'maria.souza@teste.local', 'Inicial#2026');

      await admin.put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'OUTROS', senhaTemporaria: undefined }).expect(200);

      // Revogada na mesma transação, antes de qualquer nova requisição.
      expect(
        await prisma.sessao.count({ where: { revogada: false, credencial_acesso: { funcionario_id: BigInt(id) } } }),
      ).toBe(0);
      expect(await prisma.credencial_acesso.count({ where: { funcionario_id: BigInt(id) } })).toBe(1);
      await atendente.get('/api/auth/me').expect(401);
      const login = await (await new Navegador(app).preparar()).entrar('maria.souza@teste.local', 'Inicial#2026');
      expect(login.status).toBe(401);
      expect(login.body).toMatchObject({ codigo: 'MSGE-21' });

      const obtido = await admin.get(`/api/funcionarios/${id}`).expect(200);
      expect(obtido.body).toMatchObject({ perfil: 'OUTROS', possuiAcesso: false });
    });

    it('ao voltar de Outros com a credencial mantida, exige nova senha temporária e a antiga deixa de valer', async () => {
      const id = await cadastrar();
      await admin.put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'OUTROS', senhaTemporaria: undefined }).expect(200);

      const semSenha = await admin
        .put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'ATENDENTE', senhaTemporaria: undefined })
        .expect(400);
      expect(semSenha.body).toMatchObject({ codigo: 'MSGE-01', campo: 'senhaTemporaria' });
      expect((await prisma.funcionario.findUniqueOrThrow({ where: { id: BigInt(id) } })).perfil).toBe('OUTROS');

      await admin.put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'ATENDENTE', senhaTemporaria: 'Retorno#2026' }).expect(200);
      expect((await (await new Navegador(app).preparar()).entrar('maria.souza@teste.local', 'Inicial#2026')).status).toBe(401);
      const novo = await navegadorLogado(app, 'maria.souza@teste.local', 'Retorno#2026');
      expect((await novo.get('/api/auth/me')).body.usuario.senhaTemporaria).toBe(true);
    });

    it('sair de Outros para perfil com acesso exige senha temporária', async () => {
      const id = await cadastrar({ ...novoAtendente, perfil: 'OUTROS', senhaTemporaria: undefined });

      const semSenha = await admin
        .put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'TECNICO', senhaTemporaria: undefined })
        .expect(400);
      expect(semSenha.body).toMatchObject({ codigo: 'MSGE-01', campo: 'senhaTemporaria' });

      await admin.put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'TECNICO' }).expect(200);
      await navegadorLogado(app, 'maria.souza@teste.local', 'Inicial#2026');
    });

    it.each(['OUTROS', 'ATENDENTE', 'GESTOR'])(
      'impede o Administrador de mudar o próprio perfil para %s (409 MSGE-33, sem alterar dados)',
      async (perfil) => {
        const proprio = await prisma.funcionario.findUniqueOrThrow({ where: { id: adminId } });
        const resposta = await admin
          .put(`/api/funcionarios/${adminId}`, { ...novoAtendente, email: proprio.email, perfil })
          .expect(409);
        expect(resposta.body).toMatchObject({
          codigo: 'MSGE-33',
          campo: 'perfil',
          mensagem: 'Você não pode alterar o seu próprio perfil de acesso.',
        });
        const depois = await prisma.funcionario.findUniqueOrThrow({ where: { id: adminId } });
        expect(depois).toMatchObject({ perfil: 'ADMINISTRADOR', nome: proprio.nome });
      },
    );

    it('o Administrador edita os próprios dados mantendo o perfil', async () => {
      const proprio = await prisma.funcionario.findUniqueOrThrow({ where: { id: adminId } });
      await admin
        .put(`/api/funcionarios/${adminId}`, {
          nome: 'Nome Atualizado',
          cargo: 'Coordenador',
          telefone: proprio.telefone,
          email: proprio.email,
          perfil: 'ADMINISTRADOR',
        })
        .expect(200);
      expect(await prisma.funcionario.findUniqueOrThrow({ where: { id: adminId } })).toMatchObject({
        nome: 'Nome Atualizado',
        perfil: 'ADMINISTRADOR',
      });
    });

    describe('Administrador único (decisão do responsável)', () => {
      it('recusa cadastrar um segundo Administrador (409 MSGE-34)', async () => {
        const resposta = await admin
          .post('/api/funcionarios', { ...novoAtendente, perfil: 'ADMINISTRADOR' })
          .expect(409);
        expect(resposta.body).toMatchObject({
          codigo: 'MSGE-34',
          campo: 'perfil',
          mensagem: 'Já existe um Administrador cadastrado. O sistema admite somente um.',
        });
        expect(await prisma.funcionario.count({ where: { perfil: 'ADMINISTRADOR' } })).toBe(1);
      });

      it('recusa promover outro funcionário a Administrador (409 MSGE-34), sem alterar o perfil', async () => {
        const id = await cadastrar();
        await admin
          .put(`/api/funcionarios/${id}`, { ...novoAtendente, perfil: 'ADMINISTRADOR', senhaTemporaria: undefined })
          .expect(409);
        expect((await prisma.funcionario.findUniqueOrThrow({ where: { id: BigInt(id) } })).perfil).toBe('ATENDENTE');
      });

      it('o banco também barra um segundo Administrador, mesmo inativo (migração 0006)', async () => {
        await expect(criarFuncionario(app, { perfil: 'ADMINISTRADOR', status: 'INATIVO' })).rejects.toThrow(
          /uq_funcionario_administrador_unico|Unique constraint/,
        );
      });
    });

    it('recusa e-mail de outro funcionário', async () => {
      await cadastrar();
      const id = await cadastrar({ ...novoAtendente, email: 'outra@teste.local' });
      await admin
        .put(`/api/funcionarios/${id}`, { ...novoAtendente, email: 'maria.souza@teste.local', senhaTemporaria: undefined })
        .expect(409);
    });
  });

  describe('inativar e reativar (FA-02)', () => {
    it('inativa sem excluir, revoga a sessão e impede novo login; reativar devolve o acesso', async () => {
      const id = await cadastrar();
      const atendente = await navegadorLogado(app, 'maria.souza@teste.local', 'Inicial#2026');

      const inativar = await admin.patch(`/api/funcionarios/${id}/status`, { status: 'INATIVO' }).expect(200);
      expect(inativar.body).toEqual({ codigo: 'MSGS-03', mensagem: 'Registro inativado com sucesso.' });
      // A inativação revoga as sessões na mesma transação, antes de qualquer nova requisição.
      expect(
        await prisma.sessao.count({ where: { revogada: false, credencial_acesso: { funcionario_id: BigInt(id) } } }),
      ).toBe(0);
      await atendente.get('/api/auth/me').expect(401);
      expect(await prisma.funcionario.count({ where: { id: BigInt(id) } })).toBe(1);
      expect((await (await new Navegador(app).preparar()).entrar('maria.souza@teste.local', 'Inicial#2026')).status).toBe(401);

      const reativar = await admin.patch(`/api/funcionarios/${id}/status`, { status: 'ATIVO' }).expect(200);
      expect(reativar.body.codigo).toBe('MSGS-04');
      // A sessão revogada na inativação não volta a valer com a reativação.
      await atendente.get('/api/auth/me').expect(401);
      await navegadorLogado(app, 'maria.souza@teste.local', 'Inicial#2026');
    });

    it('bloqueia a autoinativação com MSGE-13', async () => {
      const resposta = await admin.patch(`/api/funcionarios/${adminId}/status`, { status: 'INATIVO' }).expect(409);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-13' });
      expect((await prisma.funcionario.findUniqueOrThrow({ where: { id: adminId } })).status).toBe('ATIVO');
    });

    it('reativar um funcionário Outros não concede acesso', async () => {
      const id = await cadastrar({ ...novoAtendente, perfil: 'OUTROS', senhaTemporaria: undefined });
      await admin.patch(`/api/funcionarios/${id}/status`, { status: 'INATIVO' }).expect(200);
      await admin.patch(`/api/funcionarios/${id}/status`, { status: 'ATIVO' }).expect(200);
      const obtido = await admin.get(`/api/funcionarios/${id}`).expect(200);
      expect(obtido.body).toMatchObject({ status: 'ATIVO', possuiAcesso: false, senhaTemporaria: null });
    });
  });

  describe('autorização', () => {
    it.each(['ATENDENTE', 'SUPERVISOR_TECNICO', 'TECNICO', 'GESTOR'] as const)(
      '%s não lista, cria, edita nem inativa funcionários (403 MSGE-07, sem alterar dados)',
      async (perfil) => {
        const alvo = await cadastrar();
        const outro = await criarFuncionario(app, { perfil });
        const navegador = await navegadorLogado(app, outro.email, outro.senha);

        await navegador.get('/api/funcionarios').expect(403);
        await navegador.get(`/api/funcionarios/${alvo}`).expect(403);
        await navegador.post('/api/funcionarios', { ...novoAtendente, email: 'x@teste.local' }).expect(403);
        await navegador.put(`/api/funcionarios/${alvo}`, { ...novoAtendente, cargo: 'Hack' }).expect(403);
        await navegador.patch(`/api/funcionarios/${alvo}/status`, { status: 'INATIVO' }).expect(403);
        await navegador.get('/api/permissoes').expect(403);

        expect(await prisma.funcionario.findUniqueOrThrow({ where: { id: BigInt(alvo) } })).toMatchObject({
          cargo: novoAtendente.cargo,
          status: 'ATIVO',
        });
        expect(await prisma.funcionario.count({ where: { email: 'x@teste.local' } })).toBe(0);
      },
    );
  });

  describe('consultar permissões (UC-22)', () => {
    it('apresenta a matriz dos seis perfis e a equipe, sem dados de credencial', async () => {
      await cadastrar({ ...novoAtendente, perfil: 'OUTROS', senhaTemporaria: undefined });
      const resposta = await admin.get('/api/permissoes').expect(200);

      expect(resposta.body.perfis.map((p: { perfil: string }) => p.perfil)).toEqual([
        'ADMINISTRADOR',
        'ATENDENTE',
        'SUPERVISOR_TECNICO',
        'TECNICO',
        'GESTOR',
        'OUTROS',
      ]);
      expect(resposta.body.equipe).toContainEqual(
        expect.objectContaining({ nome: 'Maria Souza', perfil: 'OUTROS', possuiAcesso: false }),
      );
      expect(Object.keys(resposta.body.equipe[0]).sort()).toEqual(['id', 'nome', 'perfil', 'possuiAcesso', 'status']);
    });
  });

  describe('administrador inicial', () => {
    it('cria o primeiro Administrador com senha temporária aleatória e recusa um segundo', async () => {
      await limparBanco(app);
      const servico = app.get(FuncionariosService);

      const criado = await servico.criarAdministradorInicial({
        nome: 'Admin Inicial',
        email: 'admin@teste.local',
        telefone: '62988887777',
        cargo: 'Administrador',
      });

      expect(criado).toMatchObject({ codigoInterno: 'FUN-0001', email: 'admin@teste.local' });
      expect(criado.senhaTemporaria.length).toBeGreaterThanOrEqual(16);
      const navegador = await navegadorLogado(app, 'admin@teste.local', criado.senhaTemporaria);
      expect((await navegador.get('/api/auth/me')).body.usuario).toMatchObject({
        perfil: 'ADMINISTRADOR',
        senhaTemporaria: true,
      });

      await expect(
        servico.criarAdministradorInicial({
          nome: 'Segundo',
          email: 'admin2@teste.local',
          telefone: '62988887777',
          cargo: 'Administrador',
        }),
      ).rejects.toThrow(/Já existe um Administrador cadastrado/);
    });
  });

  describe('redefinição da senha do Administrador (linha de comando)', () => {
    it('gera senha temporária nova, invalida a antiga, derruba a sessão aberta e exige troca no acesso', async () => {
      await limparBanco(app);
      const admin = await criarFuncionario(app, { perfil: 'ADMINISTRADOR', email: 'admin@teste.local' });
      const sessaoAntiga = await navegadorLogado(app, admin.email, admin.senha);
      await sessaoAntiga.get('/api/auth/me').expect(200);

      const redefinido = await app.get(FuncionariosService).redefinirSenhaAdministrador();

      expect(redefinido).toMatchObject({ email: 'admin@teste.local', codigoInterno: expect.stringMatching(/^FUN-\d{4}$/) });
      expect(redefinido.senhaTemporaria.length).toBeGreaterThanOrEqual(16);
      expect(redefinido.senhaTemporaria).not.toBe(admin.senha);
      await sessaoAntiga.get('/api/auth/me').expect(401); // sessão aberta encerrada
      await (await new Navegador(app).preparar()).entrar(admin.email, admin.senha).expect(401); // senha antiga não vale

      const novo = await navegadorLogado(app, admin.email, redefinido.senhaTemporaria);
      expect((await novo.get('/api/auth/me')).body.usuario).toMatchObject({ perfil: 'ADMINISTRADOR', senhaTemporaria: true });
      await novo.get('/api/funcionarios').expect(403); // troca obrigatória antes de operar (MSGE-29)
    });

    it('sem Administrador cadastrado, recusa e orienta o script de criação', async () => {
      await limparBanco(app);
      await expect(app.get(FuncionariosService).redefinirSenhaAdministrador()).rejects.toThrow(/criar-administrador/);
    });

    it('não altera a senha de nenhum outro funcionário', async () => {
      await limparBanco(app);
      await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
      const atendente = await criarFuncionario(app, { perfil: 'ATENDENTE' });
      await app.get(FuncionariosService).redefinirSenhaAdministrador();
      await navegadorLogado(app, atendente.email, atendente.senha); // continua entrando com a mesma senha
    });
  });
});
