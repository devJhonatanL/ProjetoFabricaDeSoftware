import { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import type { App } from 'supertest/types.js';
import { extractText, getDocumentProxy } from 'unpdf';
import { hojeNoFuso } from '../src/common/datas.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

function binario(res: request.Response, fim: (erro: Error | null, corpo: Buffer) => void): void {
  const partes: Buffer[] = [];
  res.on('data', (parte: Buffer) => partes.push(parte));
  res.on('end', () => fim(null, Buffer.concat(partes)));
}

/** Data e hora de conclusão no minuto atual (horário de Brasília), no formato da API. */
function conclusaoAgora() {
  const local = new Date(Date.now() - 3 * 3_600_000).toISOString();
  return { dataConclusao: local.slice(0, 10), horaConclusao: local.slice(11, 16) };
}

/**
 * Etapa 10: fluxo ponta a ponta, do login ao relatório, atravessando todos os
 * módulos pela API real e cada perfil fazendo só a sua parte.
 */
describe('Fluxo completo do sistema (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
    await limparBanco(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('login → equipe → cliente → contratação → OS → agenda → execução → aprovação → relatório e PDF', async () => {
    const hoje = hojeNoFuso();

    // 1. O Administrador (criado pelo script inicial) entra e cadastra a equipe com senhas temporárias.
    const inicial = await criarFuncionario(app, { perfil: 'ADMINISTRADOR' });
    const admin = await navegadorLogado(app, inicial.email, inicial.senha);
    const equipe: Record<string, { id: string; email: string; navegador?: Navegador }> = {};
    for (const perfil of ['ATENDENTE', 'SUPERVISOR_TECNICO', 'TECNICO', 'GESTOR'] as const) {
      const email = `${perfil.toLowerCase()}@fluxo.teste`;
      const r = await admin
        .post('/api/funcionarios', {
          nome: `Pessoa ${perfil}`,
          cargo: 'Cargo do fluxo',
          telefone: '(62) 99876-5432',
          email,
          perfil,
          senhaTemporaria: 'Temporaria#1',
        })
        .expect(201);
      equipe[perfil] = { id: r.body.id as string, email };
    }

    // 2. Cada um entra, é barrado até trocar a senha temporária e depois opera.
    for (const membro of Object.values(equipe)) {
      const n = await navegadorLogado(app, membro.email, 'Temporaria#1');
      const barrado = await n.get('/api/ordens-servico').expect(403);
      expect(barrado.body.codigo).toBe('MSGE-29');
      await n.post('/api/auth/trocar-senha', { novaSenha: 'Definitiva#2026', confirmacao: 'Definitiva#2026' }).expect(200);
      membro.navegador = n;
    }
    const atendente = equipe.ATENDENTE.navegador!;
    const supervisor = equipe.SUPERVISOR_TECNICO.navegador!;
    const tecnico = equipe.TECNICO.navegador!;
    const gestor = equipe.GESTOR.navegador!;
    await tecnico.get('/api/ordens-servico').expect(200);

    // 3. Catálogo (Administrador), cliente e duas contratações em endereços diferentes (Atendente).
    const tipo = (await admin.post('/api/tipos-servico', { nome: 'Fibra Óptica' }).expect(201)).body.id;
    const plano = (await admin.post('/api/planos', { nome: 'Fibra 500', descricao: 'Residencial', tipoServicoId: tipo }).expect(201)).body.id;
    const clienteId = (
      await atendente
        .post('/api/clientes', {
          tipoPessoa: 'PF',
          nomeOuRazaoSocial: 'Ana Fluxo Completo',
          cpfOuCnpj: '529.982.247-25',
          nascimento: '1988-04-10',
          telefone: '(62) 98888-7777',
          email: 'ana@fluxo.teste',
          endereco: 'Rua do Cadastro, 1',
          cidade: 'Goianésia',
          uf: 'GO',
        })
        .expect(201)
    ).body.id;
    await atendente
      .post('/api/servicos-contratados', { clienteId, planoId: plano, enderecoInstalacao: 'Rua A, 10' })
      .expect(201);
    const segunda = (
      await atendente
        .post('/api/servicos-contratados', { clienteId, planoId: plano, enderecoInstalacao: 'Avenida B, 20' })
        .expect(201)
    ).body.id;

    // 4. Abertura da OS na segunda contratação: endereço copiado.
    const aberta = await atendente
      .post('/api/ordens-servico', {
        clienteId,
        servicoContratadoId: segunda,
        servicoSolicitado: 'Instalação',
        descricao: 'Instalar fibra na avenida.',
      })
      .expect(201);
    const numero = aberta.body.numero as string;
    expect(numero).toMatch(/^OS-\d{4}-0001$/);
    expect((await atendente.get(`/api/ordens-servico/${numero}`).expect(200)).body.enderecoAtendimento).toBe('Avenida B, 20');

    // O Técnico ainda não vê a OS; o Gestor não pode agendar.
    expect((await tecnico.get('/api/ordens-servico').expect(200)).body.total).toBe(0);
    await gestor
      .post(`/api/ordens-servico/${numero}/agendamento`, {
        tecnicoId: equipe.TECNICO.id,
        dataVisita: '2099-01-10',
        horarioVisita: '09:00',
        prioridade: 'ALTA',
      })
      .expect(403);

    // 5. Agendamento e reagendamento (Supervisor técnico).
    await supervisor
      .post(`/api/ordens-servico/${numero}/agendamento`, {
        tecnicoId: equipe.TECNICO.id,
        dataVisita: '2099-01-10',
        horarioVisita: '09:00',
        prioridade: 'MEDIA',
      })
      .expect(200);
    await supervisor
      .patch(`/api/ordens-servico/${numero}/agendamento`, {
        tecnicoId: equipe.TECNICO.id,
        dataVisita: '2099-01-12',
        horarioVisita: '14:00',
        prioridade: 'ALTA',
        motivo: 'Cliente pediu outra data',
      })
      .expect(200);
    expect(await prisma.agendamento.count({ where: { ordem_servico_numero: numero } })).toBe(1);
    expect((await tecnico.get('/api/ordens-servico').expect(200)).body.itens.map((i: { numero: string }) => i.numero)).toEqual([numero]);

    // 6. Execução pelo técnico atribuído, com materiais, e conclusão direta (o fluxo de aprovação foi retirado).
    await tecnico.post(`/api/ordens-servico/${numero}/iniciar`).expect(200);
    await tecnico
      .put(`/api/ordens-servico/${numero}/execucao`, {
        atividades: 'Passagem de cabo e configuração da ONU.',
        resultado: 'Fibra instalada e sinal validado.',
        ...conclusaoAgora(),
        materiais: [
          { descricao: 'Cabo drop', quantidade: 35.5, unidade: 'm' },
          { descricao: 'ONU', quantidade: 1 },
        ],
      })
      .expect(200);
    // 7. O Supervisor não conclui; o técnico conclui com o que já registrou.
    await supervisor.post(`/api/ordens-servico/${numero}/concluir`, {}).expect(403);
    await tecnico.post(`/api/ordens-servico/${numero}/concluir`, {}).expect(200);

    // Concluída é final: o Atendente não cancela e nada muda.
    const recusa = await atendente.post(`/api/ordens-servico/${numero}/cancelar`, { justificativa: 'Tentativa indevida' }).expect(409);
    expect(recusa.body.codigo).toBe('MSGE-15');
    // Gestor não tem permissão de transição alguma.
    await gestor.post(`/api/ordens-servico/${numero}/iniciar`).expect(403);
    const final = (await admin.get(`/api/ordens-servico/${numero}`).expect(200)).body;
    expect(final.status).toBe('CONCLUIDA');
    expect(final.execucao).toMatchObject({ resultado: 'Fibra instalada e sinal validado.', dataConclusao: hoje, horaConclusao: expect.stringMatching(/^\d{2}:\d{2}$/) });
    expect(final.execucao.materiais).toEqual([
      { descricao: 'Cabo drop', quantidade: '35.5', unidade: 'm' },
      { descricao: 'ONU', quantidade: '1', unidade: null },
    ]);
    expect(final.historico.map((h: { statusNovo: string }) => h.statusNovo)).toEqual([
      'ABERTA',
      'AGENDADA',
      'AGENDADA', // reagendamento
      'EM_ATENDIMENTO',
      'CONCLUIDA',
    ]);
    expect(final.historico[2].motivoOuObservacoes).toContain('Cliente pediu outra data');

    // 8. Uma segunda OS, cancelada pelo Atendente enquanto Aberta.
    const outra = (
      await atendente
        .post('/api/ordens-servico', { clienteId, servicoContratadoId: segunda, servicoSolicitado: 'Reparo', descricao: 'Sem sinal.' })
        .expect(201)
    ).body.numero as string;
    await atendente.post(`/api/ordens-servico/${outra}/cancelar`, { justificativa: 'Cliente resolveu sozinho' }).expect(200);

    // 9. Relatório do dia (Gestor): lista, totais e PDF com os mesmos dados; Atendente não acessa.
    const periodo = `dataInicial=${hoje}&dataFinal=${hoje}`;
    await atendente.get(`/api/relatorios/ordens-servico?${periodo}`).expect(403);
    const relatorio = (await gestor.get(`/api/relatorios/ordens-servico?${periodo}`).expect(200)).body;
    expect(relatorio.total).toBe(2);
    expect(relatorio.totais).toMatchObject({ CONCLUIDA: 1, CANCELADA: 1, ABERTA: 0 });
    const concluidaNoRelatorio = relatorio.itens.find((i: { numero: string }) => i.numero === numero);
    expect(concluidaNoRelatorio).toMatchObject({ status: 'CONCLUIDA', tecnico: 'Pessoa TECNICO', dataConclusao: hoje });

    const pdf = await gestor.get(`/api/relatorios/ordens-servico/pdf?${periodo}`).buffer(true).parse(binario).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf.body as Buffer)), { mergePages: true });
    expect(text).toContain(numero);
    expect(text).toContain(outra);
    expect(text).toContain('Pessoa TECNICO');

    // 10. Saída: a sessão deixa de valer.
    await gestor.post('/api/auth/logout').expect(204);
    await gestor.get('/api/ordens-servico').expect(401);
  });
});
