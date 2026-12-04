import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { SenhasService } from '../src/autenticacao/senhas.service.js';
import { configurarApp } from '../src/configurar-app.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { perfil_acesso, status_cadastro } from '../src/generated/prisma/enums.js';

export async function criarAppTeste(): Promise<INestApplication<App>> {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = modulo.createNestApplication<INestApplication<App>>();
  configurarApp(app);
  await app.init();
  return app;
}

/** Esvazia as tabelas (TRUNCATE não dispara os gatilhos de linha do histórico). */
export async function limparBanco(app: INestApplication): Promise<void> {
  await app.get(PrismaService).$executeRawUnsafe(`
    TRUNCATE material_utilizado, execucao, agendamento, historico_status, ordem_servico,
             servico_contratado, plano, tipo_servico, cliente, sessao, credencial_acesso,
             funcionario, contador_os RESTART IDENTITY CASCADE`);
}

let sequencial = 0;

/** Cria um funcionário sintético direto no banco, para preparar cenários. */
export async function criarFuncionario(
  app: INestApplication,
  opcoes: {
    perfil?: perfil_acesso;
    status?: status_cadastro;
    senha?: string;
    senhaTemporaria?: boolean;
    email?: string;
  } = {},
): Promise<{ id: bigint; email: string; senha: string }> {
  sequencial += 1;
  const prisma = app.get(PrismaService);
  const email = opcoes.email ?? `func${sequencial}@teste.local`;
  const senha = opcoes.senha ?? 'SenhaForte#2026';
  const perfil = opcoes.perfil ?? 'ADMINISTRADOR';
  const funcionario = await prisma.funcionario.create({
    data: {
      nome: `Funcionário ${sequencial}`,
      cargo: 'Cargo Teste',
      telefone: '62999990000',
      email,
      perfil,
      status: opcoes.status ?? 'ATIVO',
    },
  });
  if (perfil !== 'OUTROS') {
    await prisma.credencial_acesso.create({
      data: {
        funcionario_id: funcionario.id,
        senha_hash: await app.get(SenhasService).gerarHash(senha),
        senha_temporaria: opcoes.senhaTemporaria ?? false,
      },
    });
  }
  return { id: funcionario.id, email, senha };
}

/**
 * Navegador simulado: guarda cookies (sessão e XSRF) entre requisições e envia
 * o cabeçalho X-XSRF-TOKEN nas escritas, como o HttpClient do Angular faz.
 */
export class Navegador {
  readonly agente: ReturnType<typeof request.agent>;
  private xsrf = '';

  constructor(app: INestApplication<App>) {
    this.agente = request.agent(app.getHttpServer());
  }

  async preparar(): Promise<this> {
    const resposta = await this.agente.get('/api/saude');
    const cookies = ([] as string[]).concat(resposta.headers['set-cookie'] ?? []);
    const cookie = cookies.find((linha) => linha.startsWith('XSRF-TOKEN='));
    if (!cookie) throw new Error('A API não emitiu o cookie XSRF-TOKEN.');
    this.xsrf = cookie.split(';')[0].split('=')[1];
    return this;
  }

  get(url: string) {
    return this.agente.get(url);
  }

  post(url: string, corpo?: object) {
    return this.agente.post(url).set('X-XSRF-TOKEN', this.xsrf).send(corpo);
  }

  put(url: string, corpo?: object) {
    return this.agente.put(url).set('X-XSRF-TOKEN', this.xsrf).send(corpo);
  }

  patch(url: string, corpo?: object) {
    return this.agente.patch(url).set('X-XSRF-TOKEN', this.xsrf).send(corpo);
  }

  entrar(email: string, senha: string) {
    return this.post('/api/auth/login', { email, senha });
  }
}

export async function navegadorLogado(
  app: INestApplication<App>,
  email: string,
  senha: string,
): Promise<Navegador> {
  const navegador = await new Navegador(app).preparar();
  const resposta = await navegador.entrar(email, senha);
  if (resposta.status !== 200) throw new Error(`Login falhou: ${JSON.stringify(resposta.body)}`);
  return navegador;
}

/** Extrai o valor de um cookie emitido numa resposta. */
export function cookieDaResposta(resposta: request.Response, nome: string): string | undefined {
  const linhas = ([] as string[]).concat(resposta.headers['set-cookie'] ?? []);
  return linhas.find((linha) => linha.startsWith(`${nome}=`))?.split(';')[0].slice(nome.length + 1);
}
