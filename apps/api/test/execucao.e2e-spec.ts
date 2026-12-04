import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { hojeNoFuso } from '../src/common/datas.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { status_os } from '../src/generated/prisma/enums.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** Data de conclusão válida: entre o início do atendimento (agora) e hoje. */
const HOJE = hojeNoFuso();

/** Data e hora (horário de Brasília) deslocadas em minutos a partir de agora, no formato da API. */
function conclusaoEm(minutos = 0) {
  const local = new Date(Date.now() + minutos * 60_000 - 3 * 3_600_000).toISOString();
  return { dataConclusao: local.slice(0, 10), horaConclusao: local.slice(11, 16) };
}
const HORA = expect.stringMatching(/^\d{2}:\d{2}$/);
type Estado = status_os;

/** RF-05: UC-14, UC-15, UC-18 e UC-20 — execução, materiais, conclusão e cancelamento (aprovação retirada). */
describe('Execução e encerramento da OS (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let admin: Navegador;
  let atendente: Navegador;
  let supervisor: Navegador;
  let gestor: Navegador;
  let tecnico: Navegador;
  let tecnicoId: bigint;
  let outroTecnico: Navegador;
  let clienteId: string;
  let contratacaoId: string;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Preparação pelos módulos reais (clientes, catálogo, contratações). */
  beforeEach(async () => {
    await limparBanco(app);
    const entrar = async (perfil: NonNullable<Parameters<typeof criarFuncionario>[1]>['perfil']) => {
      const f = await criarFuncionario(app, { perfil });
      return { id: f.id, navegador: await navegadorLogado(app, f.email, f.senha) };
    };
    admin = (await entrar('ADMINISTRADOR')).navegador;
    atendente = (await entrar('ATENDENTE')).navegador;
    supervisor = (await entrar('SUPERVISOR_TECNICO')).navegador;
    gestor = (await entrar('GESTOR')).navegador;
    const t = await entrar('TECNICO');
    tecnico = t.navegador;
    tecnicoId = t.id;
    outroTecnico = (await entrar('TECNICO')).navegador;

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

  // ---------- Preparação de estados pelo fluxo real da API ----------

  async function aberta(): Promise<string> {
    const r = await atendente.post('/api/ordens-servico', {
      clienteId,
      servicoContratadoId: contratacaoId,
      servicoSolicitado: 'Instalação',
      descricao: 'Instalar fibra.',
    });
    expect(r.status).toBe(201);
    return r.body.numero as string;
  }

  async function agendada(): Promise<string> {
    const numero = await aberta();
    await supervisor
      .post(`/api/ordens-servico/${numero}/agendamento`, {
        tecnicoId: tecnicoId.toString(),
        dataVisita: '2099-12-05',
        horarioVisita: '09:00',
        prioridade: 'MEDIA',
      })
      .expect(200);
    return numero;
  }

  async function emAtendimento(): Promise<string> {
    const numero = await agendada();
    await tecnico.post(`/api/ordens-servico/${numero}/iniciar`).expect(200);
    return numero;
  }

  async function concluida(): Promise<string> {
    const numero = await emAtendimento();
    await tecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'Ok', ...conclusaoEm() }).expect(200);
    return numero;
  }

  async function cancelada(): Promise<string> {
    const numero = await aberta();
    await atendente.post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'Cliente desistiu' }).expect(200);
    return numero;
  }

  const prepararEstado: Record<Estado, () => Promise<string>> = {
    ABERTA: aberta,
    AGENDADA: agendada,
    EM_ATENDIMENTO: emAtendimento,
    CONCLUIDA: concluida,
    CANCELADA: cancelada,
  };

  const status = async (numero: string) => (await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } })).status;
  const historico = (numero: string) =>
    prisma.historico_status.findMany({ where: { ordem_servico_numero: numero }, orderBy: { id: 'asc' } });

  // ---------- Matriz de transições (diagrama de estados da OS) ----------

  describe('matriz de estados: cada ação só é aceita na origem prevista', () => {
    const acoes: {
      nome: string;
      origens: Estado[];
      executar: (numero: string) => ReturnType<Navegador['post']>;
    }[] = [
      { nome: 'iniciar', origens: ['AGENDADA'], executar: (n) => admin.post(`/api/ordens-servico/${n}/iniciar`) },
      {
        nome: 'concluir',
        origens: ['EM_ATENDIMENTO'],
        executar: (n) => admin.post(`/api/ordens-servico/${n}/concluir`, { resultado: 'R', ...conclusaoEm() }),
      },
      {
        nome: 'cancelar',
        origens: ['ABERTA', 'AGENDADA', 'EM_ATENDIMENTO'],
        executar: (n) => admin.post(`/api/ordens-servico/${n}/cancelar`, { justificativa: 'J' }),
      },
    ];
    const todos: Estado[] = ['ABERTA', 'AGENDADA', 'EM_ATENDIMENTO', 'CONCLUIDA', 'CANCELADA'];

    for (const acao of acoes) {
      for (const origem of todos) {
        const aceita = acao.origens.includes(origem);
        it(`${acao.nome} a partir de ${origem}: ${aceita ? 'aceita' : 'recusa com MSGE-15'}`, async () => {
          const numero = await prepararEstado[origem]();
          const antes = (await historico(numero)).length;

          const resposta = await acao.executar(numero);

          if (aceita) {
            expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
            expect((await historico(numero)).length).toBe(antes + 1);
          } else {
            expect(resposta.status).toBe(409);
            expect(resposta.body).toMatchObject({ codigo: 'MSGE-15' });
            expect(await status(numero)).toBe(origem);
            expect((await historico(numero)).length).toBe(antes);
          }
        });
      }
    }
  });

  // ---------- UC-14 iniciar ----------

  describe('iniciar (UC-14)', () => {
    it('técnico atribuído inicia: Em Atendimento, execução criada com início e histórico com o técnico', async () => {
      const numero = await agendada();
      const resposta = await tecnico.post(`/api/ordens-servico/${numero}/iniciar`).expect(200);
      expect(resposta.body).toEqual({ codigo: 'MSGS-02', mensagem: 'Alterações salvas com sucesso.' });

      expect(await status(numero)).toBe('EM_ATENDIMENTO');
      const execucao = await prisma.execucao.findUniqueOrThrow({ where: { ordem_servico_numero: numero } });
      expect(Date.now() - execucao.inicio.getTime()).toBeLessThan(60_000);
      const ultimo = (await historico(numero)).at(-1)!;
      expect(ultimo).toMatchObject({ status_anterior: 'AGENDADA', status_novo: 'EM_ATENDIMENTO', funcionario_id: tecnicoId });
    });

    it('técnico não atribuído recebe MSGE-07 e nada muda', async () => {
      const numero = await agendada();
      const resposta = await outroTecnico.post(`/api/ordens-servico/${numero}/iniciar`).expect(403);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-07' });
      expect(await status(numero)).toBe('AGENDADA');
      expect(await prisma.execucao.count()).toBe(0);
    });

    it('depois do início, o técnico não pode ser trocado (reagendar responde MSGE-15)', async () => {
      const numero = await emAtendimento();
      const outro = await prisma.funcionario.findFirstOrThrow({ where: { perfil: 'TECNICO', id: { not: tecnicoId } } });
      await supervisor
        .patch(`/api/ordens-servico/${numero}/agendamento`, {
          tecnicoId: outro.id.toString(),
          dataVisita: '2099-12-06',
          horarioVisita: '10:00',
          prioridade: 'ALTA',
          motivo: 'Trocar técnico',
        })
        .expect(409);
      expect((await prisma.agendamento.findUniqueOrThrow({ where: { ordem_servico_numero: numero } })).tecnico_id).toBe(tecnicoId);
    });
  });

  // ---------- UC-15 execução e materiais ----------

  describe('registrar execução e materiais (UC-15)', () => {
    it('grava atividades, observações, resultado, data e materiais sem mudar o status nem o histórico', async () => {
      const numero = await emAtendimento();
      const antes = (await historico(numero)).length;

      await tecnico
        .put(`/api/ordens-servico/${numero}/execucao`, {
          atividades: 'Passagem de cabo e configuração da ONU.',
          observacoes: 'Cliente acompanhou.',
          resultado: 'Sinal estável.',
          ...conclusaoEm(),
          materiais: [
            { descricao: 'Cabo drop', quantidade: '35,5', unidade: 'm' },
            { descricao: 'Conector SC', quantidade: 2 },
          ],
        })
        .expect(200);

      expect(await status(numero)).toBe('EM_ATENDIMENTO');
      expect((await historico(numero)).length).toBe(antes);
      const detalhe = await tecnico.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(detalhe.body.execucao).toMatchObject({
        atividades: 'Passagem de cabo e configuração da ONU.',
        resultado: 'Sinal estável.',
        dataConclusao: HOJE,
        horaConclusao: HORA,
        materiais: [
          { descricao: 'Cabo drop', quantidade: '35.5', unidade: 'm' },
          { descricao: 'Conector SC', quantidade: '2', unidade: null },
        ],
      });
    });

    it('salvar de novo substitui a lista de materiais; ausência de materiais é permitida', async () => {
      const numero = await emAtendimento();
      await tecnico
        .put(`/api/ordens-servico/${numero}/execucao`, { materiais: [{ descricao: 'Cabo', quantidade: 10 }] })
        .expect(200);
      await tecnico.put(`/api/ordens-servico/${numero}/execucao`, { atividades: 'Só ajuste' }).expect(200);
      expect(await prisma.material_utilizado.count()).toBe(0);
    });

    it.each([
      ['sem descrição', { descricao: '  ', quantidade: 1 }],
      ['quantidade zero', { descricao: 'Cabo', quantidade: 0 }],
      ['quantidade negativa', { descricao: 'Cabo', quantidade: '-2' }],
      ['quantidade não numérica', { descricao: 'Cabo', quantidade: 'muito' }],
    ])('recusa material %s com MSGE-20 junto ao item, sem gravar nada', async (_caso, material) => {
      const numero = await emAtendimento();
      const resposta = await tecnico
        .put(`/api/ordens-servico/${numero}/execucao`, {
          atividades: 'Não deve gravar',
          materiais: [{ descricao: 'Válido', quantidade: 1 }, material],
        })
        .expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-20', campo: 'materiais.1' });
      expect(await prisma.material_utilizado.count()).toBe(0);
      expect((await prisma.execucao.findUniqueOrThrow({ where: { ordem_servico_numero: numero } })).atividades).toBeNull();
    });

    it.each(['AGENDADA', 'CONCLUIDA'] as const)('fora de Em Atendimento (%s) responde MSGE-15', async (origem) => {
      const numero = await prepararEstado[origem]();
      const resposta = await admin.put(`/api/ordens-servico/${numero}/execucao`, { atividades: 'X' }).expect(409);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-15' });
    });

    it('técnico não atribuído não registra execução (MSGE-07)', async () => {
      const numero = await emAtendimento();
      await outroTecnico.put(`/api/ordens-servico/${numero}/execucao`, { atividades: 'Invasão' }).expect(403);
      expect((await prisma.execucao.findUniqueOrThrow({ where: { ordem_servico_numero: numero } })).atividades).toBeNull();
    });
  });

  // ---------- Fluxo de aprovação retirado (decisão do responsável, 30/11/2026) ----------

  describe('fluxo de aprovação retirado', () => {
    it.each(['solicitar-aprovacao', 'aprovar', 'continuidade'])('POST %s não existe mais (404) e a OS não muda', async (rota) => {
      const numero = await emAtendimento();
      const antes = (await historico(numero)).length;
      const resposta = await admin.post(`/api/ordens-servico/${numero}/${rota}`, { motivo: 'M', observacoes: 'O' }).expect(404);
      // Rota inexistente: mensagem de registro não encontrado, não a de lista vazia (MSGE-27).
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-42' });
      expect(await status(numero)).toBe('EM_ATENDIMENTO');
      expect((await historico(numero)).length).toBe(antes);
    });

    it('o tipo status_os tem somente os cinco status do sistema', async () => {
      const valores = await prisma.$queryRaw<{ v: string }[]>`
        SELECT e.enumlabel AS v FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = 'status_os' ORDER BY e.enumsortorder`;
      expect(valores.map((x) => x.v)).toEqual(['ABERTA', 'AGENDADA', 'EM_ATENDIMENTO', 'CONCLUIDA', 'CANCELADA']);
    });
  });

  // ---------- UC-18 conclusão direta ----------

  describe('concluir (UC-18)', () => {
    it('conclusão direta pelo técnico atribuído grava resultado e data e responde MSGS-06', async () => {
      const numero = await emAtendimento();
      const resposta = await tecnico
        .post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'Instalado e testado.', ...conclusaoEm() })
        .expect(200);
      expect(resposta.body.codigo).toBe('MSGS-06');
      expect(await status(numero)).toBe('CONCLUIDA');
      const execucao = await prisma.execucao.findUniqueOrThrow({ where: { ordem_servico_numero: numero } });
      expect(execucao.resultado).toBe('Instalado e testado.');
      expect(hojeNoFuso(execucao.data_conclusao!)).toBe(HOJE);
    });

    it('usa resultado e data já registrados na execução quando o pedido não os traz', async () => {
      const numero = await emAtendimento();
      await tecnico.put(`/api/ordens-servico/${numero}/execucao`, { resultado: 'Ok', ...conclusaoEm() }).expect(200);
      await tecnico.post(`/api/ordens-servico/${numero}/concluir`, {}).expect(200);
      expect(await status(numero)).toBe('CONCLUIDA');
    });

    it('sem resultado ou data responde MSGE-16 e mantém Em Atendimento', async () => {
      const numero = await emAtendimento();
      const resposta = await tecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'Só resultado' }).expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-16', campo: 'dataConclusao' });
      expect(await status(numero)).toBe('EM_ATENDIMENTO');
    });

    it('técnico não atribuído não conclui (MSGE-07)', async () => {
      const numero = await emAtendimento();
      await outroTecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'R', ...conclusaoEm() }).expect(403);
      expect(await status(numero)).toBe('EM_ATENDIMENTO');
    });

    it('Concluída é final: nenhuma ação muda a OS e o histórico continua consultável', async () => {
      const numero = await concluida();
      for (const [caminho, corpo] of [
        ['iniciar', {}],
        ['cancelar', { justificativa: 'X' }],
        ['concluir', { resultado: 'R', ...conclusaoEm() }],
      ] as const) {
        await admin.post(`/api/ordens-servico/${numero}/${caminho}`, corpo).expect(409);
      }
      await admin.put(`/api/ordens-servico/${numero}/execucao`, { atividades: 'X' }).expect(409);
      const detalhe = await gestor.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(detalhe.body.historico.at(-1)).toMatchObject({ statusAnterior: 'EM_ATENDIMENTO', statusNovo: 'CONCLUIDA' });
    });
  });

  // ---------- UC-20 cancelamento ----------

  describe('data e hora de conclusão entre o início e agora (decisões do responsável)', () => {
    it.each([
      ['concluir com data anterior ao início', 'concluir', -24 * 60, 'MSGE-36'],
      ['concluir hoje, mas antes do horário de início', 'concluir', -90, 'MSGE-36'],
      ['concluir com data futura', 'concluir', 24 * 60, 'MSGE-37'],
      ['concluir hoje, mas em horário futuro', 'concluir', 90, 'MSGE-37'],
      ['registrar execução com data anterior ao início', 'execucao', -24 * 60, 'MSGE-36'],
      ['registrar execução com horário futuro', 'execucao', 90, 'MSGE-37'],
    ] as const)('%s: recusado e nada muda', async (_rotulo, acao, minutos, codigo) => {
      const numero = await emAtendimento();
      const corpo = { resultado: 'Instalado.', ...conclusaoEm(minutos) };
      const resposta =
        acao === 'concluir'
          ? await tecnico.post(`/api/ordens-servico/${numero}/concluir`, corpo).expect(400)
          : await tecnico.put(`/api/ordens-servico/${numero}/execucao`, corpo).expect(400);
      expect(resposta.body).toMatchObject({ codigo, campo: 'dataConclusao' });
      expect(await status(numero)).toBe('EM_ATENDIMENTO');
      const execucao = await prisma.execucao.findUniqueOrThrow({ where: { ordem_servico_numero: numero } });
      expect(execucao.data_conclusao).toBeNull();
    });

    it('data sem hora (ou hora sem data) responde MSGE-16 no campo que falta', async () => {
      const numero = await emAtendimento();
      const { dataConclusao, horaConclusao } = conclusaoEm();
      const semHora = await tecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'R', dataConclusao }).expect(400);
      expect(semHora.body).toMatchObject({ codigo: 'MSGE-16', campo: 'horaConclusao' });
      const semData = await tecnico.put(`/api/ordens-servico/${numero}/execucao`, { horaConclusao }).expect(400);
      expect(semData.body).toMatchObject({ codigo: 'MSGE-16', campo: 'dataConclusao' });
      expect(await status(numero)).toBe('EM_ATENDIMENTO');
    });

    it('conclusão no minuto atual é aceita e grava data e hora (horário de Brasília)', async () => {
      const numero = await emAtendimento();
      const agora = conclusaoEm();
      await tecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'Instalado.', ...agora }).expect(200);
      expect(await status(numero)).toBe('CONCLUIDA');
      const detalhe = await tecnico.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(detalhe.body.execucao).toMatchObject(agora);
    });
  });

  describe('cancelar (UC-20)', () => {
    it.each([
      ['ABERTA', 'Atendente', () => atendente],
      ['AGENDADA', 'Atendente', () => atendente],
      ['EM_ATENDIMENTO', 'Supervisor técnico', () => supervisor],
    ] as const)('em %s, %s cancela com justificativa gravada na OS e no histórico', async (origem, _perfil, quem) => {
      const numero = await prepararEstado[origem]();
      await quem().post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'Cliente desistiu do serviço' }).expect(200);

      const os = await prisma.ordem_servico.findUniqueOrThrow({ where: { numero } });
      expect(os).toMatchObject({ status: 'CANCELADA', justificativa_cancelamento: 'Cliente desistiu do serviço' });
      expect((await historico(numero)).at(-1)).toMatchObject({
        status_anterior: origem,
        status_novo: 'CANCELADA',
        motivo_ou_observacoes: 'Cliente desistiu do serviço',
      });
    });

    it.each([
      ['EM_ATENDIMENTO', 'Atendente', () => atendente],
      ['ABERTA', 'Supervisor técnico', () => supervisor],
      ['AGENDADA', 'Supervisor técnico', () => supervisor],
    ] as const)('em %s, %s não cancela (MSGE-07) e a OS não muda', async (origem, _perfil, quem) => {
      const numero = await prepararEstado[origem]();
      const resposta = await quem().post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'Tentativa' }).expect(403);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-07' });
      expect(await status(numero)).toBe(origem);
    });

    it('exige justificativa (MSGE-01)', async () => {
      const numero = await aberta();
      const resposta = await atendente.post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: '  ' }).expect(400);
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-01', campo: 'justificativa' });
      expect(await status(numero)).toBe('ABERTA');
    });

    it('Técnico e Gestor não cancelam', async () => {
      const numero = await emAtendimento();
      await tecnico.post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'X' }).expect(403);
      await gestor.post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'X' }).expect(403);
      expect(await status(numero)).toBe('EM_ATENDIMENTO');
    });
  });

  // ---------- Concorrência e integração ----------

  it('pedidos simultâneos incompatíveis (concluir x cancelar): só um vale e o histórico fica coerente', async () => {
    const numero = await emAtendimento();
    const [conclusao, cancelamento] = await Promise.all([
      tecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'R', ...conclusaoEm() }),
      supervisor.post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'Cancelar' }),
    ]);
    expect([conclusao.status, cancelamento.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const final = await status(numero);
    const ultimos = (await historico(numero)).slice(3);
    expect(ultimos).toHaveLength(1);
    expect(ultimos[0].status_novo).toBe(final);
  });

  it('integração: o fluxo completo aparece no detalhe e no histórico, e é visível ao técnico e ao Gestor', async () => {
    const numero = await emAtendimento();
    await tecnico
      .put(`/api/ordens-servico/${numero}/execucao`, {
        atividades: 'Instalação completa',
        materiais: [{ descricao: 'Cabo drop', quantidade: 30, unidade: 'm' }],
      })
      .expect(200);
    await tecnico.post(`/api/ordens-servico/${numero}/concluir`, { resultado: 'Concluído', ...conclusaoEm() }).expect(200);

    for (const navegador of [tecnico, gestor]) {
      const detalhe = await navegador.get(`/api/ordens-servico/${numero}`).expect(200);
      expect(detalhe.body.status).toBe('CONCLUIDA');
      expect(detalhe.body.execucao).toMatchObject({
        atividades: 'Instalação completa',
        resultado: 'Concluído',
        dataConclusao: HOJE,
        horaConclusao: HORA,
        materiais: [{ descricao: 'Cabo drop', quantidade: '30', unidade: 'm' }],
      });
      expect(detalhe.body.historico.map((h: { statusNovo: string }) => h.statusNovo)).toEqual([
        'ABERTA',
        'AGENDADA',
        'EM_ATENDIMENTO',
        'CONCLUIDA',
      ]);
    }
    const lista = await gestor.get('/api/ordens-servico?status=CONCLUIDA').expect(200);
    expect(lista.body.itens.map((o: { numero: string }) => o.numero)).toEqual([numero]);
  });
});
