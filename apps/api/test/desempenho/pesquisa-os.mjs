// RNF de desempenho (Etapa 10): pesquisa de OS em até 2 segundos com 1.000
// OS cadastradas e 10 usuários simultâneos, pela pilha real (nginx → API → banco).
//
// Uso, em apps/api, com o Compose no ar:
//   node test/desempenho/pesquisa-os.mjs            (popula, mede e limpa)
//   node test/desempenho/pesquisa-os.mjs --manter   (mantém os dados sintéticos)
//   node test/desempenho/pesquisa-os.mjs --limpar   (só remove os dados sintéticos)
//
// Recusa-se a rodar se o banco já tiver funcionários ou OS: nunca mistura os
// dados sintéticos com dados reais. Banco: DATABASE_URL do .env da raiz.
import bcrypt from 'bcryptjs';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import pg from 'pg';

const raizEnv = new URL('../../../../.env', import.meta.url);
if (existsSync(raizEnv)) process.loadEnvFile(raizEnv);
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8080/api';
const TOTAL_OS = 1000;
const USUARIOS = 10;
const PESQUISAS_POR_USUARIO = 20;
const LIMITE_MS = 2000;
const SENHA = 'Desempenho#2026'; // sintética, só para este teste
const MARCA = 'desempenho.teste';

const banco = new pg.Client({ connectionString: process.env.DATABASE_URL });
await banco.connect();

async function limpar() {
  await banco.query(`TRUNCATE material_utilizado, execucao, agendamento, historico_status, ordem_servico,
    servico_contratado, plano, tipo_servico, cliente, sessao, credencial_acesso, funcionario, contador_os
    RESTART IDENTITY CASCADE`);
  await banco.query(`ALTER SEQUENCE seq_funcionario_codigo_interno RESTART`);
}

if (process.argv.includes('--limpar')) {
  const { rows } = await banco.query(`SELECT count(*)::int AS n FROM funcionario WHERE email NOT LIKE '%@${MARCA}'`);
  if (rows[0].n > 0) throw new Error('Há funcionários que não são do teste de desempenho: limpeza recusada.');
  await limpar();
  console.log('Dados sintéticos removidos.');
  await banco.end();
  process.exit(0);
}

const { rows: contagem } = await banco.query(
  `SELECT (SELECT count(*) FROM funcionario)::int AS f, (SELECT count(*) FROM ordem_servico)::int AS o`,
);
if (contagem[0].f > 0 || contagem[0].o > 0) {
  console.error('Recusado: o banco já tem funcionários ou OS. Rode em um banco vazio.');
  process.exit(1);
}

// ---------- Dados sintéticos ----------
function cpfValido(base9) {
  const d = base9.split('').map(Number);
  for (const n of [9, 10]) {
    const soma = d.slice(0, n).reduce((s, v, i) => s + v * (n + 1 - i), 0);
    d.push(((soma * 10) % 11) % 10);
  }
  return d.join('');
}

const perfis = [
  'ADMINISTRADOR', 'ATENDENTE', 'ATENDENTE', 'ATENDENTE', 'SUPERVISOR_TECNICO',
  'SUPERVISOR_TECNICO', 'GESTOR', 'GESTOR', 'TECNICO', 'TECNICO',
];
const hash = await bcrypt.hash(SENHA, 10);
const STATUS = ['ABERTA', 'AGENDADA', 'EM_ATENDIMENTO', 'CONCLUIDA', 'CANCELADA'];
const PRIORIDADES = ['BAIXA', 'MEDIA', 'ALTA'];

const inicio = performance.now();
await banco.query('BEGIN');
const funcionarios = [];
for (const [i, perfil] of perfis.entries()) {
  const { rows } = await banco.query(
    `INSERT INTO funcionario (nome, cargo, telefone, email, perfil)
     VALUES ($1, 'Cargo sintético', '62999990000', $2, $3) RETURNING id`,
    [`Usuário Sintético ${i + 1}`, `usuario${i + 1}@${MARCA}`, perfil],
  );
  await banco.query(`INSERT INTO credencial_acesso (funcionario_id, senha_hash, senha_temporaria) VALUES ($1, $2, false)`, [
    rows[0].id,
    hash,
  ]);
  funcionarios.push({ id: rows[0].id, perfil, email: `usuario${i + 1}@${MARCA}` });
}
const tecnicos = funcionarios.filter((f) => f.perfil === 'TECNICO');
const atendente = funcionarios.find((f) => f.perfil === 'ATENDENTE');

const { rows: tipo } = await banco.query(`INSERT INTO tipo_servico (nome) VALUES ('Internet sintética') RETURNING id`);
const { rows: plano } = await banco.query(
  `INSERT INTO plano (nome, descricao, tipo_servico_id) VALUES ('Plano sintético 300', 'Plano para teste de desempenho', $1) RETURNING id`,
  [tipo[0].id],
);

