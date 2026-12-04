import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Infraestrutura compartilhada: o acesso ao PostgreSQL passa sempre pelo PrismaService. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
