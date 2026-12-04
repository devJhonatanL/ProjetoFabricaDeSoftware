import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** RF-04: UC-10 (abrir OS), UC-11 (consultar OS e histórico) e UC-12 (editar solicitação). */
describe('Ordens de serviço: abertura, consulta e histórico (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let atendente: Navegador;
  let admin: Navegador;
  let atendenteId: bigint;
  let clienteId: string;
  let outroClienteId: string;
  let contratacaoId: string;
  let contratacaoOutroCliente: string;
  const ano = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date());

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Dados preparados pelos módulos reais: clientes, catálogo e contratações. */
  beforeEach(async () => {
    await limparBanco(app);
    const usuario = await criarFuncionario(app, { perfil: 'ATENDENTE' });
    atendenteId = usuario.id;
    atendente = await navegadorLogado(app, usuario.email, usuario.senha);
    const adminUsuario = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
    admin = await navegadorLogado(app, adminUsuario.email, adminUsuario.senha);

    const cliente = async (dados: object) =>
      (
        await atendente.post('/api/clientes', {
          tipoPessoa: 'PF',
          nascimento: '1990-01-01',
          telefone: '62999990000',
          endereco: 'Rua Cadastral, 1',
          cidade: 'Goianésia',
          uf: 'GO',
          ...dados,
        })
      ).body.id as string;
    clienteId = await cliente({ nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725', email: 'jose@exemplo.com' });
    outroClienteId = await cliente({ nomeOuRazaoSocial: 'Maria Souza', cpfOuCnpj: '11144477735', email: 'maria@exemplo.com' });

    const tipo = (await admin.post('/api/tipos-servico', { nome: 'Fibra Óptica' })).body.id;
    const plano = (await admin.post('/api/planos', { nome: 'Fibra 300', descricao: 'Residencial', tipoServicoId: tipo })).body.id;
    const contratar = async (cliente: string, endereco: string) =>
      (await atendente.post('/api/servicos-contratados', { clienteId: cliente, planoId: plano, enderecoInstalacao: endereco }))
        .body.id as string;
    contratacaoId = await contratar(clienteId, 'Rua da Instalação, 10');
    contratacaoOutroCliente = await contratar(outroClienteId, 'Av. de Outro Cliente, 99');
  });

  const solicitacao = { servicoSolicitado: 'Instalação', descricao: 'Instalar fibra na residência.' };

  async function abrir(corpo: object = {}): Promise<string> {
    const resposta = await atendente.post('/api/ordens-servico', {
      clienteId,
      servicoContratadoId: contratacaoId,
      ...solicitacao,
      ...corpo,
    });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
    return resposta.body.numero as string;
  }

  /** Atribui um técnico direto no banco (o agendamento chega na Etapa 7). */
  async function atribuir(numero: string, tecnicoId: bigint): Promise<void> {
    await prisma.agendamento.create({
      data: {
        ordem_servico_numero: numero,
        tecnico_id: tecnicoId,
        data_visita: new Date('2026-12-01T00:00:00Z'),
        horario_visita: new Date('1970-01-01T09:00:00Z'),
      },
    });
  }

  function codigosPorCampo(corpo: { erros: { campo: string; codigo: string }[] }) {
    return Object.fromEntries(corpo.erros.map((e) => [e.campo, e.codigo]));
  }

  describe('abrir (UC-10)', () => {
    it('gera número OS-AAAA-NNNN, nasce Aberta, copia o endereço de instalação e cria o histórico inicial', async () => {
      const resposta = await atendente
        .post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao })
        .expect(201);

      expect(resposta.body).toEqual({
        codigo: 'MSGS-05',
        mensagem: 'Ordem de serviço registrada com sucesso.',
        numero: `OS-${ano}-0001`,
      });
      const os = await prisma.ordem_servico.findUniqueOrThrow({ where: { numero: resposta.body.numero } });
      expect(os).toMatchObject({
        status: 'ABERTA',
        prioridade: null,
        endereco_atendimento: 'Rua da Instalação, 10',
        servico_solicitado: 'Instalação',
      });

      const historico = await prisma.historico_status.findMany({ where: { ordem_servico_numero: resposta.body.numero } });
      expect(historico).toHaveLength(1);
      expect(historico[0]).toMatchObject({ status_anterior: null, status_novo: 'ABERTA', funcionario_id: atendenteId });
    });

    it('o status inicial é definido pelo servidor, mesmo que o corpo tente outro', async () => {
      const numero = await abrir({ status: 'CONCLUIDA', prioridade: 'ALTA', numero: 'OS-1999-9999' });
      expect(numero).toBe(`OS-${ano}-0001`);
      expect(await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).toMatchObject({
        status: 'ABERTA',
        prioridade: null,
      });
    });

    it('aberturas simultâneas recebem números únicos e sequenciais', async () => {
      const respostas = await Promise.all(
        Array.from({ length: 10 }, () =>
          atendente.post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao }),
        ),
      );
      expect(respostas.map((r) => r.status)).toEqual(Array(10).fill(201));
      const numeros = respostas.map((r) => r.body.numero as string).sort();
      expect(numeros).toEqual(Array.from({ length: 10 }, (_, i) => `OS-${ano}-${String(i + 1).padStart(4, '0')}`));
    });

    it('exige cliente, serviço solicitado e descrição (MSGE-01), todos de uma vez', async () => {
      const resposta = await atendente
        .post('/api/ordens-servico', { servicoContratadoId: contratacaoId, servicoSolicitado: '', descricao: '   ' })
        .expect(400);
      expect(codigosPorCampo(resposta.body)).toEqual({
        clienteId: 'MSGE-01',
        servicoSolicitado: 'MSGE-01',
        descricao: 'MSGE-01',
      });
      expect(resposta.body.erros[0].mensagem).toBe('Preencha o campo obrigatório: cliente.');
    });

    it.each([
      ['ausente', () => ({ servicoContratadoId: undefined })],
      ['inexistente', () => ({ servicoContratadoId: '999999' })],
      ['de outro cliente', () => ({ servicoContratadoId: contratacaoOutroCliente })],
    ])('recusa contratação %s com MSGE-19, sem gravar OS nem histórico', async (_caso, alteracao) => {
      const resposta = await atendente
        .post('/api/ordens-servico', Object.assign({ clienteId, servicoContratadoId: contratacaoId, ...solicitacao }, alteracao()))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-19', campo: 'servicoContratadoId' });
      expect(await prisma.ordem_servico.count()).toBe(0);
      expect(await prisma.historico_status.count()).toBe(0);
    });

    it('recusa contratação inativa (MSGE-19)', async () => {
      await atendente.patch(`/api/servicos-contratados/${contratacaoId}/status`, { status: 'INATIVO' }).expect(200);
      const resposta = await atendente
        .post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao })
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-19' });
      expect(await prisma.ordem_servico.count()).toBe(0);
    });

    it('integração com contratações: alterar o endereço da contratação não muda o endereço da OS aberta', async () => {
      const numero = await abrir();
      await atendente
        .put(`/api/servicos-contratados/${contratacaoId}`, {
          clienteId,
          planoId: (await prisma.servico_contratado.findUniqueOrThrow({ where: { id: BigInt(contratacaoId) } })).plano_id.toString(),
          enderecoInstalacao: 'Endereço novo da instalação',
        })
        .expect(200);

      const detalhe = await atendente.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(detalhe.body.enderecoAtendimento).toBe('Rua da Instalação, 10');
      const segunda = await abrir();
      expect((await atendente.get(`/api/ordens-servico/${segunda}`)).body.enderecoAtendimento).toBe('Endereço novo da instalação');
    });

    it('falha ao gravar o histórico desfaz a OS e o número (transação única)', async () => {
      await prisma.$executeRawUnsafe(`
        CREATE FUNCTION fn_teste_falha_historico() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'falha simulada no histórico'; END; $$ LANGUAGE plpgsql;`);
      await prisma.$executeRawUnsafe(`
        CREATE TRIGGER tg_teste_falha_historico BEFORE INSERT ON historico_status
        FOR EACH ROW EXECUTE FUNCTION fn_teste_falha_historico();`);
      try {
        const resposta = await atendente
          .post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao })
          .expect(500);
        expect(resposta.body).toEqual({
          codigo: 'MSGE-11',
          mensagem:
            'Não foi possível concluir a operação por uma falha no servidor. Tente novamente; se o problema continuar, informe o administrador do sistema.',
        });
        expect(await prisma.ordem_servico.count()).toBe(0);
      } finally {
        await prisma.$executeRawUnsafe('DROP TRIGGER tg_teste_falha_historico ON historico_status');
        await prisma.$executeRawUnsafe('DROP FUNCTION fn_teste_falha_historico()');
      }
      // O número também foi desfeito: a próxima OS recebe o 0001.
      expect(await abrir()).toBe(`OS-${ano}-0001`);
    });
  });

  describe('consultar (UC-11)', () => {
    it('detalhe traz solicitação, cliente, contratação, histórico com usuário e data', async () => {
      const numero = await abrir();
      const resposta = await atendente.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(resposta.body).toMatchObject({
        numero,
        status: 'ABERTA',
        servicoSolicitado: 'Instalação',
        descricao: 'Instalar fibra na residência.',
        enderecoAtendimento: 'Rua da Instalação, 10',
        cliente: { id: clienteId, nomeOuRazaoSocial: 'José da Silva', cpfOuCnpj: '52998224725' },
        contratacao: { id: contratacaoId, plano: { nome: 'Fibra 300' }, tipoServico: { nome: 'Fibra Óptica' } },
        agendamento: null,
        execucao: null,
      });
      expect(resposta.body.historico).toEqual([
        {
          statusAnterior: null,
          statusNovo: 'ABERTA',
          dataHora: expect.any(String),
          funcionario: { id: atendenteId.toString(), nome: expect.any(String) },
          motivoOuObservacoes: null,
        },
      ]);
      const separado = await atendente.get(`/api/ordens-servico/${numero}/historico`).expect(200);
      expect(separado.body.historico).toEqual(resposta.body.historico);
    });

    it('filtra por número, cliente, status e período de abertura com os dois dias incluídos', async () => {
      const primeira = await abrir();
      const segunda = await abrir({ servicoContratadoId: contratacaoOutroCliente, clienteId: outroClienteId });
      const terceira = await abrir();
      // Datas de abertura controladas (horário de Brasília = UTC−3):
      await prisma.ordem_servico.update({ where: { numero: primeira }, data: { data_abertura: new Date('2026-11-01T03:00:00Z') } }); // 01/11 00:00
      await prisma.ordem_servico.update({ where: { numero: segunda }, data: { data_abertura: new Date('2026-12-01T02:59:00Z') } }); // 30/11 23:59
      await prisma.ordem_servico.update({ where: { numero: terceira }, data: { data_abertura: new Date('2026-11-01T02:59:00Z') } }); // 31/10 23:59

      const periodo = await atendente.get('/api/ordens-servico?dataInicial=2026-11-01&dataFinal=2026-11-30').expect(200);
      expect(periodo.body.itens.map((o: { numero: string }) => o.numero).sort()).toEqual([primeira, segunda].sort());

      const porCliente = await atendente.get('/api/ordens-servico?cliente=maria').expect(200);
      expect(porCliente.body.itens.map((o: { numero: string }) => o.numero)).toEqual([segunda]);

      const porNumero = await atendente.get(`/api/ordens-servico?numero=${terceira.slice(-4)}`).expect(200);
      expect(porNumero.body.itens.map((o: { numero: string }) => o.numero)).toEqual([terceira]);

      await prisma.ordem_servico.update({ where: { numero: primeira }, data: { status: 'AGENDADA', prioridade: 'MEDIA' } });
      const porStatus = await atendente.get('/api/ordens-servico?status=AGENDADA').expect(200);
      expect(porStatus.body.itens.map((o: { numero: string }) => o.numero)).toEqual([primeira]);
    });

    it('recusa período com data inicial posterior à final (MSGE-14) e data inválida', async () => {
      const resposta = await atendente.get('/api/ordens-servico?dataInicial=2026-12-01&dataFinal=2026-11-01').expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-14', campo: 'dataInicial' });
      await atendente.get('/api/ordens-servico?dataInicial=2026-02-30').expect(400);
    });

    it('resultado vazio responde MSGE-27; a listagem é paginada com o total', async () => {
      const vazio = await atendente.get('/api/ordens-servico?cliente=ninguem').expect(200);
      expect(vazio.body).toMatchObject({ itens: [], total: 0, codigo: 'MSGE-27' });

      for (let i = 0; i < 3; i++) await abrir();
      const pagina = await atendente.get('/api/ordens-servico?tamanho=2&pagina=2').expect(200);
      expect(pagina.body).toMatchObject({ total: 3, pagina: 2, tamanho: 2 });
      expect(pagina.body.itens).toHaveLength(1);
    });

    it('número inexistente responde 404 MSGE-42', async () => {
      const resposta = await atendente.get(`/api/ordens-servico/OS-${ano}-9999`).expect(404);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-42' });
    });
  });

  describe('escopo do Técnico (UC-11)', () => {
    it('vê apenas as OS atribuídas a ele, com dados de cliente limitados ao atendimento', async () => {
      const tecnicoA = await criarFuncionario(app, { perfil: 'TECNICO' });
      const tecnicoB = await criarFuncionario(app, { perfil: 'TECNICO' });
      const daA = await abrir();
      const daB = await abrir();
      await abrir(); // sem técnico
      await atribuir(daA, tecnicoA.id);
      await atribuir(daB, tecnicoB.id);
      const navegador = await navegadorLogado(app, tecnicoA.email, tecnicoA.senha);

      const lista = await navegador.get('/api/ordens-servico').expect(200);
      expect(lista.body.itens.map((o: { numero: string }) => o.numero)).toEqual([daA]);
      // Mesmo pedindo o filtro de outro técnico, não enxerga as OS dele.
      const outro = await navegador.get(`/api/ordens-servico?tecnicoId=${tecnicoB.id}`).expect(200);
      expect(outro.body.itens).toEqual([]);

      const detalhe = await navegador.get(`/api/ordens-servico/${daA}`).expect(200);
      expect(detalhe.body.cliente).toEqual({ nomeOuRazaoSocial: 'José da Silva', telefone: '62999990000' });
      expect(detalhe.body.enderecoAtendimento).toBe('Rua da Instalação, 10');
    });

    it('acesso direto a OS não atribuída ou inexistente responde 403 MSGE-07, mesmo conhecendo o número', async () => {
      const tecnico = await criarFuncionario(app, { perfil: 'TECNICO' });
      const numero = await abrir();
      const navegador = await navegadorLogado(app, tecnico.email, tecnico.senha);

      const detalhe = await navegador.get(`/api/ordens-servico/${numero}`).expect(403);
      expect(detalhe.body).toMatchObject({ codigo: 'MSGE-07' });
      await navegador.get(`/api/ordens-servico/${numero}/historico`).expect(403);
      await navegador.get(`/api/ordens-servico/OS-${ano}-9999`).expect(403);
    });

    it('não abre nem edita OS', async () => {
      const tecnico = await criarFuncionario(app, { perfil: 'TECNICO' });
      const numero = await abrir();
      await atribuir(numero, tecnico.id);
      const navegador = await navegadorLogado(app, tecnico.email, tecnico.senha);

      await navegador.post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao }).expect(403);
      await navegador.put(`/api/ordens-servico/${numero}`, solicitacao).expect(403);
    });
  });

  describe('editar solicitação (UC-12)', () => {
    it.each(['ABERTA', 'AGENDADA'] as const)(
      'em %s altera serviço e descrição sem mudar número, status, vínculos nem histórico',
      async (status) => {
        const numero = await abrir();
        await prisma.ordem_servico.update({ where: { numero }, data: { status, prioridade: 'MEDIA' } });

        const resposta = await atendente
          .put(`/api/ordens-servico/${numero}`, { servicoSolicitado: 'Reparo', descricao: 'Sem sinal desde ontem.' })
          .expect(200);

        expect(resposta.body).toEqual({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });
        const os = await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } });
        expect(os).toMatchObject({
          servico_solicitado: 'Reparo',
          descricao: 'Sem sinal desde ontem.',
          status,
          cliente_id: BigInt(clienteId),
          servico_contratado_id: BigInt(contratacaoId),
        });
        expect(await prisma.historico_status.count({ where: { ordem_servico_numero: numero } })).toBe(1);
      },
    );

    it.each(['EM_ATENDIMENTO', 'CONCLUIDA'] as const)(
      'em %s recusa a edição com 403 MSGE-07 e mantém os dados',
      async (status) => {
        const numero = await abrir();
        await prisma.ordem_servico.update({ where: { numero }, data: { status, prioridade: 'MEDIA' } });

        const resposta = await atendente.put(`/api/ordens-servico/${numero}`, { servicoSolicitado: 'Reparo', descricao: 'X' }).expect(403);

        expect(resposta.body).toMatchObject({ codigo: 'MSGE-07' });
        expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).servico_solicitado).toBe('Instalação');
      },
    );

    it('valida campos obrigatórios (MSGE-01) e responde 404 para OS inexistente', async () => {
      const numero = await abrir();
      const resposta = await atendente.put(`/api/ordens-servico/${numero}`, { servicoSolicitado: ' ', descricao: '' }).expect(400);
      expect(codigosPorCampo(resposta.body)).toEqual({ servicoSolicitado: 'MSGE-01', descricao: 'MSGE-01' });
      await atendente.put(`/api/ordens-servico/OS-${ano}-9999`, solicitacao).expect(404);
    });
  });

  describe('autorização', () => {
    it.each(['GESTOR'] as const)(
      '%s consulta todas as OS, mas não abre nem edita (403 MSGE-07)',
      async (perfil) => {
        const numero = await abrir();
        const usuario = await criarFuncionario(app, { perfil });
        const navegador = await navegadorLogado(app, usuario.email, usuario.senha);

        await navegador.get('/api/ordens-servico').expect(200);
        await navegador.get(`/api/ordens-servico/${numero}`).expect(200);
        await navegador.post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao }).expect(403);
        await navegador.put(`/api/ordens-servico/${numero}`, { servicoSolicitado: 'X', descricao: 'Y' }).expect(403);
        expect(await prisma.ordem_servico.count()).toBe(1);
      },
    );

    it('Supervisor técnico abre OS (decisão do responsável), mas não edita a solicitação', async () => {
      const usuario = await criarFuncionario(app, { perfil: 'SUPERVISOR_TECNICO' });
      const supervisor = await navegadorLogado(app, usuario.email, usuario.senha);
      const aberta = await supervisor
        .post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao })
        .expect(201);
      const numero = aberta.body.numero as string;
      const os = await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } });
      expect(os.status).toBe('ABERTA');
      expect((await prisma.historico_status.findFirstOrThrow({ where: { ordem_servico_numero: numero } })).funcionario_id).toBe(usuario.id);
      await supervisor.put(`/api/ordens-servico/${numero}`, { servicoSolicitado: 'X', descricao: 'Y' }).expect(403);
    });

    it('Administrador também abre OS', async () => {
      await admin.post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacaoId, ...solicitacao }).expect(201);
    });
  });
});
