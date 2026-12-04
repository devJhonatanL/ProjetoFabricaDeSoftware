import { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import type { App } from 'supertest/types.js';
import { extractText, getDocumentProxy } from 'unpdf';
import { PrismaService } from '../src/database/prisma.service.js';
import { Navegador, criarAppTeste, criarFuncionario, limparBanco, navegadorLogado } from './apoio.js';

/** Data e hora de conclusão no minuto atual (horário de Brasília), no formato da API. */
function conclusaoAgora() {
  const local = new Date(Date.now() - 3 * 3_600_000).toISOString();
  return { dataConclusao: local.slice(0, 10), horaConclusao: local.slice(11, 16) };
}

/** Lê o corpo binário da resposta (o supertest trata PDF como texto por padrão). */
function binario(res: request.Response, fim: (erro: Error | null, corpo: Buffer) => void): void {
  const partes: Buffer[] = [];
  res.on('data', (parte: Buffer) => partes.push(parte));
  res.on('end', () => fim(null, Buffer.concat(partes)));
}

async function textoDoPdf(conteudo: Buffer): Promise<{ texto: string; paginas: number }> {
  const pdf = await getDocumentProxy(new Uint8Array(conteudo));
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  return { texto: text, paginas: totalPages };
}

/** RF-06 / UC-21: relatório por período de abertura e status, com impressão e PDF. */
describe('Relatórios de OS (API + PostgreSQL de teste)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let admin: Navegador;
  let gestor: Navegador;
  let atendente: Navegador;
  let supervisor: Navegador;
  let tecnico: Navegador;
  let tecnicoId: bigint;
  let clienteId: string;
  let contratacaoId: string;

  beforeAll(async () => {
    app = await criarAppTeste();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await limparBanco(app);
    const entrar = async (perfil: NonNullable<Parameters<typeof criarFuncionario>[1]>['perfil']) => {
      const f = await criarFuncionario(app, { perfil });
      return { id: f.id, navegador: await navegadorLogado(app, f.email, f.senha) };
    };
    admin = (await entrar('ADMINISTRADOR')).navegador;
    gestor = (await entrar('GESTOR')).navegador;
    atendente = (await entrar('ATENDENTE')).navegador;
    supervisor = (await entrar('SUPERVISOR_TECNICO')).navegador;
    const t = await entrar('TECNICO');
    tecnico = t.navegador;
    tecnicoId = t.id;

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

  async function abrir(servico = 'Instalação'): Promise<string> {
    const r = await atendente.post('/api/ordens-servico', {
      clienteId,
      servicoContratadoId: contratacaoId,
      servicoSolicitado: servico,
      descricao: 'Descrição.',
    });
    expect(r.status).toBe(201);
    return r.body.numero as string;
  }

  /** Data de abertura controlada (horário de Brasília = UTC−3). */
  const abertaEm = (numero: string, iso: string) =>
    prisma.ordem_servico.update({ where: { numero }, data: { data_abertura: new Date(iso) } });

  /** Cenário: duas OS no período (uma concluída pelo fluxo real, uma cancelada) e duas fora dele. */
  async function cenario() {
    const concluida = await abrir('Instalação');
    await supervisor
      .post(`/api/ordens-servico/${concluida}/agendamento`, {
        tecnicoId: tecnicoId.toString(),
        dataVisita: '2099-11-05',
        horarioVisita: '09:00',
        prioridade: 'ALTA',
      })
      .expect(200);
    await tecnico.post(`/api/ordens-servico/${concluida}/iniciar`).expect(200);
    await tecnico.post(`/api/ordens-servico/${concluida}/concluir`, { resultado: 'Ok', ...conclusaoAgora() }).expect(200);
    // A API só aceita visita futura e conclusão até hoje; o cenário histórico é montado no banco.
    await prisma.agendamento.update({ where: { ordem_servico_numero: concluida }, data: { data_visita: new Date('2026-11-05T00:00:00Z') } });
    await prisma.execucao.update({ where: { ordem_servico_numero: concluida }, data: { data_conclusao: new Date('2026-11-05T13:00:00Z') } }); // 05/11 10:00
    const cancelada = await abrir('Reparo');
    await atendente.post(`/api/ordens-servico/${cancelada}/cancelar`, { justificativa: 'Desistência' }).expect(200);
    const antes = await abrir('Mudança de endereço');
    const depois = await abrir('Reparo');

    await abertaEm(concluida, '2026-11-01T03:00:00Z'); // 01/11 00:00 — limite inicial
    await abertaEm(cancelada, '2026-12-01T02:59:00Z'); // 30/11 23:59 — limite final
    await abertaEm(antes, '2026-11-01T02:59:00Z'); // 31/10 23:59 — fora
    await abertaEm(depois, '2026-12-01T03:00:00Z'); // 01/12 00:00 — fora
    return { concluida, cancelada, antes, depois };
  }

  const periodo = 'dataInicial=2026-11-01&dataFinal=2026-11-30';

  describe('consulta (UC-21, fluxo principal)', () => {
    it('lista as OS pela data de abertura com os dois dias-limite incluídos, com totais por status', async () => {
      const { concluida, cancelada } = await cenario();

      const resposta = await gestor.get(`/api/relatorios/ordens-servico?${periodo}`).expect(200);

      expect(resposta.body.filtros).toEqual({ dataInicial: '2026-11-01', dataFinal: '2026-11-30', status: null });
      expect(resposta.body.itens.map((o: { numero: string }) => o.numero)).toEqual([concluida, cancelada]);
      expect(resposta.body.totais).toEqual({
        ABERTA: 0,
        AGENDADA: 0,
        EM_ATENDIMENTO: 0,
        CONCLUIDA: 1,
        CANCELADA: 1,
      });
      expect(resposta.body.total).toBe(2);
      expect(resposta.body.itens[0]).toMatchObject({
        cliente: 'José da Silva',
        servicoSolicitado: 'Instalação',
        status: 'CONCLUIDA',
        prioridade: 'ALTA',
        tecnico: expect.any(String),
        dataConclusao: '2026-11-05',
        horaConclusao: '10:00',
      });
    });

    it('filtro de status: lista e totais refletem o mesmo filtro', async () => {
      const { concluida } = await cenario();
      const resposta = await admin.get(`/api/relatorios/ordens-servico?${periodo}&status=CONCLUIDA`).expect(200);
      expect(resposta.body.itens.map((o: { numero: string }) => o.numero)).toEqual([concluida]);
      expect(resposta.body.totais.CANCELADA).toBe(0);
      expect(resposta.body.total).toBe(1);

      const todos = await admin.get(`/api/relatorios/ordens-servico?${periodo}&status=TODOS`).expect(200);
      expect(todos.body.total).toBe(2);
    });

    it('resultado vazio: MSGE-27, lista vazia e totais zerados', async () => {
      const resposta = await gestor.get('/api/relatorios/ordens-servico?dataInicial=2025-01-01&dataFinal=2025-01-31').expect(200);
      expect(resposta.body).toMatchObject({ itens: [], total: 0, codigo: 'MSGE-27' });
      expect(Object.values(resposta.body.totais)).toEqual([0, 0, 0, 0, 0]);
    });

    it('período invertido ou data inválida: MSGE-14; datas ausentes: MSGE-01', async () => {
      const invertido = await gestor.get('/api/relatorios/ordens-servico?dataInicial=2026-12-01&dataFinal=2026-11-01').expect(400);
      expect(invertido.body).toMatchObject({ codigo: 'MSGE-14', campo: 'dataInicial' });

      const invalida = await gestor.get('/api/relatorios/ordens-servico?dataInicial=2026-02-30&dataFinal=2026-03-01').expect(400);
      expect(invalida.body).toMatchObject({ codigo: 'MSGE-14' });

      const ausentes = await gestor.get('/api/relatorios/ordens-servico').expect(400);
      expect(Object.fromEntries(ausentes.body.erros.map((e: { campo: string; codigo: string }) => [e.campo, e.codigo]))).toEqual({
        dataInicial: 'MSGE-01',
        dataFinal: 'MSGE-01',
      });

      await gestor.get(`/api/relatorios/ordens-servico?${periodo}&status=REPROVADA`).expect(400);
    });
  });

  describe('PDF (UC-21, FA-01)', () => {
    it('gera o PDF com os mesmos filtros, totais e OS da consulta', async () => {
      const { concluida, cancelada, antes, depois } = await cenario();
      const consulta = (await gestor.get(`/api/relatorios/ordens-servico?${periodo}`)).body;

      const resposta = await gestor.get(`/api/relatorios/ordens-servico/pdf?${periodo}`).buffer(true).parse(binario).expect(200);

      expect(resposta.headers['content-type']).toBe('application/pdf');
      expect(resposta.headers['content-disposition']).toBe('attachment; filename="relatorio-os_2026-11-01_a_2026-11-30.pdf"');
      const { texto } = await textoDoPdf(resposta.body as Buffer);
      expect(texto).toContain('Relatório de ordens de serviço');
      expect(texto).toContain('01/11/2026 a 30/11/2026');
      expect(texto).toContain('Status: Todos');
      expect(texto).toContain(`Total: ${consulta.total}`);
      expect(texto).toContain('Concluída: 1');
      expect(texto).toContain('Cancelada: 1');
      for (const numero of [concluida, cancelada]) expect(texto).toContain(numero);
      for (const numero of [antes, depois]) expect(texto).not.toContain(numero);
    });

    it('com filtro de status, o PDF mostra o status escolhido e só as OS dele', async () => {
      const { concluida, cancelada } = await cenario();
      const resposta = await admin
        .get(`/api/relatorios/ordens-servico/pdf?${periodo}&status=CANCELADA`)
        .buffer(true)
        .parse(binario)
        .expect(200);
      const { texto } = await textoDoPdf(resposta.body as Buffer);
      expect(texto).toContain('Status: Cancelada');
      expect(texto).toContain(cancelada);
      expect(texto).not.toContain(concluida);
    });

    it('inclui todas as OS, além da primeira página (paridade com a consulta)', async () => {
      const numeros: string[] = [];
      for (let i = 0; i < 45; i++) numeros.push(await abrir(`Serviço ${i}`));
      await prisma.ordem_servico.updateMany({ data: { data_abertura: new Date('2026-11-10T15:00:00Z') } });

      const consulta = (await gestor.get(`/api/relatorios/ordens-servico?${periodo}`)).body;
      const resposta = await gestor.get(`/api/relatorios/ordens-servico/pdf?${periodo}`).buffer(true).parse(binario).expect(200);
      const { texto, paginas } = await textoDoPdf(resposta.body as Buffer);

      expect(consulta.total).toBe(45);
      // 45 linhas em A4 paisagem ocupam 2 páginas; mais que isso indicaria páginas em branco (rodapé).
      expect(paginas).toBe(2);
      expect(texto).toContain(`Página ${paginas} de ${paginas}`);
      for (const numero of numeros) expect(texto).toContain(numero);
    });

    it('resultado vazio gera PDF com a mensagem MSGE-27', async () => {
      const resposta = await gestor
        .get('/api/relatorios/ordens-servico/pdf?dataInicial=2025-01-01&dataFinal=2025-01-31')
        .buffer(true)
        .parse(binario)
        .expect(200);
      const { texto } = await textoDoPdf(resposta.body as Buffer);
      expect(texto).toContain('Nenhum registro encontrado para os filtros informados.');
      expect(texto).toContain('Total: 0');
    });

    it('filtro inválido no PDF responde 400 em JSON (MSGE-14), sem arquivo', async () => {
      const resposta = await gestor.get('/api/relatorios/ordens-servico/pdf?dataInicial=2026-12-01&dataFinal=2026-11-01').expect(400);
      expect(resposta.headers['content-type']).toContain('application/json');
      expect(resposta.body).toMatchObject({ codigo: 'MSGE-14' });
    });
  });

  describe('autorização', () => {
    it.each(['ATENDENTE', 'SUPERVISOR_TECNICO', 'TECNICO'] as const)(
      '%s não consulta nem exporta relatórios (403 MSGE-07)',
      async (perfil) => {
        const navegador = { ATENDENTE: atendente, SUPERVISOR_TECNICO: supervisor, TECNICO: tecnico }[perfil];
        const consulta = await navegador.get(`/api/relatorios/ordens-servico?${periodo}`).expect(403);
        expect(consulta.body).toMatchObject({ codigo: 'MSGE-07' });
        await navegador.get(`/api/relatorios/ordens-servico/pdf?${periodo}`).expect(403);
      },
    );

    it('a consulta não altera nenhuma OS', async () => {
      const { concluida } = await cenario();
      const antes = await prisma.ordem_servico.findMany({ orderBy: { numero: 'asc' } });
      await gestor.get(`/api/relatorios/ordens-servico?${periodo}`).expect(200);
      await gestor.get(`/api/relatorios/ordens-servico/pdf?${periodo}`).buffer(true).parse(binario).expect(200);
      expect(await prisma.ordem_servico.findMany({ orderBy: { numero: 'asc' } })).toEqual(antes);
      expect(concluida).toBeTruthy();
    });
  });
});
