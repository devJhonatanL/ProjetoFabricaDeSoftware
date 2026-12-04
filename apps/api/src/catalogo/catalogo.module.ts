import { Module } from '@nestjs/common';
import { PlanosController, TiposServicoController } from './catalogo.controller.js';
import { CatalogoRepositorio } from './catalogo.repositorio.js';
import { CatalogoService } from './catalogo.service.js';

@Module({
  controllers: [TiposServicoController, PlanosController],
  providers: [CatalogoService, CatalogoRepositorio],
  exports: [CatalogoService],
})
export class CatalogoModule {}
