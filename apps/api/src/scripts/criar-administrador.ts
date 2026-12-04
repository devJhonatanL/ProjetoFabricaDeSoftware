/**
 * Cria o primeiro Administrador. Recusa se já existir um
 * Administrador ativo. A senha temporária é gerada aleatoriamente e exibida
 * uma única vez; o Administrador deve trocá-la no primeiro acesso.
 *
 * Uso (Docker): docker compose exec api node dist/scripts/criar-administrador.js \
 *   --nome "Nome" --email admin@exemplo.com --telefone 62999999999 [--cargo Administrador]
 */
import { NestFactory } from '@nestjs/core';
import { parseArgs } from 'node:util';
import { carregarEnvLocal } from '../carregar-env.js';

carregarEnvLocal();
const { AppModule } = await import('../app.module.js');
const { FuncionariosService } = await import('../funcionarios/funcionarios.service.js');
const { ErroApi } = await import('../common/erro-api.js');

const { values } = parseArgs({
  options: {
    nome: { type: 'string' },
    email: { type: 'string' },
    telefone: { type: 'string' },
    cargo: { type: 'string', default: 'Administrador' },
  },
});

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const criado = await app.get(FuncionariosService).criarAdministradorInicial({
    nome: values.nome ?? '',
    email: values.email ?? '',
    telefone: values.telefone ?? '',
    cargo: values.cargo ?? 'Administrador',
  });
  console.log('Administrador criado.');
  console.log(`  Código:           ${criado.codigoInterno}`);
  console.log(`  E-mail (login):   ${criado.email}`);
  console.log(`  Senha temporária: ${criado.senhaTemporaria}`);
  console.log('Anote a senha agora: ela não será exibida novamente e deve ser trocada no primeiro acesso.');
} catch (erro) {
  if (erro instanceof ErroApi) {
    const corpo = erro.getResponse() as { erros?: { mensagem: string }[]; mensagem: string };
    for (const item of corpo.erros ?? [corpo]) console.error(`Erro: ${item.mensagem}`);
  } else {
    console.error(`Erro: ${(erro as Error).message}`);
  }
  process.exitCode = 1;
} finally {
  await app.close();
}
