import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** RF-05 / UC-13: agendar (Aberta → Agendada) e reagendar a mesma visita. */
describe('Agendamento e reagendamento (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let supervisor: Navegador;
  let supervisorId: bigint;
  let atendente: Navegador;
  let admin: Navegador;
  let tecnicoA: { id: bigint; email: string; senha: string };
  let tecnicoB: { id: bigint; email: string; senha: string };
  let clienteId: string;
  let contratacaoId: string;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Preparação pelos módulos reais: cliente, catálogo, contratação e abertura de OS. */
  beforeEach(async () => {
    await limparBanco(app);
    const sup = await criarFuncionario(app, { perfil: 'SUPERVISOR_TECNICO' });
    supervisorId = sup.id;
    supervisor = await navegadorLogado(app, sup.email, sup.senha);
    const atd = await criarFuncionario(app, { perfil: 'ATENDENTE' });
    atendente = await navegadorLogado(app, atd.email, atd.senha);
    const adm = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
    admin = await navegadorLogado(app, adm.email, adm.senha);
    tecnicoA = await criarFuncionario(app, { perfil: 'TECNICO' });
    tecnicoB = await criarFuncionario(app, { perfil: 'TECNICO' });

    clienteId = (
      await atendente.post('/api/clientes', {
        tipoPessoa: 'PF',
        nomeOuRazaoSocial: 'José da Silva',
        cpfOuCnpj: '52998224725',
        nascimento: '1990-01-01',
        telefone: '62999990000',
        email: 'jose@exemplo.com',
        endereco: 'Rua Cadastral, 1',
        cidade: 'Goianésia',
        uf: 'GO',
      })
    ).body.id;
    const tipo = (await admin.post('/api/tipos-servico', { nome: 'Fibra' })).body.id;
    const plano = (await admin.post('/api/planos', { nome: 'Fibra 300', descricao: 'Residencial', tipoServicoId: tipo })).body.id;
    contratacaoId = (
      await atendente.post('/api/servicos-contratados', { clienteId, planoId: plano, enderecoInstalacao: 'Rua da Instalação, 10' })
    ).body.id;
  });

  async function abrirOs(): Promise<string> {
    const resposta = await atendente.post('/api/ordens-servico', {
      clienteId,
      servicoContratadoId: contratacaoId,
      servicoSolicitado: 'Instalação',
      descricao: 'Instalar fibra.',
    });
    expect(resposta.status).toBe(201);
    return resposta.body.numero as string;
  }

  const visita = (tecnicoId: bigint, extra: object = {}) => ({
    tecnicoId: tecnicoId.toString(),
    dataVisita: '2099-12-05',
    horarioVisita: '14:30',
    prioridade: 'MEDIA',
    ...extra,
  });

  function codigosPorCampo(corpo: { erros: { campo: string; codigo: string }[] }) {
    return Object.fromEntries(corpo.erros.map((e) => [e.campo, e.codigo]));
  }

  describe('agendar (UC-13, fluxo principal)', () => {
    it('agenda OS Aberta: cria a visita, muda para Agendada, grava prioridade e histórico; responde MSGS-08', async () => {
      const numero = await abrirOs();

      const resposta = await supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, { prioridade: 'ALTA', observacoes: 'Ligar antes.' }))
        .expect(200);

      expect(resposta.body).toEqual({ codigo: 'MSGS-08', mensagem: 'Ordem de serviço agendada com sucesso.' });
      const os = await prisma.ordem_servico.findUniqueOrThrow({ where: { numero }, include: { agendamento: true } });
      expect(os).toMatchObject({ status: 'AGENDADA', prioridade: 'ALTA' });
      expect(os.agendamento).toMatchObject({ tecnico_id: tecnicoA.id, observacoes: 'Ligar antes.' });
      expect(os.agendamento!.data_visita.toISOString().slice(0, 10)).toBe('2099-12-05');
      expect(os.agendamento!.horario_visita.toISOString().slice(11, 16)).toBe('14:30');

      const historico = await prisma.historico_status.findMany({ where: { ordem_servico_numero: numero }, orderBy: { id: 'asc' } });
      expect(historico.map((h) => [h.status_anterior, h.status_novo])).toEqual([
        [null, 'ABERTA'],
        ['ABERTA', 'AGENDADA'],
      ]);
      expect(historico[1].funcionario_id).toBe(supervisorId);
    });

    it('integração: a OS agendada aparece para o técnico atribuído e não para outro técnico', async () => {
      const numero = await abrirOs();
      await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(200);

      const navA = await navegadorLogado(app, tecnicoA.email, tecnicoA.senha);
      const listaA = await navA.get('/api/ordens-servico').expect(200);
      expect(listaA.body.itens.map((o: { numero: string }) => o.numero)).toEqual([numero]);
      const detalhe = await navA.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(detalhe.body.agendamento).toMatchObject({ dataVisita: '2099-12-05', horarioVisita: '14:30' });

      const navB = await navegadorLogado(app, tecnicoB.email, tecnicoB.senha);
      expect((await navB.get('/api/ordens-servico').expect(200)).body.itens).toEqual([]);
      await navB.get(`/api/ordens-servico/${numero}`).expect(403);
    });

    it('prioridade é obrigatória (decisão do responsável) e só aceita Baixa, Média ou Alta', async () => {
      const numero = await abrirOs();
      for (const prioridade of [undefined, '']) {
        const ausente = await supervisor
          .post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, { prioridade }))
          .expect(400);
        expect(ausente.body).toMatchObject({ codigo: 'MSGE-01', campo: 'prioridade' });
      }
      const invalida = await supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, { prioridade: 'URGENTE' }))
        .expect(400);
      expect(invalida.body).toMatchObject({ codigo: 'MSGE-32', campo: 'prioridade' });
      expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).status).toBe('ABERTA');
    });

    it('o banco recusa OS fora de Aberta/Cancelada sem prioridade (migração 0006)', async () => {
      const numero = await abrirOs();
      await expect(prisma.ordem_servico.update({ where: { numero }, data: { status: 'AGENDADA' } })).rejects.toThrow(
        /ck_os_prioridade_apos_agendamento/,
      );
    });

    it('reagendar também exige prioridade', async () => {
      const numero = await abrirOs();
      await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(200);
      const resposta = await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoB.id, { prioridade: '', motivo: 'Troca' }))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-01', campo: 'prioridade' });
    });

    it('exige técnico, data, horário e prioridade (MSGE-01), todos de uma vez', async () => {
      const numero = await abrirOs();
      const resposta = await supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, { dataVisita: '2026-02-30', horarioVisita: '25:00' })
        .expect(400);
      expect(codigosPorCampo(resposta.body)).toEqual({
        tecnicoId: 'MSGE-01',
        dataVisita: 'MSGE-01',
        horarioVisita: 'MSGE-01',
        prioridade: 'MSGE-01',
      });
      expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).status).toBe('ABERTA');
    });

    it.each([
      ['inexistente', async () => 999999n],
      ['inativo', async () => (await criarFuncionario(app, { perfil: 'TECNICO', status: 'INATIVO' })).id],
      ['com outro perfil', async () => (await criarFuncionario(app, { perfil: 'ATENDENTE' })).id],
    ])('recusa técnico %s com MSGE-24, sem agendar', async (_caso, obterTecnico) => {
      const numero = await abrirOs();
      const resposta = await supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, visita(await obterTecnico()))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-24', campo: 'tecnicoId' });
      expect(await prisma.agendamento.count()).toBe(0);
      expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).status).toBe('ABERTA');
    });

    it('uma visita por OS: agendar de novo responde MSGE-15 e não cria outra visita', async () => {
      const numero = await abrirOs();
      await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(200);

      const resposta = await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoB.id)).expect(409);

      expect(resposta.body).toMatchObject({ codigo: 'MSGE-15' });
      expect(await prisma.agendamento.count({ where: { ordem_servico_numero: numero } })).toBe(1);
    });

    it.each(['EM_ATENDIMENTO', 'CONCLUIDA', 'CANCELADA'] as const)('recusa agendar OS %s (MSGE-15)', async (status) => {
      const numero = await abrirOs();
      await prisma.ordem_servico.update({
        where: { numero },
        data: { status, prioridade: 'MEDIA', ...(status === 'CANCELADA' ? { justificativa_cancelamento: 'teste' } : {}) },
      });
      await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(409);
      expect(await prisma.agendamento.count()).toBe(0);
    });

    it('pedidos simultâneos: só um agendamento vale; os demais recebem MSGE-15', async () => {
      const numero = await abrirOs();
      const respostas = await Promise.all(
        [tecnicoA, tecnicoB, tecnicoA, tecnicoB, tecnicoA].map((t) =>
          supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(t.id)),
        ),
      );
      expect(respostas.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409, 409, 409, 409]);
      expect(await prisma.agendamento.count()).toBe(1);
      expect(await prisma.historico_status.count({ where: { ordem_servico_numero: numero, status_novo: 'AGENDADA' } })).toBe(1);
    });

    it('OS inexistente responde 404', async () => {
      await supervisor.post('/api/ordens-servico/OS-2026-9999/agendamento', visita(tecnicoA.id)).expect(404);
    });
  });

  describe('reagendar (UC-13, FA-01)', () => {
    async function agendada(): Promise<string> {
      const numero = await abrirOs();
      await supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, { prioridade: 'BAIXA' }))
        .expect(200);
      return numero;
    }

    it('altera a mesma visita, mantém Agendada e registra motivo e valores anteriores; responde MSGS-07', async () => {
      const numero = await agendada();
      const visitaAntes = await prisma.agendamento.findUniqueOrThrow({ where: { ordem_servico_numero: numero } });
      const codigoA = (await prisma.funcionario.findUniqueOrThrow({ where: { id: tecnicoA.id } })).codigo_interno;

      const resposta = await supervisor
        .patch(
          `/api/ordens-servico/${numero}/agendamento`,
          visita(tecnicoB.id, { dataVisita: '2099-12-10', horarioVisita: '08:00', prioridade: 'ALTA', motivo: 'Cliente pediu outra data' }),
        )
        .expect(200);

      expect(resposta.body).toEqual({ codigo: 'MSGS-07', mensagem: 'Visita reagendada com sucesso.' });
      const visitaDepois = await prisma.agendamento.findUniqueOrThrow({ where: { ordem_servico_numero: numero } });
      expect(visitaDepois.id).toBe(visitaAntes.id); // a mesma visita
      expect(visitaDepois.tecnico_id).toBe(tecnicoB.id);
      expect(await prisma.agendamento.count()).toBe(1);
      expect(await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).toMatchObject({
        status: 'AGENDADA',
        prioridade: 'ALTA',
      });

      const ultimo = await prisma.historico_status.findFirstOrThrow({
        where: { ordem_servico_numero: numero },
        orderBy: { id: 'desc' },
      });
      expect(ultimo).toMatchObject({ status_anterior: 'AGENDADA', status_novo: 'AGENDADA', funcionario_id: supervisorId });
      expect(ultimo.motivo_ou_observacoes).toBe(
        `Reagendamento. Motivo: Cliente pediu outra data. Anterior: técnico Funcionário ${tecnicoA.email.match(/\d+/)![0]} (código ${codigoA}), 05/12/2099 às 14:30, prioridade Baixa.`,
      );
    });

    it('integração: após reagendar para outro técnico, a OS passa a aparecer só para o novo técnico', async () => {
      const numero = await agendada();
      await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoB.id, { motivo: 'Troca de equipe' }))
        .expect(200);

      const navA = await navegadorLogado(app, tecnicoA.email, tecnicoA.senha);
      await navA.get(`/api/ordens-servico/${numero}`).expect(403);
      const navB = await navegadorLogado(app, tecnicoB.email, tecnicoB.senha);
      await navB.get(`/api/ordens-servico/${numero}`).expect(200);
    });

    it('exige motivo (MSGE-01) e mantém a visita anterior', async () => {
      const numero = await agendada();
      const resposta = await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoB.id, { motivo: '   ' }))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-01', campo: 'motivo' });
      expect((await prisma.agendamento.findUniqueOrThrow({ where: { ordem_servico_numero: numero } })).tecnico_id).toBe(tecnicoA.id);
    });

    it('recusa motivo longo demais para caber no histórico (MSGE-30), sem truncar', async () => {
      const numero = await agendada();
      const resposta = await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoB.id, { motivo: 'x'.repeat(301) }))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-30', campo: 'motivo' });
    });

    it.each(['ABERTA', 'EM_ATENDIMENTO'] as const)(
      'recusa reagendar OS %s (MSGE-15): após o início, o técnico não pode ser trocado',
      async (status) => {
        const numero = await agendada();
        await prisma.ordem_servico.update({ where: { numero }, data: { status } });

        const resposta = await supervisor
          .patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoB.id, { motivo: 'Tentativa' }))
          .expect(409);

        expect(resposta.body).toMatchObject({ codigo: 'MSGE-15' });
        expect((await prisma.agendamento.findUniqueOrThrow({ where: { ordem_servico_numero: numero } })).tecnico_id).toBe(tecnicoA.id);
      },
    );

    it('também valida o técnico no reagendamento (MSGE-24)', async () => {
      const numero = await agendada();
      const inativo = await criarFuncionario(app, { perfil: 'TECNICO', status: 'INATIVO' });
      const resposta = await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, visita(inativo.id, { motivo: 'Teste' }))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-24' });
    });
  });

  describe('visita a partir do momento atual (ajuste do responsável, MSGE-35)', () => {
    /** Data e hora no horário de Brasília, deslocadas em minutos a partir de agora. */
    function emMinutos(minutos: number) {
      const local = new Date(Date.now() + minutos * 60_000 - 3 * 3_600_000).toISOString();
      return { dataVisita: local.slice(0, 10), horarioVisita: local.slice(11, 16) };
    }

    it.each([
      ['ontem', -24 * 60],
      ['hoje, uma hora atrás', -60],
    ])('agendar com visita %s é recusado e nada é gravado', async (_rotulo, minutos) => {
      const numero = await abrirOs();
      const resposta = await supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, emMinutos(minutos)))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-35', campo: 'dataVisita' });
      expect(await prisma.agendamento.count({ where: { ordem_servico_numero: numero } })).toBe(0);
      expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).status).toBe('ABERTA');
    });

    it('agendar para daqui a uma hora é aceito', async () => {
      const numero = await abrirOs();
      await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, emMinutos(60))).expect(200);
    });

    it('reagendar para o passado é recusado e a visita continua a mesma', async () => {
      const numero = await abrirOs();
      await supervisor.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(200);
      const resposta = await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, { ...emMinutos(-24 * 60), motivo: 'Teste' }))
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-35', campo: 'dataVisita' });
      const atual = await prisma.agendamento.findUniqueOrThrow({ where: { ordem_servico_numero: numero } });
      expect(atual.data_visita.toISOString().slice(0, 10)).toBe('2099-12-05');
    });
  });

  describe('autorização', () => {
    it.each(['ATENDENTE', 'TECNICO', 'GESTOR'] as const)(
      '%s não agenda nem reagenda (403 MSGE-07) e não lista técnicos',
      async (perfil) => {
        const numero = await abrirOs();
        const usuario = perfil === 'TECNICO' ? tecnicoA : await criarFuncionario(app, { perfil });
        const navegador = await navegadorLogado(app, usuario.email, usuario.senha);

        const resposta = await navegador.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(403);
        expect(resposta.body).toMatchObject({ codigo: 'MSGE-07' });
        await navegador.patch(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id, { motivo: 'x' })).expect(403);
        await navegador.get('/api/tecnicos').expect(403);

        expect((await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).status).toBe('ABERTA');
        expect(await prisma.agendamento.count()).toBe(0);
      },
    );

    it('Administrador também agenda; a lista de técnicos traz só técnicos ativos', async () => {
      await criarFuncionario(app, { perfil: 'TECNICO', status: 'INATIVO' });

      const tecnicos = await admin.get('/api/tecnicos').expect(200);
      expect(tecnicos.body.itens.map((t: { id: string }) => t.id).sort()).toEqual(
        [tecnicoA.id.toString(), tecnicoB.id.toString()].sort(),
      );

      const numero = await abrirOs();
      await admin.post(`/api/ordens-servico/${numero}/agendamento`, visita(tecnicoA.id)).expect(200);
    });
  });
});
