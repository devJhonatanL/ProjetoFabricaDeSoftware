import { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { hojeNoFuso } from '../src/common/datas.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { PainelService } from '../src/painel/painel.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** Data e hora de conclusão no minuto atual (horário de Brasília), no formato da API. */
function conclusaoAgora() {
  const local = new Date(Date.now() - 3 * 3_600_000).toISOString();
  return { dataConclusao: local.slice(0, 10), horaConclusao: local.slice(11, 16) };
}

/** Painel da página inicial: agendadas, concluídas e canceladas no mês, alta prioridade pendente e em atraso. */
/** Data da visita N dias antes de hoje (horário de Brasília), como coluna DATE. */
function diasAtras(dias: number): Date {
  const d = new Date(`${hojeNoFuso()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d;
}

describe('Painel da página inicial (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let admin: Navegador;
  let atendente: Navegador;
  let supervisor: Navegador;
  let tecnico1: Navegador;
  let tecnico2: Navegador;
  let ids: { tecnico1: bigint; tecnico2: bigint };
  const numeros: Record<string, string> = {};

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
    await limparBanco(app);
    const entrar = async (perfil: 'ADMINISTRADOR' | 'ATENDENTE' | 'SUPERVISOR_TECNICO' | 'TECNICO') => {
      const f = await criarFuncionario(app, { perfil });
      return { id: f.id, navegador: await navegadorLogado(app, f.email, f.senha) };
    };
    admin = (await entrar('ADMINISTRADOR')).navegador;
    atendente = (await entrar('ATENDENTE')).navegador;
    supervisor = (await entrar('SUPERVISOR_TECNICO')).navegador;
    const t1 = await entrar('TECNICO');
    const t2 = await entrar('TECNICO');
    tecnico1 = t1.navegador;
    tecnico2 = t2.navegador;
    ids = { tecnico1: t1.id, tecnico2: t2.id };

    const clienteId = (
      await atendente.post('/api/clientes', {
        tipoPessoa: 'PF', nomeOuRazaoSocial: 'Cliente do Painel', cpfOuCnpj: '52998224725', nascimento: '1990-01-01',
        telefone: '62999990000', email: 'painel@exemplo.com', endereco: 'Rua 1', cidade: 'Goianésia', uf: 'GO',
      })
    ).body.id;
    const tipo = (await admin.post('/api/tipos-servico', { nome: 'Fibra' })).body.id;
    const plano = (await admin.post('/api/planos', { nome: 'Fibra 300', descricao: 'Residencial', tipoServicoId: tipo })).body.id;
    const contratacao = (await atendente.post('/api/servicos-contratados', { clienteId, planoId: plano, enderecoInstalacao: 'Rua 1' })).body.id;

    const abrir = async () =>
      (await atendente.post('/api/ordens-servico', { clienteId, servicoContratadoId: contratacao, servicoSolicitado: 'Instalação', descricao: 'Teste.' }))
        .body.numero as string;
    const agendar = (numero: string, tecnico: bigint, prioridade: string) =>
      supervisor
        .post(`/api/ordens-servico/${numero}/agendamento`, { tecnicoId: tecnico.toString(), dataVisita: '2099-01-10', horarioVisita: '09:00', prioridade })
        .expect(200);

    // A: Agendada, alta prioridade, técnico 1, visita futura.
    numeros.A = await abrir();
    await agendar(numeros.A, ids.tecnico1, 'ALTA');
    // B: Agendada, técnico 1, visita de anteontem não iniciada (em atraso: mais de 1 dia). A API não aceita
    // visita no passado, então o cenário é montado no banco (como se o tempo tivesse passado).
    numeros.B = await abrir();
    await agendar(numeros.B, ids.tecnico1, 'MEDIA');
    await prisma.agendamento.update({ where: { ordem_servico_numero: numeros.B }, data: { data_visita: diasAtras(2) } });
    // C: Em Atendimento, alta prioridade, técnico 2.
    numeros.C = await abrir();
    await agendar(numeros.C, ids.tecnico2, 'ALTA');
    await tecnico2.post(`/api/ordens-servico/${numeros.C}/iniciar`).expect(200);
    // D: cancelada enquanto Aberta.
    numeros.D = await abrir();
    await atendente.post(`/api/ordens-servico/${numeros.D}/cancelar`, { justificativa: 'Desistiu' }).expect(200);
    // E: concluída pelo técnico 2 (alta prioridade, mas já não está pendente).
    numeros.E = await abrir();
    await agendar(numeros.E, ids.tecnico2, 'ALTA');
    await tecnico2.post(`/api/ordens-servico/${numeros.E}/iniciar`).expect(200);
    await tecnico2.post(`/api/ordens-servico/${numeros.E}/concluir`, { resultado: 'Ok', ...conclusaoAgora() }).expect(200);
    // F: Aberta (não entra em nenhum número do painel).
    numeros.F = await abrir();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Administrador vê os números de todas as OS e as listas de atenção', async () => {
    const r = (await admin.get('/api/painel').expect(200)).body;
    expect(r).toMatchObject({ agendadas: 2, concluidasNoMes: 1, canceladasNoMes: 1, altaPrioridadePendentes: 2, emAtraso: 1 });
    expect(r.referencia.mes).toBe(hojeNoFuso().slice(0, 7));
    expect(r.listas.emAtraso.map((o: { numero: string }) => o.numero)).toEqual([numeros.B]);
    expect(r.listas.emAtraso[0]).toMatchObject({ status: 'AGENDADA', horarioVisita: '09:00', cliente: 'Cliente do Painel' });
    expect(r.listas.altaPrioridade.map((o: { numero: string }) => o.numero).sort()).toEqual([numeros.A, numeros.C].sort());
  });

  it('Técnico vê só os números das OS atribuídas a ele', async () => {
    expect((await tecnico1.get('/api/painel').expect(200)).body).toMatchObject({
      agendadas: 2, concluidasNoMes: 0, canceladasNoMes: 0, altaPrioridadePendentes: 1, emAtraso: 1,
    });
    const r2 = (await tecnico2.get('/api/painel').expect(200)).body;
    expect(r2).toMatchObject({ agendadas: 0, concluidasNoMes: 1, canceladasNoMes: 0, altaPrioridadePendentes: 1, emAtraso: 0 });
    expect(r2.listas.altaPrioridade.map((o: { numero: string }) => o.numero)).toEqual([numeros.C]);
  });

  it('visita de ontem ainda não está em atraso; só depois de passar 1 dia', async () => {
    await prisma.agendamento.update({ where: { ordem_servico_numero: numeros.B }, data: { data_visita: diasAtras(1) } });
    expect((await admin.get('/api/painel').expect(200)).body.emAtraso).toBe(0);
    await prisma.agendamento.update({ where: { ordem_servico_numero: numeros.B }, data: { data_visita: diasAtras(2) } });
    expect((await admin.get('/api/painel').expect(200)).body.emAtraso).toBe(1);
  });

  it('OS Em Atendimento com a visita vencida há mais de 1 dia também está em atraso', async () => {
    await prisma.agendamento.update({ where: { ordem_servico_numero: numeros.C }, data: { data_visita: diasAtras(3) } });
    const r = (await admin.get('/api/painel').expect(200)).body;
    expect(r.emAtraso).toBe(2);
    expect(r.listas.emAtraso.map((o: { numero: string }) => o.numero).sort()).toEqual([numeros.B, numeros.C].sort());
    // Concluída com visita antiga não conta.
    await prisma.agendamento.update({ where: { ordem_servico_numero: numeros.E }, data: { data_visita: diasAtras(5) } });
    expect((await admin.get('/api/painel').expect(200)).body.emAtraso).toBe(2);
    await prisma.agendamento.update({ where: { ordem_servico_numero: numeros.C }, data: { data_visita: new Date('2099-01-10T00:00:00Z') } });
  });

  it('concluídas e canceladas contam só o mês corrente', async () => {
    const usuario = { funcionarioId: 1n, credencialId: 1n, sessaoId: 'x', nome: 'Admin', perfil: 'ADMINISTRADOR' as const, senhaTemporaria: false };
    const daquiDoisMeses = new Date(Date.now() + 62 * 24 * 3_600_000);
    const futuro = await app.get(PainelService).resumo(usuario, daquiDoisMeses);
    expect(futuro).toMatchObject({ concluidasNoMes: 0, canceladasNoMes: 0, agendadas: 2 });
  });

  it('exige sessão e senha definitiva', async () => {
    const anonimo = await new Navegador(app).preparar();
    await anonimo.get('/api/painel').expect(401);
    const novo = await criarFuncionario(app, { perfil: 'GESTOR', senhaTemporaria: true });
    const comTemporaria = await navegadorLogado(app, novo.email, novo.senha);
    expect((await comTemporaria.get('/api/painel').expect(403)).body.codigo).toBe('MSGE-29');
  });
});
