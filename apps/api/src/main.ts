import { NestFactory } from '@nestjs/core';
import { carregarEnvLocal } from './carregar-env.js';

carregarEnvLocal();

// Importado depois de carregar o .env, pois os módulos leem process.env.
const { AppModule } = await import('./app.module.js');
const { configurarApp } = await import('./configurar-app.js');

const app = await NestFactory.create(AppModule);
configurarApp(app);
await app.listen(process.env.PORT ?? 3000);
