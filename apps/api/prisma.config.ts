import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

// Fora do Docker, carrega o .env da raiz. Variáveis já definidas no ambiente
// (Compose, testes) têm precedência: loadEnvFile não as sobrescreve.
const arquivoEnv = new URL('../../.env', import.meta.url);
if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: env('DATABASE_URL') },
});
