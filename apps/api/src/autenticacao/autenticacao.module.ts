import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AutenticacaoController } from './autenticacao.controller.js';
import { AutenticacaoGuard } from './autenticacao.guard.js';
import { AutenticacaoService } from './autenticacao.service.js';
import { CsrfGuard } from './csrf.js';
import { SenhasService } from './senhas.service.js';
import { SessoesService } from './sessoes.service.js';
import { TokensService } from './tokens.service.js';

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
          throw new Error('JWT_SECRET deve ter pelo menos 32 bytes (veja .env.example).');
        }
        return {
          secret,
          signOptions: { algorithm: 'HS256', expiresIn: '12h' },
          verifyOptions: { algorithms: ['HS256'] },
        };
      },
    }),
    // Proteção contra tentativas excessivas de login, por IP.
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [
          { name: 'login', ttl: 60_000, limit: Number(process.env.LOGIN_LIMITE_POR_MINUTO ?? 10) },
        ],
      }),
    }),
  ],
  controllers: [AutenticacaoController],
  providers: [
    AutenticacaoService,
    SenhasService,
    SessoesService,
    TokensService,
    // Ordem importa: CSRF antes da autenticação.
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AutenticacaoGuard },
  ],
  exports: [SenhasService, SessoesService],
})
export class AutenticacaoModule {}