const contratacoes = [];
for (let c = 1; c <= 100; c++) {
  const { rows } = await banco.query(
    `INSERT INTO cliente (tipo_pessoa, nome_ou_razao_social, cpf_ou_cnpj, nascimento, telefone, email, endereco, cidade, uf)
     VALUES ('PF', $1, $2, '1990-01-01', '62988880000', $3, 'Rua Sintética, 1', 'Goianésia', 'GO') RETURNING id`,
    [`Cliente Sintético ${String(c).padStart(3, '0')}`, cpfValido(String(100000000 + c * 7919).slice(0, 9)), `cliente${c}@${MARCA}`],
  );
  const { rows: sc } = await banco.query(
    `INSERT INTO servico_contratado (cliente_id, plano_id, endereco_instalacao) VALUES ($1, $2, $3) RETURNING id`,
    [rows[0].id, plano[0].id, `Rua Sintética, ${c}, Goianésia - GO`],
  );
  contratacoes.push({ cliente: rows[0].id, id: sc[0].id, endereco: `Rua Sintética, ${c}, Goianésia - GO` });
}

const numeros = [];
for (let i = 0; i < TOTAL_OS; i++) {
  const sc = contratacoes[i % contratacoes.length];
  const status = STATUS[i % STATUS.length];
  // Aberturas espalhadas de 01/01/2026 a 28/11/2026.
  const abertura = new Date(Date.UTC(2026, 0, 1, 12) + Math.floor((i / TOTAL_OS) * 331) * 86_400_000);
  const prioridade = status === 'ABERTA' ? null : PRIORIDADES[i % 3];
  const { rows } = await banco.query(
    `INSERT INTO ordem_servico (numero, cliente_id, servico_contratado_id, servico_solicitado, descricao, prioridade,
       status, data_abertura, endereco_atendimento, justificativa_cancelamento)
     VALUES (fn_proximo_numero_os(), $1, $2, 'Instalação', 'Descrição sintética', $3, $4, $5, $6, $7) RETURNING numero`,
    [sc.cliente, sc.id, prioridade, status, abertura, sc.endereco, status === 'CANCELADA' ? 'Cancelamento sintético' : null],
  );
  const numero = rows[0].numero;
  numeros.push(numero);
  await banco.query(
    `INSERT INTO historico_status (ordem_servico_numero, funcionario_id, status_anterior, status_novo, data_hora)
     VALUES ($1, $2, NULL, 'ABERTA', $3)`,
    [numero, atendente.id, abertura],
  );
  if (status !== 'ABERTA' && status !== 'CANCELADA') {
    await banco.query(
      `INSERT INTO agendamento (ordem_servico_numero, tecnico_id, data_visita, horario_visita) VALUES ($1, $2, $3, '09:00')`,
      [numero, tecnicos[i % 2].id, abertura],
    );
  }
  if (['EM_ATENDIMENTO', 'CONCLUIDA'].includes(status)) {
    await banco.query(
      `INSERT INTO execucao (ordem_servico_numero, inicio, resultado, data_conclusao) VALUES ($1, $2, $3, $4)`,
      [numero, abertura, status === 'CONCLUIDA' ? 'Concluída' : null, status === 'CONCLUIDA' ? abertura : null],
    );
  }
  if (status !== 'ABERTA') {
    await banco.query(
      `INSERT INTO historico_status (ordem_servico_numero, funcionario_id, status_anterior, status_novo, data_hora)
       VALUES ($1, $2, 'ABERTA', $3, $4)`,
      [numero, funcionarios[0].id, status, abertura],
    );
  }
}
await banco.query('COMMIT');
console.log(`Dados sintéticos: ${funcionarios.length} usuários, 100 clientes, ${TOTAL_OS} OS (${Math.round(performance.now() - inicio)} ms).`);

// ---------- Cliente HTTP com cookie de sessão e XSRF ----------
async function entrar(email) {
  const jar = new Map();
  const guardar = (r) => {
    for (const c of r.headers.getSetCookie()) {
      const [par] = c.split(';');
      const i = par.indexOf('=');
      jar.set(par.slice(0, i), par.slice(i + 1));
    }
  };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  guardar(await fetch(`${BASE}/saude`));
  const r = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { cookie: cookie(), 'content-type': 'application/json', 'x-xsrf-token': jar.get('XSRF-TOKEN') },
    body: JSON.stringify({ email, senha: SENHA }),
  });
  guardar(r);
  if (r.status !== 200) throw new Error(`login de ${email} falhou: ${r.status} ${await r.text()}`);
  return async (caminho) => {
    const t0 = performance.now();
    const resposta = await fetch(`${BASE}${caminho}`, { headers: { cookie: cookie() } });
    const corpo = await resposta.json();
    return { ms: performance.now() - t0, status: resposta.status, corpo };
  };
}

