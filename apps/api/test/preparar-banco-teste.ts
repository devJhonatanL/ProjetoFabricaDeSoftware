import { execSync } from 'node:child_process';

/** Aplica as migrações versionadas no banco de teste antes da suíte e2e. */
export default function prepararBancoTeste(): void {
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL_TESTE },
  });
}
