import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { hojeNoFuso } from '../src/common/datas.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** RF-02: UC-03 (manter clientes) e UC-04 (consultar clientes). */
describe('Clientes PF/PJ (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let atendente: Navegador;

  const pessoaFisica = {
    tipoPessoa: 'PF',
    nomeOuRazaoSocial: 'José da Silva',
    cpfOuCnpj: '529.982.247-25',
    nascimento: '1990-05-20',
    telefone: '(62) 3353-1234',
    email: 'Jose.Silva@Exemplo.com',
    endereco: 'Rua 10, nº 200, Centro',
    cidade: 'Goianésia',
    uf: 'go',
  };

  const pessoaJuridica = {
    tipoPessoa: 'PJ',
    nomeOuRazaoSocial: 'Mercado Bom Preço Ltda',
    cpfOuCnpj: '11.222.333/0001-81',
    telefone: '62988887777',
    email: 'contato@bompreco.com',
    endereco: 'Av. Brasil, 1500',
    cidade: 'Goianésia',
    uf: 'GO',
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
    const usuario = await criarFuncionario(app, { perfil: 'ATENDENTE' });
    atendente = await navegadorLogado(app, usuario.email, usuario.senha);
  });

  async function cadastrar(corpo: object = pessoaFisica): Promise<string> {
    const resposta = await atendente.post('/api/clientes', corpo);
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
    return resposta.body.id as string;
  }

  function codigosPorCampo(corpo: { erros: { campo: string; codigo: string }[] }) {
    return Object.fromEntries(corpo.erros.map((e) => [e.campo, e.codigo]));
  }

  describe('cadastrar (UC-03)', () => {
    it('cadastra PF gravando só dígitos, e-mail em minúsculas, UF em maiúsculas e nascimento sem mudar de dia', async () => {
      const resposta = await atendente.post('/api/clientes', pessoaFisica).expect(201);
      expect(resposta.body).toEqual({ codigo: 'MSGS-01', mensagem: 'Cadastro realizado com sucesso.', id: expect.any(String) });

      const salvo = await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(resposta.body.id) } });
      expect(salvo).toMatchObject({
        tipo_pessoa: 'PF',
        cpf_ou_cnpj: '52998224725',
        telefone: '6233531234',
        email: 'jose.silva@exemplo.com',
        uf: 'GO',
        status: 'ATIVO',
      });
      const obtido = await atendente.get(`/api/clientes/${resposta.body.id}`).expect(200);
      expect(obtido.body.nascimento).toBe('1990-05-20');
    });

    it('cadastra PJ com CNPJ e sem nascimento, mesmo que um seja enviado', async () => {
      const id = await cadastrar({ ...pessoaJuridica, nascimento: '2000-01-01' });
      const salvo = await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(salvo).toMatchObject({ tipo_pessoa: 'PJ', cpf_ou_cnpj: '11222333000181', nascimento: null });
    });

    it('cadastra PJ com CNPJ alfanumérico, gravando em maiúsculas sem máscara', async () => {
      const id = await cadastrar({ ...pessoaJuridica, cpfOuCnpj: '12.abc.345/01de-35' });
      const salvo = await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(salvo.cpf_ou_cnpj).toBe('12ABC34501DE35');

      // O mesmo CNPJ digitado de outra forma é duplicado.
      const repetido = await atendente
        .post('/api/clientes', { ...pessoaJuridica, cpfOuCnpj: '12ABC34501DE35', email: 'outra@empresa.com' })
        .expect(409);
      expect(repetido.body).toMatchObject({ codigo: 'MSGE-05' });
    });

    it.each([
      ['CNPJ alfanumérico com dígito verificador errado', { ...pessoaJuridica, cpfOuCnpj: '12ABC34501DE36' }],
      ['CPF com letras', { ...pessoaFisica, cpfOuCnpj: '529982247A5' }],
    ])('recusa %s (MSGE-04)', async (_caso, corpo) => {
      const resposta = await atendente.post('/api/clientes', corpo).expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-04', campo: 'cpfOuCnpj' });
    });

    it('o banco aceita CNPJ alfanumérico e continua recusando CPF com letras (migração 0004)', async () => {
      await prisma.$executeRaw`
        INSERT INTO cliente (tipo_pessoa, nome_ou_razao_social, cpf_ou_cnpj, telefone, email, endereco, cidade, uf)
        VALUES ('PJ', 'Direto no banco', '12ABC34501DE35', '62999990000', 'banco@teste.local', 'Rua', 'Cidade', 'GO')`;
      await expect(
        prisma.$executeRaw`
          INSERT INTO cliente (tipo_pessoa, nome_ou_razao_social, cpf_ou_cnpj, nascimento, telefone, email, endereco, cidade, uf)
          VALUES ('PF', 'CPF inválido', '529982247A5', '1990-01-01', '62999990000', 'pf@teste.local', 'Rua', 'Cidade', 'GO')`,
      ).rejects.toThrow(/ck_cliente_pf_pj/);
    });

    it('devolve todos os erros de uma vez, cada um no seu campo (FE-01)', async () => {
      const resposta = await atendente
        .post('/api/clientes', {
          tipoPessoa: 'PF',
          nomeOuRazaoSocial: '',
          cpfOuCnpj: '111.111.111-11',
          nascimento: '2026-02-30',
          telefone: '3353-1234',
          email: 'sem-arroba',
          endereco: '',
          cidade: 'Goianésia',
          uf: 'XX',
        })
        .expect(400);

      expect(codigosPorCampo(resposta.body)).toEqual({
        nomeOuRazaoSocial: 'MSGE-01',
        cpfOuCnpj: 'MSGE-04',
        nascimento: 'MSGE-22',
        telefone: 'MSGE-09',
        email: 'MSGE-02',
        endereco: 'MSGE-01',
        uf: 'MSGE-32',
      });
      expect(await prisma.cliente.count()).toBe(0);
    });

    it('exige o tipo de pessoa', async () => {
      const resposta = await atendente.post('/api/clientes', { ...pessoaFisica, tipoPessoa: undefined }).expect(400);
      expect(codigosPorCampo(resposta.body)).toMatchObject({ tipoPessoa: 'MSGE-01' });
    });

    it.each([
      ['PF com CNPJ', { ...pessoaFisica, cpfOuCnpj: '11222333000181' }],
      ['PJ com CPF', { ...pessoaJuridica, cpfOuCnpj: '52998224725' }],
      ['CPF com dígito verificador errado', { ...pessoaFisica, cpfOuCnpj: '52998224726' }],
      ['CNPJ com dígito verificador errado', { ...pessoaJuridica, cpfOuCnpj: '11222333000182' }],
    ])('recusa documento inválido para o tipo: %s (MSGE-04)', async (_caso, corpo) => {
      const resposta = await atendente.post('/api/clientes', corpo).expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-04', campo: 'cpfOuCnpj' });
    });

    it('PF: nascimento ausente ou futuro é recusado com MSGE-22; hoje é aceito', async () => {
      const amanha = new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);
      for (const nascimento of [undefined, '', amanha, '1899-12-31']) {
        const resposta = await atendente.post('/api/clientes', { ...pessoaFisica, nascimento }).expect(400);
        expect(resposta.body, String(nascimento)).toMatchObject({ codigo: 'MSGE-22', campo: 'nascimento' });
      }
      await cadastrar({ ...pessoaFisica, nascimento: hojeNoFuso() });
    });

    it('recusa documento já cadastrado, mesmo digitado com outra máscara (409 MSGE-05)', async () => {
      await cadastrar();
      const resposta = await atendente
        .post('/api/clientes', { ...pessoaFisica, cpfOuCnpj: '52998224725', email: 'outro@exemplo.com' })
        .expect(409);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-05', campo: 'cpfOuCnpj' });
      expect(await prisma.cliente.count()).toBe(1);
    });

    it('recusa e-mail já cadastrado com outra caixa (409 MSGE-03)', async () => {
      await cadastrar();
      const resposta = await atendente
        .post('/api/clientes', { ...pessoaJuridica, email: 'JOSE.SILVA@exemplo.com' })
        .expect(409);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-03', campo: 'email' });
    });

    it('informa documento e e-mail duplicados juntos', async () => {
      await cadastrar();
      const resposta = await atendente.post('/api/clientes', pessoaFisica).expect(409);
      expect(codigosPorCampo(resposta.body)).toEqual({ cpfOuCnpj: 'MSGE-05', email: 'MSGE-03' });
    });

    it('cadastros simultâneos do mesmo documento gravam um só cliente', async () => {
      const respostas = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          atendente.post('/api/clientes', { ...pessoaFisica, email: `simultaneo${i}@exemplo.com` }),
        ),
      );
      const status = respostas.map((r) => r.status).sort((a, b) => a - b);
      expect(status).toEqual([201, 409, 409, 409, 409]);
      for (const r of respostas.filter((r) => r.status === 409)) {
        expect(r.body).toMatchObject({ codigo: 'MSGE-05' });
      }
      expect(await prisma.cliente.count()).toBe(1);
    });
  });

  describe('editar (UC-03, FA-01)', () => {
    it('altera dados preservando o id e ignorando o próprio documento e e-mail na duplicidade', async () => {
      const id = await cadastrar();
      const resposta = await atendente
        .put(`/api/clientes/${id}`, { ...pessoaFisica, endereco: 'Rua Nova, 50' })
        .expect(200);

      expect(resposta.body).toEqual({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
      const salvo = await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(salvo).toMatchObject({ endereco: 'Rua Nova, 50', cpf_ou_cnpj: '52998224725' });
      expect(await prisma.cliente.count()).toBe(1);
    });

    it('recusa documento de outro cliente', async () => {
      await cadastrar();
      const id = await cadastrar(pessoaJuridica);
      await atendente
        .put(`/api/clientes/${id}`, { ...pessoaFisica, email: 'contato@bompreco.com' })
        .expect(409);
      expect((await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } })).tipo_pessoa).toBe('PJ');
    });

    it('trocar PF para PJ retira o nascimento', async () => {
      const id = await cadastrar();
      await atendente
        .put(`/api/clientes/${id}`, { ...pessoaJuridica, email: pessoaFisica.email })
        .expect(200);
      const salvo = await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(salvo).toMatchObject({ tipo_pessoa: 'PJ', nascimento: null });
    });

    it('cliente inexistente ou id inválido responde 404 MSGE-42', async () => {
      await atendente.put('/api/clientes/999999', pessoaFisica).expect(404);
      const resposta = await atendente.get('/api/clientes/abc').expect(404);
      expect(resposta.body).toMatchObject({
        codigo: 'MSGE-42',
        mensagem: 'Registro não encontrado. Volte à lista e consulte novamente.',
      });
    });
  });

  describe('inativar e reativar (UC-03, FA-02)', () => {
    it('inativa sem excluir e sem alterar as contratações; reativa em seguida', async () => {
      const id = await cadastrar();
      const tipo = await prisma.tipo_servico.create({ data: { nome: 'Fibra' } });
      const plano = await prisma.plano.create({ data: { nome: 'Plano 1', descricao: 'Plano', tipo_servico_id: tipo.id } });
      const contratacao = await prisma.servico_contratado.create({
        data: { cliente_id: BigInt(id), plano_id: plano.id, endereco_instalacao: 'Rua 10' },
      });

      const inativar = await atendente.patch(`/api/clientes/${id}/status`, { status: 'INATIVO' }).expect(200);
      expect(inativar.body).toEqual({ codigo: 'MSGS-03', mensagem: 'Registro inativado com sucesso.' });
      expect((await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } })).status).toBe('INATIVO');
      expect((await prisma.servico_contratado.findUniqueOrThrow({ where: { id: contratacao.id } })).status).toBe('ATIVO');

      const reativar = await atendente.patch(`/api/clientes/${id}/status`, { status: 'ATIVO' }).expect(200);
      expect(reativar.body.codigo).toBe('MSGS-04');
    });

    it('recusa status inválido', async () => {
      const id = await cadastrar();
      const resposta = await atendente.patch(`/api/clientes/${id}/status`, { status: 'EXCLUIDO' }).expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-32', campo: 'status' });
    });
  });

  describe('consultar (UC-04)', () => {
    it('pesquisa por nome ou e-mail e filtra por status', async () => {
      await cadastrar();
      const idPj = await cadastrar(pessoaJuridica);
      await atendente.patch(`/api/clientes/${idPj}/status`, { status: 'INATIVO' }).expect(200);

      const porNome = await atendente.get('/api/clientes?busca=josé').expect(200);
      expect(porNome.body.itens.map((c: { nomeOuRazaoSocial: string }) => c.nomeOuRazaoSocial)).toEqual(['José da Silva']);

      const porEmail = await atendente.get('/api/clientes?busca=bompreco').expect(200);
      expect(porEmail.body.itens).toHaveLength(1);

      const inativos = await atendente.get('/api/clientes?status=INATIVO').expect(200);
      expect(inativos.body.itens.map((c: { id: string }) => c.id)).toEqual([idPj]);
    });

    it('sem resultado devolve lista vazia com MSGE-27', async () => {
      const resposta = await atendente.get('/api/clientes?busca=ninguem').expect(200);
      expect(resposta.body).toMatchObject({ itens: [], codigo: 'MSGE-27' });
    });
  });

  describe('autorização', () => {
    it('Supervisor técnico cadastra, edita e inativa clientes (decisão do responsável)', async () => {
      const usuario = await criarFuncionario(app, { perfil: 'SUPERVISOR_TECNICO' });
      const supervisor = await navegadorLogado(app, usuario.email, usuario.senha);
      const id = (await supervisor.post('/api/clientes', pessoaJuridica).expect(201)).body.id as string;
      await supervisor.put(`/api/clientes/${id}`, { ...pessoaJuridica, endereco: 'Rua Nova, 9' }).expect(200);
      await supervisor.patch(`/api/clientes/${id}/status`, { status: 'INATIVO' }).expect(200);
      expect(await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } })).toMatchObject({ endereco: 'Rua Nova, 9', status: 'INATIVO' });
    });

    it.each(['GESTOR'] as const)(
      '%s consulta clientes, mas não cadastra, edita nem inativa (403 MSGE-07, sem alterar dados)',
      async (perfil) => {
        const id = await cadastrar();
        const outro = await criarFuncionario(app, { perfil });
        const navegador = await navegadorLogado(app, outro.email, outro.senha);

        await navegador.get('/api/clientes').expect(200);
        await navegador.get(`/api/clientes/${id}`).expect(200);
        const criar = await navegador.post('/api/clientes', pessoaJuridica).expect(403);
        expect(criar.body).toMatchObject({ codigo: 'MSGE-07' });
        await navegador.put(`/api/clientes/${id}`, { ...pessoaFisica, endereco: 'Alterado' }).expect(403);
        await navegador.patch(`/api/clientes/${id}/status`, { status: 'INATIVO' }).expect(403);

        const salvo = await prisma.cliente.findUniqueOrThrow({ where: { id: BigInt(id) } });
        expect(salvo).toMatchObject({ endereco: pessoaFisica.endereco, status: 'ATIVO' });
        expect(await prisma.cliente.count()).toBe(1);
      },
    );

    it('Técnico não faz consulta geral de clientes, nem por id conhecido', async () => {
      const id = await cadastrar();
      const tecnico = await criarFuncionario(app, { perfil: 'TECNICO' });
      const navegador = await navegadorLogado(app, tecnico.email, tecnico.senha);

      await navegador.get('/api/clientes').expect(403);
      await navegador.get(`/api/clientes/${id}`).expect(403);
    });

    it('Administrador também mantém clientes', async () => {
      const admin = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
      const navegador = await navegadorLogado(app, admin.email, admin.senha);
      await navegador.post('/api/clientes', pessoaFisica).expect(201);
    });
  });
});
