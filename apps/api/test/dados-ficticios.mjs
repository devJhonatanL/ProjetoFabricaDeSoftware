// Base de dados fictícia para testar e demonstrar o sistema pela interface.
//
// Uso, em apps/api, com o banco do Compose no ar (DATABASE_URL do .env da raiz):
//   node test/dados-ficticios.mjs            popula o banco (precisa estar sem clientes e sem OS)
//   node test/dados-ficticios.mjs --limpar   apaga tudo, se todos os funcionários forem fictícios
//
// Todos os dados são inventados: nomes, documentos (CPF/CNPJ com dígitos
// verificadores válidos, mas sem relação com pessoas reais), e-mails no domínio
// reservado exemplo.com e telefones. As datas são relativas ao dia da execução,
// e o histórico de cada OS segue as transições e os textos que o próprio sistema
// grava.
import bcrypt from 'bcryptjs';
import { existsSync } from 'node:fs';
import pg from 'pg';

const raizEnv = new URL('../../../.env', import.meta.url);
if (existsSync(raizEnv)) process.loadEnvFile(raizEnv);
const DOMINIO = 'exemplo.com';
const SENHA = 'Teste@2026';
const SENHA_TEMPORARIA = 'Temporaria@2026';

const banco = new pg.Client({ connectionString: process.env.DATABASE_URL });
await banco.connect();
const um = async (sql, params) => (await banco.query(sql, params)).rows[0];

// ---------------------------------------------------------------- limpeza
// Apaga clientes, catálogo, contratações e OS, e os funcionários fictícios (@exemplo.com).
// Funcionários reais (como o Administrador criado pelo script) são mantidos.
if (process.argv.includes('--limpar')) {
  const { n } = await um(`SELECT count(*)::int AS n FROM cliente WHERE email NOT LIKE '%@${DOMINIO}'`);
  if (n > 0) {
    console.error(`Recusado: há ${n} cliente(s) fora do domínio ${DOMINIO}; o banco tem dados reais.`);
    process.exit(1);
  }
  await banco.query('BEGIN');
  await banco.query(`TRUNCATE material_utilizado, execucao, agendamento, historico_status, ordem_servico,
    servico_contratado, plano, tipo_servico, cliente, contador_os RESTART IDENTITY`);
  const ficticios = `SELECT id FROM funcionario WHERE email LIKE '%@${DOMINIO}'`;
  await banco.query(`DELETE FROM sessao WHERE credencial_id IN (SELECT id FROM credencial_acesso WHERE funcionario_id IN (${ficticios}))`);
  await banco.query(`DELETE FROM credencial_acesso WHERE funcionario_id IN (${ficticios})`);
  const { rowCount } = await banco.query(`DELETE FROM funcionario WHERE email LIKE '%@${DOMINIO}'`);
  await banco.query('COMMIT');
  const { restantes } = await um('SELECT count(*)::int AS restantes FROM funcionario');
  console.log(`Dados fictícios removidos (${rowCount} funcionários fictícios). Funcionários mantidos: ${restantes}.`);
  await banco.end();
  process.exit(0);
}

const ocupado = await um(`SELECT (SELECT count(*) FROM cliente)::int AS c, (SELECT count(*) FROM ordem_servico)::int AS o`);
if (ocupado.c > 0 || ocupado.o > 0) {
  console.error('Recusado: o banco já tem clientes ou OS. Use um banco vazio (ou --limpar, se for só fictício).');
  process.exit(1);
}

