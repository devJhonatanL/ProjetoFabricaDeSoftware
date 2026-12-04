import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const arquivoEnv = new URL('../../.env', import.meta.url);
if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv);

const urlTeste = process.env.DATABASE_URL_TESTE;
if (!urlTeste) {
  throw new Error('Defina DATABASE_URL_TESTE (veja .env.example) para rodar os testes e2e.');
}
// Proteção: os testes e2e nunca devem apontar para o banco de desenvolvimento ou produção.
if (!/\/[^/?]*teste[^/?]*(\?|$)/.test(urlTeste)) {
  throw new Error('DATABASE_URL_TESTE deve apontar para um banco cujo nome contenha "teste".');
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      DATABASE_URL: urlTeste,
      // Custo menor só nos testes, para a suíte não ficar lenta; produção usa 12.
      BCRYPT_CUSTO: '4',
      // O teste do limite de login define o próprio valor.
      LOGIN_LIMITE_POR_MINUTO: '1000',
    },
    globalSetup: ['./test/preparar-banco-teste.ts'],
    // Os arquivos compartilham o mesmo banco de teste.
    fileParallelism: false,
  },
});
