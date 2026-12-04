// Verificação em navegadores reais (RNF-04 e RNF-05): Chrome e Edge
// instalados na máquina, controlados pelo protocolo DevTools (sem dependências).
//
// Uso (Compose no ar, com um usuário Administrador sintético):
//   VERIF_EMAIL=... VERIF_SENHA=... node scripts/verificar-navegadores.mjs [pasta-de-saida]
//
// Em cada navegador: login, as telas principais em 360, 768, 1366 e 1920 px sem
// rolagem horizontal da página, abertura de uma OS pela tela, impressão real do
// relatório (mídia print) e ausência de erros no console.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const EMAIL = process.env.VERIF_EMAIL;
const SENHA = process.env.VERIF_SENHA;
if (!EMAIL || !SENHA) {
  console.error('Defina VERIF_EMAIL e VERIF_SENHA (usuário Administrador sintético).');
  process.exit(1);
}
const SAIDA = process.argv[2] ?? join(tmpdir(), 'verificacao-navegadores');
mkdirSync(SAIDA, { recursive: true });

const candidatos = {
  Chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
  ],
  Edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/microsoft-edge',
  ],
};
const LARGURAS = [360, 768, 1366, 1920];
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function abrir(executavel) {
  const perfil = mkdtempSync(join(tmpdir(), 'perfil-verif-'));
  const processo = spawn(
    executavel,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check', 'about:blank'],
    { stdio: 'ignore' },
  );
  const arquivoPorta = join(perfil, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(arquivoPorta); i++) await espera(100);
  const porta = readFileSync(arquivoPorta, 'utf8').split('\n')[0];
  const versao = await (await fetch(`http://127.0.0.1:${porta}/json/version`)).json();
  const pagina = (await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((ok, erro) => {
    ws.onopen = ok;
    ws.onerror = erro;
  });
  let id = 0;
  const pendentes = new Map();
  const ouvintes = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pendentes.has(msg.id)) {
      const { ok, erro } = pendentes.get(msg.id);
      pendentes.delete(msg.id);
      msg.error ? erro(new Error(msg.error.message)) : ok(msg.result);
    } else if (msg.method) ouvintes.forEach((f) => f(msg));
  };
  const enviar = (method, params = {}) =>
    new Promise((ok, erro) => {
      pendentes.set(++id, { ok, erro });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const fechar = async () => {
    ws.close();
    processo.kill();
    await espera(500);
    try {
      rmSync(perfil, { recursive: true, force: true });
    } catch {
      /* o navegador pode demorar a liberar o perfil */
    }
  };
  return { enviar, ouvir: (f) => ouvintes.push(f), fechar, versao: versao.Browser };
}

async function verificar(nome, executavel) {
  const b = await abrir(executavel);
  const errosConsole = [];
  b.ouvir((m) => {
    if (m.method === 'Runtime.exceptionThrown') errosConsole.push(m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      errosConsole.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await b.enviar('Page.enable');
  await b.enviar('Runtime.enable');
  const avaliar = async (expr) => {
    const r = await b.enviar('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${nome}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  const tamanho = (largura, altura = 900) =>
    b.enviar('Emulation.setDeviceMetricsOverride', { width: largura, height: altura, deviceScaleFactor: 1, mobile: largura < 768 });
  const ir = async (caminho) => {
    await b.enviar('Page.navigate', { url: BASE + caminho });
    await espera(1500);
  };
  const resultado = { navegador: b.versao, problemas: [] };

  // Login pela tela.
  await tamanho(1366);
  await ir('/login');
  await avaliar(`(async () => {
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); };
    set('email', ${JSON.stringify(EMAIL)}); set('senha', ${JSON.stringify(SENHA)});
    document.querySelector('form button[type=submit]').click();
    for (let i = 0; i < 50 && location.pathname === '/login'; i++) await new Promise(ok => setTimeout(ok, 100));
  })()`);
  if ((await avaliar('location.pathname')) !== '/') throw new Error(`${nome}: login pela tela falhou`);

  // Telas em várias larguras: nenhuma rolagem horizontal da página.
  const rotas = ['/', '/ordens-servico', '/ordens-servico/nova', '/ordens-servico/OS-2026-0005', '/clientes', '/clientes/novo',
    '/contratacoes', '/contratacoes/nova', '/catalogo/planos', '/catalogo/tipos', '/funcionarios', '/funcionarios/novo', '/permissoes', '/relatorios'];
  for (const largura of LARGURAS) {
    await tamanho(largura);
    for (const rota of rotas) {
      await ir(rota);
      const r = await avaliar(`(() => {
        const largura = document.documentElement.clientWidth;
        return { excesso: document.documentElement.scrollWidth - largura, titulo: document.querySelector('main h1, main h2')?.textContent?.trim() ?? '' };
      })()`);
      if (r.excesso > 0 || !r.titulo) resultado.problemas.push(`${largura}px ${rota}: excesso ${r.excesso}px, título "${r.titulo}"`);
    }
  }
  resultado.telas = `${rotas.length} telas × ${LARGURAS.length} larguras`;

  // Abertura de uma OS pela tela (formulário completo, em 360 px).
  await tamanho(360, 800);
  await ir('/ordens-servico/nova');
  resultado.osAberta = await avaliar(`(async () => {
    const pausa = (ms) => new Promise(ok => setTimeout(ok, ms));
    const cliente = document.querySelector('select');
    cliente.value = cliente.options[1].value; cliente.dispatchEvent(new Event('change'));
    await pausa(800);
    const set = (sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input')); };
    set('#servicoSolicitado', 'Instalação'); set('#descricao', 'Aberta na verificação de navegadores.');
    document.querySelector('form button[type=submit]').click();
    for (let i = 0; i < 50 && location.pathname.endsWith('/nova'); i++) await pausa(100);
    await pausa(500);
    return document.querySelector('[data-teste="numero-os"]')?.textContent?.trim();
  })()`);
  if (!/^OS-\d{4}-\d{4,}$/.test(resultado.osAberta ?? '')) resultado.problemas.push(`abertura de OS pela tela: "${resultado.osAberta}"`);
  const foto = await b.enviar('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SAIDA, `${nome.toLowerCase()}-os-360px.png`), Buffer.from(foto.data, 'base64'));

  // Relatório e impressão real (mídia print): só o resumo, sem menu, filtros e botões.
  await tamanho(1366);
  await ir('/relatorios');
  await avaliar(`(async () => {
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); };
    set('dataInicial', '20/11/2026'); set('dataFinal', '30/11/2026'); // campos dd/mm/aaaa (appData)
    document.querySelector('form button[type=submit]').click();
    for (let i = 0; i < 50 && !document.querySelector('[data-teste="lista"]'); i++) await new Promise(ok => setTimeout(ok, 100));
  })()`);
  await tamanho(1032); // largura útil do A4 paisagem com margens de 12 mm, a 96 dpi
  await b.enviar('Emulation.setEmulatedMedia', { media: 'print' });
  const impressao = await avaliar(`(() => {
    const visivel = (sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; };
    return { menu: visivel('.sidebar') || visivel('header'), filtros: visivel('main form'), botaoPdf: visivel('[data-teste="pdf"]'), lista: visivel('[data-teste="lista"]'), totais: visivel('[data-teste="totais"]'),
      numeroEmUmaLinha: (() => { const td = document.querySelector('[data-teste="lista"] tbody td'); const r = document.createRange(); r.selectNodeContents(td); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size === 1; })() };
  })()`);
  if (impressao.menu || impressao.filtros || impressao.botaoPdf || !impressao.lista || !impressao.totais || !impressao.numeroEmUmaLinha)
    resultado.problemas.push(`folha de impressão: ${JSON.stringify(impressao)}`);
  const pdf = await b.enviar('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(SAIDA, `${nome.toLowerCase()}-impressao-relatorio.pdf`), Buffer.from(pdf.data, 'base64'));
  await b.enviar('Emulation.setEmulatedMedia', { media: '' });
  resultado.impressao = 'somente resumo (sem menu, filtros e botões)';

  // Sair.
  await avaliar(`document.querySelector('.sidebar [aria-label="Sair"]')?.click()`);
  await espera(1000);
  if ((await avaliar('location.pathname')) !== '/login') resultado.problemas.push('Sair não voltou ao login');

  // 401 e 403 esperados não contam como erro de console.
  resultado.errosConsole = errosConsole.filter((e) => !/\b(401|403)\b/.test(e));
  if (resultado.errosConsole.length) resultado.problemas.push(...resultado.errosConsole.map((e) => `console: ${e}`));
  await b.fechar();
  return resultado;
}

let falhou = false;
for (const [nome, caminhos] of Object.entries(candidatos)) {
  const executavel = caminhos.find((c) => existsSync(c));
  if (!executavel) {
    console.log(`${nome}: não instalado — verificação PENDENTE.`);
    continue;
  }
  const r = await verificar(nome, executavel);
  console.log(`${nome}:`, JSON.stringify(r, null, 2));
  if (r.problemas.length) falhou = true;
}
console.log(`Evidências (capturas e PDFs da impressão) em ${SAIDA}`);
console.log('Firefox: não é controlável por este script (protocolo diferente); verificar manualmente.');
process.exit(falhou ? 1 : 0);
