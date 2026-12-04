import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** RF-07: UC-08 (manter) e UC-09 (consultar) serviços contratados. */
describe('Serviços contratados (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let atendente: Navegador;
  let clienteId: string;
  let outroClienteId: string;
  let planoId: string;
  let outroPlanoId: string;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  /**
   * Prepara os dados pelos módulos reais (integração): cliente pela API de
   * clientes, tipo e plano pela API do catálogo.
   */
  beforeEach(async () => {
    await limparBanco(app);
    const usuario = await criarFuncionario(app, { perfil: 'ATENDENTE' });
    atendente = await navegadorLogado(app, usuario.email, usuario.senha);
    const adminUsuario = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
    const admin = await navegadorLogado(app, adminUsuario.email, adminUsuario.senha);

    const cliente = (dados: object) =>
      atendente.post('/api/clientes', {
        tipoPessoa: 'PF',
        nascimento: '1990-01-01',
        telefone: '62999990000',
        endereco: 'Rua Cadastral, 1',
        cidade: 'Goianésia',
        uf: 'GO',
        ...dados,
      });
    clienteId = (await cliente({ nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', email: 'jose@exemplo.com' })).body.id;
    outroClienteId = (await cliente({ nomeOuRazaoSocial: 'Maria Souza', cpfOuCnpj: '11144477735', email: 'maria@exemplo.com' })).body.id;

    const tipo = (await admin.post('/api/tipos-servico', { nome: 'Fibra Óptica' })).body.id;
    planoId = (await admin.post('/api/planos', { nome: 'Fibra 300', descricao: 'Residencial', tipoServicoId: tipo })).body.id;
    outroPlanoId = (await admin.post('/api/planos', { nome: 'Fibra 600', descricao: 'Residencial', tipoServicoId: tipo })).body.id;
  });

  async function contratar(corpo: object = {}): Promise<string> {
    const resposta = await atendente.post('/api/servicos-contratados', {
      clienteId,
      planoId,
      enderecoInstalacao: 'Rua da Instalação, 10',
      ...corpo,
    });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
    return resposta.body.id as string;
  }

  /** Simula uma OS aberta para a contratação (o módulo de OS chega na Etapa 6). */
  async function abrirOsDireto(contratacaoId: string, numero = 'OS-2026-0001'): Promise<void> {
    await prisma.ordem_servico.create({
      data: {
        numero,
        cliente_id: BigInt(clienteId),
        servico_contratado_id: BigInt(contratacaoId),
        servico_solicitado: 'Instalação',
        descricao: 'OS de teste',
        endereco_atendimento: 'Rua da Instalação, 10',
      },
    });
  }

  describe('cadastrar (UC-08)', () => {
    it('vincula cliente, plano e endereço próprio; o tipo vem do plano', async () => {
      const resposta = await atendente
        .post('/api/servicos-contratados', { clienteId, planoId, enderecoInstalacao: '  Rua da Instalação, 10  ' })
        .expect(201);
      expect(resposta.body).toEqual({ codigo: 'MSGS-01', mensagem: 'Cadastro realizado com sucesso.', id: expect.any(String) });

      const obtida = await atendente.get(`/api/servicos-contratados/${resposta.body.id}`).expect(200);
      expect(obtida.body).toEqual({
        id: resposta.body.id,
        cliente: { id: clienteId, nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', status: 'ATIVO' },
        plano: { id: planoId, nome: 'Fibra 300' },
        tipoServico: { id: expect.any(String), nome: 'Fibra Óptica' },
        enderecoInstalacao: 'Rua da Instalação, 10',
        status: 'ATIVO',
        possuiOrdensServico: false,
      });
    });

    it('permite várias contratações do mesmo cliente, inclusive do mesmo plano, cada uma com seu endereço (VA-01)', async () => {
      await contratar({ enderecoInstalacao: 'Casa' });
      await contratar({ enderecoInstalacao: 'Loja' });
      await contratar({ planoId: outroPlanoId, enderecoInstalacao: 'Sítio' });
      expect(await prisma.servico_contratado.count({ where: { cliente_id: BigInt(clienteId) } })).toBe(3);
    });

    it.each([
      ['cliente inexistente', { clienteId: '999999' }, 'clienteId'],
      ['cliente ausente', { clienteId: undefined }, 'clienteId'],
      ['plano inexistente', { planoId: '999999' }, 'planoId'],
      ['plano inválido', { planoId: 'abc' }, 'planoId'],
    ])('recusa %s com MSGE-17', async (_caso, alteracao, campo) => {
      const resposta = await atendente
        .post('/api/servicos-contratados', { clienteId, planoId, enderecoInstalacao: 'Rua', ...alteracao })
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-17', campo });
      expect(await prisma.servico_contratado.count()).toBe(0);
    });

    it('recusa endereço de instalação ausente com MSGE-10, junto com os demais erros', async () => {
      const resposta = await atendente
        .post('/api/servicos-contratados', { clienteId: '999999', planoId, enderecoInstalacao: '   ' })
        .expect(400);
      expect(Object.fromEntries(resposta.body.erros.map((e: { campo: string; codigo: string }) => [e.campo, e.codigo]))).toEqual({
        enderecoInstalacao: 'MSGE-10',
        clienteId: 'MSGE-17',
      });
      expect(resposta.body.erros.find((e: { campo: string }) => e.campo === 'enderecoInstalacao').mensagem).toBe(
        'Informe o endereço de instalação do serviço.',
      );
    });
  });

  describe('editar (UC-08, FA-01)', () => {
    it('sem OS vinculada, permite trocar cliente, plano e endereço', async () => {
      const id = await contratar();
      await atendente
        .put(`/api/servicos-contratados/${id}`, { clienteId: outroClienteId, planoId: outroPlanoId, enderecoInstalacao: 'Novo' })
        .expect(200);
      const salva = await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(salva).toMatchObject({ cliente_id: BigInt(outroClienteId), plano_id: BigInt(outroPlanoId), endereco_instalacao: 'Novo' });
    });

    it('com OS vinculada, recusa trocar cliente ou plano (409 MSGE-18) e mantém os valores', async () => {
      const id = await contratar();
      await abrirOsDireto(id);

      for (const alteracao of [{ clienteId: outroClienteId }, { planoId: outroPlanoId }]) {
        const resposta = await atendente
          .put(`/api/servicos-contratados/${id}`, { clienteId, planoId, enderecoInstalacao: 'Rua da Instalação, 10', ...alteracao })
          .expect(409);
        expect(resposta.body).toMatchObject({ codigo: 'MSGE-18' });
      }
      const salva = await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(id) } });
      expect(salva).toMatchObject({ cliente_id: BigInt(clienteId), plano_id: BigInt(planoId) });
      const obtida = await atendente.get(`/api/servicos-contratados/${id}`).expect(200);
      expect(obtida.body.possuiOrdensServico).toBe(true);
    });

    it('com OS vinculada, permite alterar o endereço; a OS mantém o endereço registrado na abertura', async () => {
      const id = await contratar();
      await abrirOsDireto(id);

      await atendente
        .put(`/api/servicos-contratados/${id}`, { clienteId, planoId, enderecoInstalacao: 'Endereço novo' })
        .expect(200);

      expect((await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(id) } })).endereco_instalacao).toBe('Endereço novo');
      expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero: 'OS-2026-0001' } })).endereco_atendimento).toBe(
        'Rua da Instalação, 10',
      );
    });

    it('edição também valida cliente e plano (MSGE-17) e responde 404 para contratação inexistente', async () => {
      const id = await contratar();
      await atendente
        .put(`/api/servicos-contratados/${id}`, { clienteId: '999999', planoId, enderecoInstalacao: 'Rua' })
        .expect(400);
      await atendente
        .put('/api/servicos-contratados/999999', { clienteId, planoId, enderecoInstalacao: 'Rua' })
        .expect(404);
    });
  });

  describe('inativar e reativar (UC-08, FA-02)', () => {
    it('inativa sem excluir e preserva as OS; reativa em seguida', async () => {
      const id = await contratar();
      await abrirOsDireto(id);

      const inativar = await atendente.patch(`/api/servicos-contratados/${id}/status`, { status: 'INATIVO' }).expect(200);
      expect(inativar.body).toEqual({ codigo: 'MSGS-03', mensagem: 'Registro inativado com sucesso.' });
      expect((await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(id) } })).status).toBe('INATIVO');
      expect(await prisma.ordem_servico.count({ where: { servico_contratado_id: BigInt(id) } })).toBe(1);

      const reativar = await atendente.patch(`/api/servicos-contratados/${id}/status`, { status: 'ATIVO' }).expect(200);
      expect(reativar.body.codigo).toBe('MSGS-04');
    });

    it('contratação inativa não pode receber nova OS (gatilho MSGE-19 continua valendo)', async () => {
      const id = await contratar();
      await atendente.patch(`/api/servicos-contratados/${id}/status`, { status: 'INATIVO' }).expect(200);
      await expect(abrirOsDireto(id, 'OS-2026-0002')).rejects.toThrow(/MSGE-19/);
    });
  });

  describe('consultar (UC-09)', () => {
    it('lista as contratações de um cliente com plano, tipo, endereço e status; filtra por status', async () => {
      const ativa = await contratar({ enderecoInstalacao: 'Casa' });
      const inativa = await contratar({ enderecoInstalacao: 'Loja' });
      await contratar({ clienteId: outroClienteId, enderecoInstalacao: 'De outro cliente' });
      await atendente.patch(`/api/servicos-contratados/${inativa}/status`, { status: 'INATIVO' }).expect(200);

      const doCliente = await atendente.get(`/api/servicos-contratados?clienteId=${clienteId}`).expect(200);
      expect(doCliente.body.itens.map((c: { enderecoInstalacao: string }) => c.enderecoInstalacao).sort()).toEqual(['Casa', 'Loja']);
      expect(doCliente.body.itens[0]).toMatchObject({ plano: { nome: 'Fibra 300' }, tipoServico: { nome: 'Fibra Óptica' } });

      const ativas = await atendente.get(`/api/servicos-contratados?clienteId=${clienteId}&status=ATIVO`).expect(200);
      expect(ativas.body.itens.map((c: { id: string }) => c.id)).toEqual([ativa]);

      const porNome = await atendente.get('/api/servicos-contratados?busca=maria').expect(200);
      expect(porNome.body.itens).toHaveLength(1);
    });

    it('cliente sem contratações devolve lista vazia com MSGE-27 (VA-01)', async () => {
      const resposta = await atendente.get(`/api/servicos-contratados?clienteId=${clienteId}`).expect(200);
      expect(resposta.body).toMatchObject({ itens: [], codigo: 'MSGE-27' });
    });
  });

  describe('autorização', () => {
    it('Supervisor técnico cria, edita e inativa contratações (decisão do responsável)', async () => {
      const usuario = await criarFuncionario(app, { perfil: 'SUPERVISOR_TECNICO' });
      const supervisor = await navegadorLogado(app, usuario.email, usuario.senha);
      const id = (await supervisor.post('/api/servicos-contratados', { clienteId, planoId, enderecoInstalacao: 'Rua Supervisor, 1' }).expect(201)).body
        .id as string;
      await supervisor.put(`/api/servicos-contratados/${id}`, { clienteId, planoId, enderecoInstalacao: 'Rua Supervisor, 2' }).expect(200);
      await supervisor.patch(`/api/servicos-contratados/${id}/status`, { status: 'INATIVO' }).expect(200);
      expect(await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(id) } })).toMatchObject({
        endereco_instalacao: 'Rua Supervisor, 2',
        status: 'INATIVO',
      });
    });

    it.each(['GESTOR'] as const)(
      '%s consulta, mas não cria, edita nem inativa (403 MSGE-07, sem alterar dados)',
      async (perfil) => {
        const id = await contratar();
        const usuario = await criarFuncionario(app, { perfil });
        const navegador = await navegadorLogado(app, usuario.email, usuario.senha);

        await navegador.get('/api/servicos-contratados').expect(200);
        await navegador.get(`/api/servicos-contratados/${id}`).expect(200);
        await navegador.post('/api/servicos-contratados', { clienteId, planoId, enderecoInstalacao: 'X' }).expect(403);
        await navegador.put(`/api/servicos-contratados/${id}`, { clienteId, planoId, enderecoInstalacao: 'X' }).expect(403);
        await navegador.patch(`/api/servicos-contratados/${id}/status`, { status: 'INATIVO' }).expect(403);

        expect(await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(id) } })).toMatchObject({
          endereco_instalacao: 'Rua da Instalação, 10',
          status: 'ATIVO',
        });
        expect(await prisma.servico_contratado.count()).toBe(1);
      },
    );

    it('Técnico não faz consulta geral de contratações (FE-01)', async () => {
      const id = await contratar();
      const usuario = await criarFuncionario(app, { perfil: 'TECNICO' });
      const navegador = await navegadorLogado(app, usuario.email, usuario.senha);
      const lista = await navegador.get('/api/servicos-contratados').expect(403);
      expect(lista.body).toMatchObject({ codigo: 'MSGE-07' });
      await navegador.get(`/api/servicos-contratados/${id}`).expect(403);
    });
  });
});
