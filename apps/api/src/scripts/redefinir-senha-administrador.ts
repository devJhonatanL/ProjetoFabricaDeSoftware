/**
 * Redefine a senha do Administrador quando ela foi esquecida. Gera uma senha
 * temporária aleatória, exibida uma única vez, que deve ser trocada no primeiro
 * acesso; as sessões abertas do Administrador são encerradas. Só quem tem acesso
 * ao servidor (Docker) consegue executar.
 *
 * Uso (Docker): docker compose exec api node dist/scripts/redefinir-senha-administrador.js
 */
import { NestFactory } from '@nestjs/core';
import { carregarEnvLocal } from '../carregar-env.js';

carregarEnvLocal();
const { AppModule } = await import('../app.module.js');
const { FuncionariosService } = await import('../funcionarios/funcionarios.service.js');

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const admin = await app.get(FuncionariosService).redefinirSenhaAdministrador();
  console.log('Senha do Administrador redefinida.');
  console.log(`  Nome:             ${admin.nome} (${admin.codigoInterno})`);
  console.log(`  E-mail (login):   ${admin.email}`);
  console.log(`  Senha temporária: ${admin.senhaTemporaria}`);
  console.log('Anote a senha agora: ela não será exibida novamente e deve ser trocada no primeiro acesso.');
} catch (erro) {
  console.error(`Erro: ${(erro as Error).message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
