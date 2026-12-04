import { existsSync } from 'node:fs';

/**
 * Fora do Docker, carrega o .env da raiz do repositório. Variáveis já definidas
 * no ambiente (Compose, testes) têm precedência: loadEnvFile não as sobrescreve.
 */
export function carregarEnvLocal(): void {
  const arquivo = new URL('../../../.env', import.meta.url);
  if (existsSync(arquivo)) process.loadEnvFile(arquivo);
}
