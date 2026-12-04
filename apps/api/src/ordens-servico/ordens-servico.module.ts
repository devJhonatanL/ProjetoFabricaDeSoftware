import { Module } from '@nestjs/common';
import { OrdensServicoController } from './ordens-servico.controller.js';
import { OrdensServicoRepositorio } from './ordens-servico.repositorio.js';
import { OrdensServicoService } from './ordens-servico.service.js';

@Module({
  controllers: [OrdensServicoController],
  providers: [OrdensServicoService, OrdensServicoRepositorio],
  exports: [OrdensServicoService, OrdensServicoRepositorio],
})
export class OrdensServicoModule {}