// ---------------------------------------------------------------- utilitários
let semente = 20261129; // sempre os mesmos dados
function aleatorio() {
  semente = (semente + 0x6d2b79f5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const inteiro = (min, max) => min + Math.floor(aleatorio() * (max - min + 1));
const escolher = (lista) => lista[Math.floor(aleatorio() * lista.length)];
const chance = (p) => aleatorio() < p;
const ponderado = (pares) => {
  let r = aleatorio() * pares.reduce((s, [, p]) => s + p, 0);
  for (const [valor, p] of pares) if ((r -= p) < 0) return valor;
  return pares.at(-1)[0];
};

const HORA = 3_600_000;
const FUSO = -3 * HORA; // America/Sao_Paulo, sem horário de verão
const AGORA = new Date();
const diaBsb = (d) => new Date(d.getTime() + FUSO).toISOString().slice(0, 10);
const horaBsb = (d) => new Date(d.getTime() + FUSO).toISOString().slice(11, 16);
const anoBsb = (d) => Number(diaBsb(d).slice(0, 4));
/** Instante no horário de Brasília, `dias` antes de hoje (negativo = futuro). */
function emBsb(dias, hora, minuto = 0) {
  const [a, m, d] = diaBsb(AGORA).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - dias, hora, minuto) - FUSO);
}
/** Leva o instante para o expediente (8h às 18h); com `semDomingo`, domingo vira segunda. */
function noExpediente(d, semDomingo = false) {
  const local = new Date(d.getTime() + FUSO); // campos UTC = horário de Brasília
  if (local.getUTCHours() < 8) local.setUTCHours(8, inteiro(0, 50));
  else if (local.getUTCHours() >= 18) {
    local.setUTCDate(local.getUTCDate() + 1);
    local.setUTCHours(8, inteiro(0, 50));
  }
  if (semDomingo && local.getUTCDay() === 0) local.setUTCDate(local.getUTCDate() + 1);
  return new Date(local.getTime() - FUSO);
}
/** Recua para o último horário de expediente (17h) quando o instante cai à noite ou de madrugada. */
function recuarParaExpediente(d, semDomingo = false) {
  const local = new Date(d.getTime() + FUSO);
  if (local.getUTCHours() >= 18) local.setUTCHours(17, inteiro(0, 50));
  else if (local.getUTCHours() < 8) {
    local.setUTCDate(local.getUTCDate() - 1);
    local.setUTCHours(17, inteiro(0, 50));
  }
  if (semDomingo && local.getUTCDay() === 0) local.setUTCDate(local.getUTCDate() - 1);
  return new Date(local.getTime() - FUSO);
}
const aoMinuto = (ms) => new Date(Math.round(ms / 60_000) * 60_000);
/** Um instante depois de `antes`, entre `min` e `max` horas, no expediente e nunca no futuro. */
function depois(antes, min, max, semDomingo = false) {
  const limite = AGORA.getTime() - 5 * 60_000;
  let t = noExpediente(aoMinuto(antes.getTime() + (min + aleatorio() * (max - min)) * HORA), semDomingo);
  if (t.getTime() > limite) {
    t = aoMinuto(antes.getTime() + (limite - antes.getTime()) * (0.3 + aleatorio() * 0.6));
    const recuado = recuarParaExpediente(t, semDomingo);
    if (recuado > antes) t = recuado;
  }
  return t;
}
/** Visitas em horários de meia em meia hora, das 8h às 16h30. */
function ajustarVisita(v) {
  let d = new Date(Math.floor(v.getTime() / (30 * 60_000)) * 30 * 60_000);
  while (new Date(d.getTime() + FUSO).getUTCHours() >= 17) d = new Date(d.getTime() - HORA);
  return d;
}
const formatarData = (iso) => iso.split('-').reverse().join('/');