const sessoes = [];
for (const f of funcionarios) sessoes.push({ ...f, get: await entrar(f.email) });
if (sessoes.length !== USUARIOS) throw new Error(`esperava ${USUARIOS} usuários conectados, há ${sessoes.length}`);

// Pesquisas variadas do UC-11: sem filtro, por número, por cliente, por status,
// por período, combinadas e páginas profundas.
function pesquisa(k) {
  const n = numeros[(k * 37) % numeros.length];
  const opcoes = [
    '/ordens-servico',
    `/ordens-servico?numero=${n}`,
    `/ordens-servico?cliente=${encodeURIComponent('Sintético 0' + String(k % 99).padStart(2, '0'))}`,
    `/ordens-servico?status=${STATUS[k % STATUS.length]}`,
    '/ordens-servico?dataInicial=2026-03-01&dataFinal=2026-03-31',
    `/ordens-servico?status=CONCLUIDA&dataInicial=2026-01-01&dataFinal=2026-11-30&pagina=${1 + (k % 5)}`,
    `/ordens-servico?pagina=${1 + (k % 50)}&tamanho=20`,
    '/ordens-servico?tamanho=100',
    `/ordens-servico/${n}`,
    `/ordens-servico?cliente=${encodeURIComponent('cliente sintético')}`,
  ];
  return opcoes[k % opcoes.length];
}

const amostras = [];
const erros = [];
const t0 = performance.now();
await Promise.all(
  sessoes.map(async (s, u) => {
    for (let k = 0; k < PESQUISAS_POR_USUARIO; k++) {
      const caminho = pesquisa(u * PESQUISAS_POR_USUARIO + k);
      const r = await s.get(caminho);
      // Técnico pode receber 403 no detalhe de OS que não é dele (regra de acesso); conta como resposta válida.
      const esperado = r.status === 200 || (s.perfil === 'TECNICO' && r.status === 403 && caminho.split('?')[0].split('/').length === 3);
      if (!esperado) erros.push(`${s.perfil} ${caminho} → ${r.status}`);
      amostras.push({ ms: r.ms, perfil: s.perfil, caminho });
    }
  }),
);
const duracao = performance.now() - t0;

// Regra de acesso sob carga: a lista do Técnico só tem OS atribuídas a ele.
const tecnico = sessoes.find((s) => s.perfil === 'TECNICO');
const listaTecnico = await tecnico.get('/ordens-servico?tamanho=100');
const totalAtribuidas = (
  await banco.query(`SELECT count(*)::int AS n FROM agendamento WHERE tecnico_id = $1`, [tecnico.id])
).rows[0].n;
if (listaTecnico.corpo.total !== totalAtribuidas) erros.push(`técnico viu ${listaTecnico.corpo.total}, esperado ${totalAtribuidas}`);
const totalGeral = (await sessoes[0].get('/ordens-servico')).corpo.total;
if (totalGeral !== TOTAL_OS) erros.push(`total geral ${totalGeral}, esperado ${TOTAL_OS}`);

const tempos = amostras.map((a) => a.ms).sort((a, b) => a - b);
const pct = (p) => tempos[Math.min(tempos.length - 1, Math.ceil((p / 100) * tempos.length) - 1)];
const lenta = amostras.reduce((a, b) => (b.ms > a.ms ? b : a));
const resumo = {
  osCadastradas: totalGeral,
  usuariosSimultaneos: sessoes.length,
  requisicoes: amostras.length,
  duracaoTotalMs: Math.round(duracao),
  mediaMs: Math.round(tempos.reduce((a, b) => a + b, 0) / tempos.length),
  p50Ms: Math.round(pct(50)),
  p95Ms: Math.round(pct(95)),
  maximoMs: Math.round(tempos.at(-1)),
  maisLenta: `${lenta.perfil} ${lenta.caminho}`,
  limiteMs: LIMITE_MS,
  osDoTecnico: `${listaTecnico.corpo.total} (atribuídas: ${totalAtribuidas})`,
};
console.log(JSON.stringify(resumo, null, 2));

if (!process.argv.includes('--manter')) await limpar();
await banco.end();

if (erros.length) {
  console.error('FALHA:\n' + erros.join('\n'));
  process.exit(1);
}
if (resumo.maximoMs > LIMITE_MS) {
  console.error(`FALHA: a pesquisa mais lenta levou ${resumo.maximoMs} ms (limite ${LIMITE_MS} ms).`);
  process.exit(1);
}
console.log(`OK: todas as ${amostras.length} pesquisas responderam em até ${LIMITE_MS} ms.`);
