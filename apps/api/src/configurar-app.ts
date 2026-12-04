import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { Express } from 'express';
import { emitirTokenXsrf } from './autenticacao/csrf.js';

/** Configuração comum ao servidor e aos testes e2e, para que ambos se comportem igual. */
export function configurarApp(app: INestApplication): void {
  // Atrás do nginx do Compose: o IP real do cliente (usado no limite de login) vem do proxy.
  (app.getHttpAdapter().getInstance() as Express).set('trust proxy', 1);
  app.use(cookieParser());
  app.use(emitirTokenXsrf);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
}
