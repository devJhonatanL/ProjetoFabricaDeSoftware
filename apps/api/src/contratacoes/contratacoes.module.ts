import { Module } from '@nestjs/common';
import { ContratacoesController } from './contratacoes.controller.js';
import { ContratacoesRepositorio } from './contratacoes.repositorio.js';
import { ContratacoesService } from './contratacoes.service.js';

@Module({
  controllers: [ContratacoesController],
  providers: [ContratacoesService, ContratacoesRepositorio],
  exports: [ContratacoesService],
})
export class ContratacoesModule {}
