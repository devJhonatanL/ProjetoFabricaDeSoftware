import pg from 'pg';

/**
 * Verifica, no PostgreSQL de teste, que a migração inicial aplicou o esquema da
 * seção 6.8.1 da monografia com as restrições que o Prisma não representa:
 * gatilhos, FK composta e índices únicos com lower().
 *
 * Cada teste roda dentro de uma transação desfeita ao final, então nenhum dado
 * sintético fica no banco (o histórico não aceita DELETE).
 */
describe('Esquema do banco (migração 0001)', () => {
  let cliente: pg.Client;

  beforeAll(async () => {
    cliente = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await cliente.connect();
    // Não depende da ordem dos arquivos: outros testes e2e deixam dados no banco de teste.
    await cliente.query(`
      TRUNCATE material_utilizado, execucao, agendamento, historico_status, ordem_servico,
               servico_contratado, plano, tipo_servico, cliente, sessao, credencial_acesso,
               funcionario, contador_os RESTART IDENTITY CASCADE`);
  });

  afterAll(async () => {
    await cliente.end();
  });

  beforeEach(async () => {
    await cliente.query('BEGIN');
  });

  afterEach(async () => {
    await cliente.query('ROLLBACK');
  });

  async function id(sql: string, valores: unknown[] = []): Promise<string> {
    const { rows } = await cliente.query<{ id: string }>(sql, valores);
    return rows[0].id;
  }

  /** Executa um comando que deve falhar, sem abortar a transação do teste. */
  async function esperarErro(sql: string, valores: unknown[], mensagem: RegExp): Promise<void> {
    await cliente.query('SAVEPOINT tentativa');
    try {
      await cliente.query(sql, valores);
    } catch (erro) {
      await cliente.query('ROLLBACK TO SAVEPOINT tentativa');
      expect((erro as Error).message).toMatch(mensagem);
      return;
    }
    throw new Error(`O comando deveria ter sido rejeitado: ${sql}`);
  }

  async function criarBase(): Promise<{
    funcionarioId: string;
    clienteId: string;
    outroClienteId: string;
    planoId: string;
    contratacaoId: string;
  }> {
    const funcionarioId = await id(
      `INSERT INTO funcionario (codigo_interno, nome, cargo, telefone, email, perfil)
       VALUES ('FUN-9001', 'Ana Teste', 'Atendente', '62999990000', 'ana@teste.local', 'ATENDENTE')
       RETURNING id`,
    );
    const clienteId = await id(
      `INSERT INTO cliente (tipo_pessoa, nome_ou_razao_social, cpf_ou_cnpj, nascimento, telefone,
                            email, endereco, cidade, uf)
       VALUES ('PF', 'Cliente Teste', '52998224725', '1990-01-01', '62988887777',
               'cliente@teste.local', 'Rua A, 1', 'Goianésia', 'GO')
       RETURNING id`,
    );
    const outroClienteId = await id(
      `INSERT INTO cliente (tipo_pessoa, nome_ou_razao_social, cpf_ou_cnpj, telefone,
                            email, endereco, cidade, uf)
       VALUES ('PJ', 'Empresa Teste', '11222333000181', '62977776666',
               'empresa@teste.local', 'Av. B, 2', 'Goianésia', 'GO')
       RETURNING id`,
    );
    const tipoId = await id(`INSERT INTO tipo_servico (nome) VALUES ('Fibra Teste') RETURNING id`);
    const planoId = await id(
      `INSERT INTO plano (nome, descricao, tipo_servico_id)
       VALUES ('Plano Teste', 'Plano sintético', $1) RETURNING id`,
      [tipoId],
    );
    const contratacaoId = await id(
      `INSERT INTO servico_contratado (cliente_id, plano_id, endereco_instalacao)
       VALUES ($1, $2, 'Rua da Instalação, 10') RETURNING id`,
      [clienteId, planoId],
    );
    return { funcionarioId, clienteId, outroClienteId, planoId, contratacaoId };
  }

  async function abrirOs(numero: string, clienteId: string, contratacaoId: string): Promise<void> {
    await cliente.query(
      `INSERT INTO ordem_servico (numero, cliente_id, servico_contratado_id, servico_solicitado,
                                  descricao, endereco_atendimento)
       VALUES ($1, $2, $3, 'Instalação', 'Descrição sintética', 'Rua da Instalação, 10')`,
      [numero, clienteId, contratacaoId],
    );
  }

  it('cria as 12 tabelas do modelo e o contador de numeração da OS (migração 0005)', async () => {
    const { rows } = await cliente.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables
       WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
       ORDER BY tablename`,
    );
    expect(rows.map((linha) => linha.tablename)).toEqual([
      'agendamento',
      'cliente',
      'contador_os',
      'credencial_acesso',
      'execucao',
      'funcionario',
      'historico_status',
      'material_utilizado',
      'ordem_servico',
      'plano',
      'servico_contratado',
      'sessao',
      'tipo_servico',
    ]);
  });

  it('rejeita e-mail de funcionário repetido com outra caixa (índice lower)', async () => {
    await criarBase();
    await esperarErro(
      `INSERT INTO funcionario (codigo_interno, nome, cargo, telefone, email, perfil)
       VALUES ('FUN-9002', 'Outra Ana', 'Técnico', '62999990001', 'ANA@Teste.Local', 'TECNICO')`,
      [],
      /uq_funcionario_email/,
    );
  });

  it('copia o status inicial ABERTA e aceita OS com contratação ativa do próprio cliente', async () => {
    const base = await criarBase();
    await abrirOs('OS-2026-9001', base.clienteId, base.contratacaoId);

    const { rows } = await cliente.query<{ status: string }>(
      `SELECT status FROM ordem_servico WHERE numero = 'OS-2026-9001'`,
    );
    expect(rows[0].status).toBe('ABERTA');
  });

  it('rejeita OS com contratação de outro cliente (FK composta)', async () => {
    const base = await criarBase();
    await esperarErro(
      `INSERT INTO ordem_servico (numero, cliente_id, servico_contratado_id, servico_solicitado,
                                  descricao, endereco_atendimento)
       VALUES ('OS-2026-9002', $1, $2, 'Instalação', 'Descrição', 'Rua X')`,
      [base.outroClienteId, base.contratacaoId],
      /fk_os_contratacao_do_cliente/,
    );
  });

  it('rejeita OS com contratação inativa (gatilho MSGE-19)', async () => {
    const base = await criarBase();
    await cliente.query(`UPDATE servico_contratado SET status = 'INATIVO' WHERE id = $1`, [
      base.contratacaoId,
    ]);
    await esperarErro(
      `INSERT INTO ordem_servico (numero, cliente_id, servico_contratado_id, servico_solicitado,
                                  descricao, endereco_atendimento)
       VALUES ('OS-2026-9003', $1, $2, 'Instalação', 'Descrição', 'Rua X')`,
      [base.clienteId, base.contratacaoId],
      /MSGE-19/,
    );
  });

  it('bloqueia troca de cliente ou plano da contratação que já tem OS (gatilho MSGE-18)', async () => {
    const base = await criarBase();
    const outroPlanoId = await id(
      `INSERT INTO plano (nome, descricao, tipo_servico_id)
       SELECT 'Outro Plano Teste', 'Plano sintético 2', tipo_servico_id FROM plano WHERE id = $1
       RETURNING id`,
      [base.planoId],
    );
    await abrirOs('OS-2026-9004', base.clienteId, base.contratacaoId);

    await esperarErro(
      `UPDATE servico_contratado SET cliente_id = $1 WHERE id = $2`,
      [base.outroClienteId, base.contratacaoId],
      /MSGE-18/,
    );
    await esperarErro(
      `UPDATE servico_contratado SET plano_id = $1 WHERE id = $2`,
      [outroPlanoId, base.contratacaoId],
      /MSGE-18/,
    );
  });

  it('permite alterar o endereço da contratação sem mudar o endereço copiado na OS', async () => {
    const base = await criarBase();
    await abrirOs('OS-2026-9005', base.clienteId, base.contratacaoId);
    await cliente.query(
      `UPDATE servico_contratado SET endereco_instalacao = 'Endereço novo' WHERE id = $1`,
      [base.contratacaoId],
    );
    const { rows } = await cliente.query<{ endereco_atendimento: string }>(
      `SELECT endereco_atendimento FROM ordem_servico WHERE numero = 'OS-2026-9005'`,
    );
    expect(rows[0].endereco_atendimento).toBe('Rua da Instalação, 10');
  });

  it('aceita inclusão no histórico, mas bloqueia UPDATE e DELETE', async () => {
    const base = await criarBase();
    await abrirOs('OS-2026-9006', base.clienteId, base.contratacaoId);
    await cliente.query(
      `INSERT INTO historico_status (ordem_servico_numero, funcionario_id, status_anterior, status_novo)
       VALUES ('OS-2026-9006', $1, NULL, 'ABERTA')`,
      [base.funcionarioId],
    );

    await esperarErro(
      `UPDATE historico_status SET motivo_ou_observacoes = 'alterado'
       WHERE ordem_servico_numero = 'OS-2026-9006'`,
      [],
      /somente inclusao/,
    );
    await esperarErro(
      `DELETE FROM historico_status WHERE ordem_servico_numero = 'OS-2026-9006'`,
      [],
      /somente inclusao/,
    );
  });

  it('exige justificativa para gravar OS cancelada', async () => {
    const base = await criarBase();
    await abrirOs('OS-2026-9007', base.clienteId, base.contratacaoId);
    await esperarErro(
      `UPDATE ordem_servico SET status = 'CANCELADA' WHERE numero = 'OS-2026-9007'`,
      [],
      /ck_os_cancelamento/,
    );
  });
});