function dv(base, pesos) {
  const soma = [...base].reduce((s, c, i) => s + (c.charCodeAt(0) - 48) * pesos[i], 0);
  const r = soma % 11;
  return r < 2 ? 0 : 11 - r;
}
function cpf() {
  let b = '';
  for (let i = 0; i < 9; i++) b += inteiro(0, 9);
  b += dv(b, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return b + dv(b, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
}
function cnpj(raiz = null) {
  let b = raiz ?? Array.from({ length: 8 }, () => inteiro(0, 9)).join('') + '0001';
  b += dv(b, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return b + dv(b, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
}
const telefone = () => `629${inteiro(8100, 9999)}${inteiro(1000, 9999)}`;

// ---------------------------------------------------------------- funcionários
const hash = await bcrypt.hash(SENHA, 10);
const hashTemporaria = await bcrypt.hash(SENHA_TEMPORARIA, 10);
await banco.query('BEGIN');

const adminExistente = await um(`SELECT id, nome FROM funcionario WHERE perfil = 'ADMINISTRADOR'`);
/** @type {Array<[string, string, string, string, { temporaria?: boolean, inativo?: boolean }?]>} */
const equipe = [
  ...(adminExistente ? [] : [['Mariana Alves Costa', 'Coordenadora administrativa', 'ADMINISTRADOR', 'admin']]),
  ['Juliana Ferreira Lima', 'Atendente', 'ATENDENTE', 'juliana.atendente'],
  ['Paulo Henrique Souza', 'Atendente', 'ATENDENTE', 'paulo.atendente'],
  ['Lívia Martins Rocha', 'Atendente (recém-contratada)', 'ATENDENTE', 'livia.atendente', { temporaria: true }],
  ['Roberto Carlos Mendes', 'Supervisor de campo', 'SUPERVISOR_TECNICO', 'roberto.supervisor'],
  ['Fernanda Dias Barbosa', 'Supervisora técnica', 'SUPERVISOR_TECNICO', 'fernanda.supervisora'],
  ['Carlos Eduardo Pereira', 'Técnico de campo', 'TECNICO', 'carlos.tecnico'],
  ['Ana Beatriz Gomes', 'Técnica de campo', 'TECNICO', 'ana.tecnica'],
  ['Lucas Oliveira Santos', 'Técnico de campo', 'TECNICO', 'lucas.tecnico'],
  ['Diego Ribeiro Nunes', 'Técnico de fibra óptica', 'TECNICO', 'diego.tecnico'],
  ['Rafael Teixeira Moura', 'Técnico de campo (desligado)', 'TECNICO', 'rafael.tecnico', { inativo: true }],
  ['Sônia Regina Castro', 'Gerente de operações', 'GESTOR', 'sonia.gestora'],
  ['José Antônio Silva', 'Auxiliar de almoxarifado', 'OUTROS', 'jose.almoxarifado'],
];
const f = {};
for (const [nome, cargo, perfil, usuario, extra = {}] of equipe) {
  const { id } = await um(
    `INSERT INTO funcionario (nome, cargo, telefone, email, perfil) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [nome, cargo, telefone(), `${String(usuario)}@${DOMINIO}`, perfil],
  );
  if (perfil !== 'OUTROS') {
    await banco.query(`INSERT INTO credencial_acesso (funcionario_id, senha_hash, senha_temporaria) VALUES ($1, $2, $3)`, [
      id,
      extra.temporaria ? hashTemporaria : hash,
      !!extra.temporaria,
    ]);
  }
  f[usuario.split('.')[0]] = { id, nome, inativo: !!extra.inativo };
}
f.admin ??= adminExistente;
const codigo = {};
for (const linha of (await banco.query('SELECT id, codigo_interno FROM funcionario')).rows) codigo[linha.id] = linha.codigo_interno;

const atendentes = [[f.juliana, 55], [f.paulo, 35], [f.admin, 10]];
const supervisores = [[f.roberto, 50], [f.fernanda, 42], [f.admin, 8]];
const tecnicosAtivos = [f.carlos, f.ana, f.lucas, f.diego];

// ---------------------------------------------------------------- catálogo
const tipos = {};
for (const [chave, nome, descricao] of [
  ['fibra', 'Internet fibra óptica', 'Acesso à internet por fibra óptica (FTTH).'],
  ['radio', 'Internet via rádio', 'Acesso à internet por rádio, para a zona rural e locais sem fibra.'],
  ['tv', 'TV por assinatura', 'Canais de TV por cabo coaxial com decodificador.'],
  ['fone', 'Telefonia fixa', 'Linha de telefone fixo (VoIP) com aparelho e adaptador.'],
]) {
  tipos[chave] = (await um(`INSERT INTO tipo_servico (nome, descricao) VALUES ($1, $2) RETURNING id`, [nome, descricao])).id;
}
const planos = {};
for (const [chave, tipo, nome, descricao] of [
  ['f300', 'fibra', 'Fibra 300 Mega', 'Residencial, 300 Mbps de download e 150 Mbps de upload, roteador Wi-Fi 5 incluso.'],
  ['f500', 'fibra', 'Fibra 500 Mega', 'Residencial, 500 Mbps de download e 250 Mbps de upload, roteador Wi-Fi 6 incluso.'],
  ['f1g', 'fibra', 'Fibra 1 Giga', 'Residencial, 1 Gbps de download e 500 Mbps de upload, roteador Wi-Fi 6 e ponto extra.'],
  ['femp', 'fibra', 'Fibra Empresarial 600 Mega', 'Empresarial, 600 Mbps simétricos, IP fixo e atendimento prioritário.'],
  ['r50', 'radio', 'Rádio 50 Mega', 'Rural, 50 Mbps por rádio, antena externa inclusa.'],
  ['r100', 'radio', 'Rádio 100 Mega', 'Rural, 100 Mbps por rádio, antena externa e roteador inclusos.'],
  ['tv', 'tv', 'TV Básica 80 canais', '80 canais, 20 em HD, um decodificador.'],
  ['fone', 'fone', 'Telefone Fixo Ilimitado', 'Ligações ilimitadas para fixos e celulares de todo o Brasil.'],
]) {
  planos[chave] = {
    id: (await um(`INSERT INTO plano (nome, descricao, tipo_servico_id) VALUES ($1, $2, $3) RETURNING id`, [nome, descricao, tipos[tipo]])).id,
    tipo,
    nome,
  };
}

// ---------------------------------------------------------------- clientes e contratações
const cidades = [['Goianésia', 70], ['Barro Alto', 10], ['Vila Propício', 8], ['Santa Rita do Novo Destino', 6], ['Jaraguá', 6]];
const bairros = ['Setor Central', 'Setor Universitário', 'Vila Nova', 'Jardim Esperança', 'Setor Sul', 'Bairro Carrilho', 'Setor Aeroporto', 'Residencial Bela Vista'];
const logradouros = ['Rua 12', 'Rua 23', 'Rua 7', 'Avenida Brasil', 'Avenida Goiás', 'Rua das Palmeiras', 'Rua Benedito Lemes', 'Rua 34', 'Avenida Contorno', 'Rua dos Ipês'];
const endereco = () => `${escolher(logradouros)}, nº ${inteiro(10, 1999)}, ${escolher(bairros)}`;
const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');

const pessoas = [
  'Antônio Carlos Ribeiro', 'Maria Aparecida Santos', 'João Pedro Almeida', 'Francisca Oliveira Lima', 'Luiz Fernando Costa',
  'Ana Paula Rodrigues', 'Marcos Vinícius Araújo', 'Patrícia Souza Melo', 'Gabriel Henrique Martins', 'Cláudia Regina Pires',
  'Rodrigo Alves Moreira', 'Tereza Cristina Duarte', 'Felipe Augusto Cardoso', 'Luciana Barbosa Freitas', 'Eduardo Nascimento Reis',
  'Vanessa Lopes Teixeira', 'Sebastião Pereira Rocha', 'Camila Fernandes Vieira', 'Matheus Gonçalves Batista', 'Helena Castro Monteiro',
  'Benedito Rosa Machado', 'Larissa Campos Nogueira',
];
const empresas = [
  ['Supermercado Bom Preço Ltda', null],
  ['Farmácia Vida Saudável Ltda', null],
  ['Escola Pequeno Saber Ltda', null],
  ['Clínica Odontológica Sorriso Ltda', null],
  ['Auto Peças Goianésia Ltda', null],
  ['Padaria Pão Dourado Ltda', null],
  ['Cooperativa Agro Vale do São Patrício', null],
  ['Contabilidade Exata Serviços Ltda', 'A1B2C3D40001'], // CNPJ alfanumérico (decisão 1.1)
];

const contratacoes = [];
async function contratar(cliente, planoChave, opcoes = {}) {
  const ender = opcoes.endereco ?? `${endereco()}, ${cliente.cidade} - GO`;
  const { id } = await um(
    `INSERT INTO servico_contratado (cliente_id, plano_id, endereco_instalacao) VALUES ($1, $2, $3) RETURNING id`,
    [cliente.id, planos[planoChave].id, ender],
  );
  const c = { id, cliente, plano: planos[planoChave], endereco: ender, ...opcoes };
  contratacoes.push(c);
  return c;
}
async function cadastrarCliente(tipo, nome, opcoes = {}) {
  const cidade = opcoes.cidade ?? ponderado(cidades);
  const email = `${semAcento(nome).toLowerCase().replace(/ ltda$/, '').replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@${DOMINIO}`;
  const nascimento = tipo === 'PF' ? `${inteiro(1950, 2004)}-${String(inteiro(1, 12)).padStart(2, '0')}-${String(inteiro(1, 28)).padStart(2, '0')}` : null;
  const { id } = await um(
    `INSERT INTO cliente (tipo_pessoa, nome_ou_razao_social, cpf_ou_cnpj, nascimento, telefone, email, endereco, cidade, uf)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'GO') RETURNING id`,
    [tipo, nome, tipo === 'PF' ? cpf() : cnpj(opcoes.raizCnpj), nascimento, telefone(), email, endereco(), cidade],
  );
  return { id, nome, cidade, tipo };
}

const clientesInativos = [];
for (const [i, nome] of pessoas.entries()) {
  const cliente = await cadastrarCliente('PF', nome);
  const rural = cliente.cidade !== 'Goianésia' && chance(0.5);
  if (i === 2) {
    // Cenário: endereço da contratação alterado depois de uma OS (a OS antiga mantém o endereço).
    await contratar(cliente, 'f500', { endereco: 'Rua 7, nº 120, Vila Nova, Goianésia - GO', novoEndereco: 'Avenida Brasil, nº 1500, Setor Sul, Goianésia - GO', mudancaHaDias: 45 });
    continue;
  }
  if (i === 5) {
    // Cenário: serviço cancelado — contratação inativa após a retirada dos equipamentos.
    await contratar(cliente, 'f300', { inativaHaDias: 30 });
    await contratar(cliente, 'f1g');
    continue;
  }
  if (i >= 20) {
    // Cenário: clientes inativos, com histórico antigo preservado.
    clientesInativos.push(cliente);
    await contratar(cliente, rural ? 'r50' : 'f300', { inativaHaDias: 60 });
    continue;
  }
  await contratar(cliente, rural ? escolher(['r50', 'r100']) : ponderado([['f300', 45], ['f500', 35], ['f1g', 20]]));
  if (chance(0.25)) await contratar(cliente, chance(0.6) ? 'tv' : 'fone');
}
for (const [i, [nome, raiz]] of empresas.entries()) {
  const cliente = await cadastrarCliente('PJ', nome, { raizCnpj: raiz, cidade: i === 6 ? 'Barro Alto' : 'Goianésia' });
  await contratar(cliente, i === 6 ? 'r100' : 'femp');
  if (i < 3) await contratar(cliente, 'femp'); // filial em outro endereço
  if (i === 3) await contratar(cliente, 'fone');
}

// ---------------------------------------------------------------- modelos de atendimento
const m = (descricao, quantidade, unidade = null) => ({ descricao, quantidade, unidade });
const MODELOS = {
  fibra: [
    { peso: 30, servico: 'Instalação', descricao: (c) => `Instalação do plano ${c.plano.nome}. Cliente prefere atendimento pela manhã.`,
      atividades: 'Passagem do cabo drop desde a caixa de atendimento, fusão, instalação e configuração da ONU e do roteador, teste de velocidade com o cliente.',
      materiais: () => [m('Cabo drop', inteiro(40, 140), 'm'), m('ONU GPON', 1, 'un'), m('Roteador Wi-Fi', 1, 'un'), m('Conector SC/APC', 2, 'un'), m('Abraçadeira', inteiro(10, 30), 'un')],
      resultado: 'Serviço instalado e funcionando. Teste de velocidade dentro do contratado.' },
    { peso: 35, servico: 'Reparo', descricao: () => escolher(['Cliente relata que a internet cai várias vezes ao dia.', 'Sem conexão desde ontem à noite; luz LOS vermelha na ONU.', 'Lentidão forte no período da noite.', 'Wi-Fi não alcança os quartos dos fundos.']),
      atividades: 'Medição da potência óptica, limpeza e troca dos conectores, verificação do roteador e do cabeamento interno.',
      materiais: () => (chance(0.3) ? [] : [m('Conector SC/APC', 2, 'un'), ...(chance(0.4) ? [m('Cabo drop', inteiro(10, 50), 'm')] : [])]),
      resultado: 'Conexão normalizada após a troca dos conectores. Potência óptica dentro do padrão.' },
    { peso: 12, servico: 'Troca de equipamento', descricao: () => escolher(['Roteador não liga.', 'ONU reiniciando sozinha.', 'Cliente pediu troca do roteador por um com Wi-Fi 6.']),
      atividades: 'Substituição do equipamento com defeito e reconfiguração da rede Wi-Fi com o mesmo nome e senha.',
      materiais: () => [m(chance(0.6) ? 'Roteador Wi-Fi' : 'ONU GPON', 1, 'un')],
      resultado: 'Equipamento substituído e conexão testada com o cliente.' },
    { peso: 10, servico: 'Mudança de ponto', descricao: () => 'Mudar o ponto do roteador para outro cômodo.',
      atividades: 'Remanejamento do cabo e do roteador para o novo cômodo, com acabamento em canaleta.',
      materiais: () => [m('Cabo drop', inteiro(10, 30), 'm'), m('Canaleta', inteiro(2, 6) * 2, 'm')],
      resultado: 'Ponto mudado conforme pedido do cliente.' },
    { peso: 8, servico: 'Manutenção preventiva', descricao: () => 'Verificação periódica do link e dos equipamentos.',
      atividades: 'Inspeção da caixa de atendimento, medição de potência e atualização do firmware do roteador.',
      materiais: () => [],
      resultado: 'Equipamentos verificados; nenhuma falha encontrada.' },
  ],
  radio: [
    { peso: 35, servico: 'Instalação', descricao: (c) => `Instalação do plano ${c.plano.nome} na propriedade rural.`,
      atividades: 'Instalação do mastro e da antena, alinhamento com a torre, passagem do cabo e configuração do roteador.',
      materiais: () => [m('Antena CPE', 1, 'un'), m('Mastro de 3 m', 1, 'un'), m('Cabo de rede externo', inteiro(15, 40), 'm'), m('Roteador Wi-Fi', 1, 'un')],
      resultado: 'Antena alinhada, sinal estável e velocidade dentro do contratado.' },
    { peso: 50, servico: 'Reparo', descricao: () => escolher(['Sinal instável depois da chuva forte.', 'Sem internet; a antena pode ter desalinhado com o vento.']),
      atividades: 'Realinhamento da antena e troca do conector RJ45 externo.',
      materiais: () => [m('Conector RJ45 blindado', 2, 'un')],
      resultado: 'Antena realinhada; sinal normalizado.' },
  ],
  tv: [
    { peso: 40, servico: 'Instalação', descricao: (c) => `Instalação do pacote ${c.plano.nome}.`,
      atividades: 'Passagem do cabo coaxial, instalação do decodificador e sintonia dos canais.',
      materiais: () => [m('Cabo coaxial RG6', inteiro(15, 40), 'm'), m('Conector F', 4, 'un'), m('Decodificador', 1, 'un')],
      resultado: 'Canais sintonizados e testados com o cliente.' },
    { peso: 60, servico: 'Reparo', descricao: () => 'Sem sinal em parte dos canais.',
      atividades: 'Troca dos conectores F e reinicialização do decodificador.',
      materiais: () => [m('Conector F', 2, 'un')],
      resultado: 'Todos os canais com sinal.' },
  ],
  fone: [
    { peso: 50, servico: 'Instalação', descricao: () => 'Instalação da linha de telefone fixo.',
      atividades: 'Instalação do adaptador ATA, configuração da linha e teste de chamadas.',
      materiais: () => [m('Adaptador ATA', 1, 'un'), m('Aparelho telefônico', 1, 'un')],
      resultado: 'Linha ativa; chamadas de teste realizadas.' },
    { peso: 50, servico: 'Reparo', descricao: () => 'Telefone sem tom de discagem.',
      atividades: 'Reconfiguração do adaptador ATA e troca do cabo do aparelho.',
      materiais: () => [m('Cabo telefônico', 3, 'm')],
      resultado: 'Linha com tom e chamadas funcionando.' },
  ],
};
const REAGENDAMENTOS = ['Cliente pediu outro horário', 'Chuva forte impediu o serviço', 'Técnico remanejado para atendimento urgente', 'Cliente não estava no local'];
const CANCELAMENTOS_INICIO = ['Cliente desistiu do atendimento.', 'Solicitação duplicada.', 'O problema foi resolvido pelo próprio cliente após reiniciar o equipamento.', 'Cliente vai mudar de cidade.'];
const CANCELAMENTOS_CAMPO = ['Endereço sem viabilidade técnica para o serviço.', 'Cliente recusou a passagem do cabo pelo imóvel.'];
const ROTULO_PRIORIDADE = { BAIXA: 'Baixa', MEDIA: 'Média', ALTA: 'Alta' };

// ---------------------------------------------------------------- plano das OS
// Distribuição por estado, com a idade (dias desde a abertura) coerente com cada um.
const planejadas = [];
const planejar = (quantidade, destino, diasMin, diasMax, extra = {}) => {
  for (let i = 0; i < quantidade; i++) planejadas.push({ destino, dias: inteiro(diasMin, diasMax), ...extra });
};
planejar(90, 'CONCLUIDA', 6, 150);
planejar(8, 'CANCELADA', 3, 150, { cancelarEm: 'ABERTA' });
planejar(4, 'CANCELADA', 5, 120, { cancelarEm: 'AGENDADA' });
planejar(4, 'CANCELADA', 8, 120, { cancelarEm: 'CAMPO' });
planejar(10, 'ABERTA', 0, 3);
planejar(16, 'AGENDADA', 1, 8);
planejar(3, 'AGENDADA', 4, 9, { atrasada: true }); // visita passou há mais de 1 dia sem início: "em atraso" no painel
planejar(7, 'EM_ATENDIMENTO', 2, 6);
planejar(7, 'EM_ATENDIMENTO', 3, 10); // atendimentos mais antigos: alguns aparecem em atraso no painel

for (const p of planejadas) {
  p.abertura = emBsb(p.dias, inteiro(8, 17), inteiro(0, 59));
  if (p.abertura > AGORA) p.abertura = new Date(AGORA.getTime() - inteiro(20, 120) * 60_000);
}
// Cenários fixos de contratação.
const alterada = contratacoes.find((c) => c.novoEndereco);
const retirada = contratacoes.find((c) => c.inativaHaDias === 30);
planejadas.push(
  { destino: 'CONCLUIDA', dias: 100, abertura: emBsb(100, 9, 15), contratacao: alterada },
  { destino: 'AGENDADA', dias: 2, abertura: emBsb(2, 10, 40), contratacao: alterada },
  { destino: 'CONCLUIDA', dias: 120, abertura: emBsb(120, 14, 5), contratacao: retirada },
  { destino: 'CONCLUIDA', dias: 33, abertura: emBsb(33, 11, 20), contratacao: retirada, retirada: true },
);
planejadas.sort((a, b) => a.abertura - b.abertura);

const elegiveis = (p) =>
  contratacoes.filter((c) => {
    if (c.inativaHaDias && p.dias < c.inativaHaDias + 10) return false; // só antes da inativação
    if (c === alterada || c === retirada) return false; // usadas só nos cenários fixos
    return true;
  });

// ---------------------------------------------------------------- gravação
const contadores = new Map();
const historico = (numero, autor, de, para, quando, texto = null) =>
  banco.query(
    `INSERT INTO historico_status (ordem_servico_numero, funcionario_id, status_anterior, status_novo, data_hora, motivo_ou_observacoes)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [numero, autor.id, de, para, quando, texto],
  );
const contagem = { porStatus: {}, reagendamentos: 0, materiais: 0 };

for (const p of planejadas) {
  const c = p.contratacao ?? escolher(elegiveis(p));
  const modelo = p.retirada
    ? { servico: 'Retirada de equipamento', descricao: () => 'Cliente cancelou o plano; retirar a ONU e o roteador.', atividades: 'Retirada da ONU, do roteador e do cabo interno.', materiais: () => [], resultado: 'Equipamentos recolhidos e devolvidos ao almoxarifado.' }
    : ponderado(MODELOS[c.plano.tipo].map((x) => [x, x.peso]));
  const ano = anoBsb(p.abertura);
  const seq = (contadores.get(ano) ?? 0) + 1;
  contadores.set(ano, seq);
  const numero = `OS-${ano}-${String(seq).padStart(4, '0')}`;
  const enderecoOs = c.novoEndereco && p.dias < c.mudancaHaDias ? c.novoEndereco : c.endereco;
  const atendente = ponderado(atendentes);
  const supervisor = () => ponderado(supervisores);
  let status = 'ABERTA';
  let prioridade = null;
  let justificativa = null;

  await banco.query(
    `INSERT INTO ordem_servico (numero, cliente_id, servico_contratado_id, servico_solicitado, descricao, data_abertura, endereco_atendimento)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [numero, c.cliente.id, c.id, modelo.servico, modelo.descricao(c), p.abertura, enderecoOs],
  );
  await historico(numero, atendente, null, 'ABERTA', p.abertura);
  let t = p.abertura;

  const cancelar = async (autor, motivos) => {
    t = depois(t, 1, 30);
    justificativa = escolher(motivos);
    await historico(numero, autor, status, 'CANCELADA', t, justificativa);
    status = 'CANCELADA';
  };

  if (p.destino === 'CANCELADA' && p.cancelarEm === 'ABERTA') await cancelar(atendente, CANCELAMENTOS_INICIO);

  if (status === 'ABERTA' && p.destino !== 'ABERTA') {
    // Agendamento (UC-13).
    const quem = supervisor();
    t = depois(t, 1, 26);
    prioridade = ponderado(modelo.servico === 'Reparo' ? [['BAIXA', 10], ['MEDIA', 45], ['ALTA', 45]] : [['BAIXA', 30], ['MEDIA', 55], ['ALTA', 15]]);
    const recente = p.dias < 60;
    let tecnico = recente ? escolher(tecnicosAtivos) : escolher([...tecnicosAtivos, f.rafael]);
    // Visita: no futuro para as Agendadas; nos demais casos, antes do início.
    let visita =
      p.destino === 'AGENDADA' && !p.atrasada
        ? noExpediente(emBsb(-inteiro(1, 12), escolher([8, 9, 10, 13, 14, 15, 16]), escolher([0, 30])), true)
        : depois(t, 16, 80, true);
    visita = ajustarVisita(visita);
    // Em atraso: visita há mais de 1 dia (3 dias atrás; se cair no domingo, vira segunda: 2 dias).
    if (p.atrasada) visita = ajustarVisita(noExpediente(emBsb(3, 10), true));
    await banco.query(
      `INSERT INTO agendamento (ordem_servico_numero, tecnico_id, data_visita, horario_visita, observacoes) VALUES ($1, $2, $3, $4, $5)`,
      [numero, tecnico.id, diaBsb(visita), horaBsb(visita), chance(0.3) ? escolher(['Ligar antes de ir.', 'Portão azul, cachorro no quintal.', 'Falar com o responsável na recepção.']) : null],
    );
    await banco.query(`UPDATE ordem_servico SET status = 'AGENDADA', prioridade = $2 WHERE numero = $1`, [numero, prioridade]);
    await historico(numero, quem, 'ABERTA', 'AGENDADA', t);
    status = 'AGENDADA';

    // Reagendamento (mesma visita, motivo e valores anteriores no histórico).
    if (!p.atrasada && chance(0.2)) {
      const antes = { tecnico, visita, prioridade };
      const quemReagenda = supervisor();
      const anterior = t;
      t = p.destino === 'AGENDADA' ? depois(t, 1, 20) : new Date(Math.min(depois(t, 1, 12).getTime(), visita.getTime() - HORA));
      if (t <= anterior) t = new Date(anterior.getTime() + 10 * 60_000);
      if (chance(0.4)) tecnico = escolher(tecnicosAtivos.filter((x) => x !== tecnico));
      visita = noExpediente(new Date(visita.getTime() + inteiro(1, p.destino === 'AGENDADA' ? 3 : 2) * 24 * HORA), true);
      if (visita > AGORA && p.destino !== 'AGENDADA') visita = new Date(antes.visita.getTime() + 2 * HORA);
      visita = ajustarVisita(visita);
      if (chance(0.3)) prioridade = escolher(['MEDIA', 'ALTA']);
      const texto =
        `Reagendamento. Motivo: ${escolher(REAGENDAMENTOS)}. ` +
        `Anterior: técnico ${antes.tecnico.nome} (código ${codigo[antes.tecnico.id]}), ` +
        `${formatarData(diaBsb(antes.visita))} às ${horaBsb(antes.visita)}, prioridade ${ROTULO_PRIORIDADE[antes.prioridade]}.`;
      await banco.query(`UPDATE agendamento SET tecnico_id = $2, data_visita = $3, horario_visita = $4 WHERE ordem_servico_numero = $1`, [
        numero, tecnico.id, diaBsb(visita), horaBsb(visita),
      ]);
      await banco.query(`UPDATE ordem_servico SET prioridade = $2 WHERE numero = $1`, [numero, prioridade]);
      await historico(numero, quemReagenda, 'AGENDADA', 'AGENDADA', t, texto);
      contagem.reagendamentos++;
    }

    if (p.destino === 'CANCELADA' && p.cancelarEm === 'AGENDADA') await cancelar(atendente, CANCELAMENTOS_INICIO);

    if (status === 'AGENDADA' && p.destino !== 'AGENDADA') {
      // Início do atendimento (UC-14) no horário da visita.
      t = new Date(Math.max(t.getTime() + HORA, Math.min(visita.getTime() + inteiro(0, 40) * 60_000, recuarParaExpediente(new Date(AGORA.getTime() - 3 * HORA)).getTime())));
      const inicio = t;
      await historico(numero, tecnico, 'AGENDADA', 'EM_ATENDIMENTO', inicio);
      status = 'EM_ATENDIMENTO';
      const completo = p.destino !== 'EM_ATENDIMENTO' || chance(0.3);
      const { id: execucaoId } = await um(
        `INSERT INTO execucao (ordem_servico_numero, inicio, atividades, observacoes) VALUES ($1, $2, $3, $4) RETURNING id`,
        [numero, inicio, p.destino === 'EM_ATENDIMENTO' && !completo ? null : modelo.atividades, chance(0.25) ? 'Cliente acompanhou o serviço.' : null],
      );
      if (completo) {
        for (const mat of modelo.materiais()) {
          await banco.query(`INSERT INTO material_utilizado (execucao_id, descricao, quantidade, unidade) VALUES ($1, $2, $3, $4)`, [
            execucaoId, mat.descricao, mat.quantidade, mat.unidade,
          ]);
          contagem.materiais++;
        }
      }
      // Conclusão com data e hora (decisão do responsável, 30/11/2026).
      const registrarConclusao = (quando) =>
        banco.query(`UPDATE execucao SET resultado = $2, data_conclusao = $3 WHERE id = $1`, [execucaoId, modelo.resultado, quando]);

      if (p.destino === 'CANCELADA') {
        await cancelar(supervisor(), CANCELAMENTOS_CAMPO);
      } else if (p.destino === 'CONCLUIDA') {
        // Conclusão direta pelo técnico (UC-18); o fluxo de aprovação foi retirado.
        t = depois(t, 1, 4);
        await registrarConclusao(t);
        await historico(numero, tecnico, 'EM_ATENDIMENTO', 'CONCLUIDA', t);
        status = 'CONCLUIDA';
      }
    }
  }
  await banco.query(`UPDATE ordem_servico SET status = $2, justificativa_cancelamento = $3 WHERE numero = $1`, [numero, status, justificativa]);
  if (status !== p.destino) throw new Error(`${numero}: esperava ${p.destino}, ficou ${status}`);
  contagem.porStatus[status] = (contagem.porStatus[status] ?? 0) + 1;
}

// Conferência: histórico em ordem cronológica, nada no futuro, um registro de abertura por OS.
const problemas = await um(`SELECT
  (SELECT count(*) FROM historico_status WHERE data_hora > now())::int AS futuro,
  (SELECT count(*) FROM (SELECT data_hora < lag(data_hora) OVER (PARTITION BY ordem_servico_numero ORDER BY id) AS fora
     FROM historico_status) x WHERE fora)::int AS fora_de_ordem,
  (SELECT count(*) FROM ordem_servico o WHERE (SELECT count(*) FROM historico_status h
     WHERE h.ordem_servico_numero = o.numero AND h.status_novo = 'ABERTA') <> 1)::int AS sem_abertura,
  (SELECT count(*) FROM ordem_servico o JOIN historico_status h ON h.ordem_servico_numero = o.numero
     WHERE h.id = (SELECT max(id) FROM historico_status WHERE ordem_servico_numero = o.numero) AND h.status_novo <> o.status)::int AS status_divergente`);
if (Object.values(problemas).some((n) => n > 0)) {
  await banco.query('ROLLBACK');
  throw new Error(`Dados incoerentes, nada foi gravado: ${JSON.stringify(problemas)}`);
}

for (const [ano, ultimo] of contadores) {
  await banco.query(`INSERT INTO contador_os (ano, ultimo) VALUES ($1, $2) ON CONFLICT (ano) DO UPDATE SET ultimo = GREATEST(contador_os.ultimo, $2)`, [ano, ultimo]);
}

// Mudanças posteriores às OS: endereço alterado, serviço cancelado, clientes e técnico inativos.
await banco.query(`UPDATE servico_contratado SET endereco_instalacao = $2 WHERE id = $1`, [alterada.id, alterada.novoEndereco]);
for (const c of contratacoes.filter((x) => x.inativaHaDias)) await banco.query(`UPDATE servico_contratado SET status = 'INATIVO' WHERE id = $1`, [c.id]);
for (const c of clientesInativos) await banco.query(`UPDATE cliente SET status = 'INATIVO' WHERE id = $1`, [c.id]);
await banco.query(`UPDATE funcionario SET status = 'INATIVO' WHERE id = $1`, [f.rafael.id]);

await banco.query('COMMIT');

const totais = await um(`SELECT
  (SELECT count(*) FROM funcionario)::int AS funcionarios, (SELECT count(*) FROM cliente)::int AS clientes,
  (SELECT count(*) FROM servico_contratado)::int AS contratacoes, (SELECT count(*) FROM ordem_servico)::int AS os,
  (SELECT count(*) FROM historico_status)::int AS historico`);
console.log('Base fictícia criada:', JSON.stringify(Object.assign({}, totais, contagem), null, 2));
if (adminExistente) console.log(`Administrador existente mantido: ${adminExistente.nome} (o sistema admite um só).`);
console.log(`Senha de todos os usuários: ${SENHA} (Lívia: ${SENHA_TEMPORARIA}, temporária).`);
await banco.end();
