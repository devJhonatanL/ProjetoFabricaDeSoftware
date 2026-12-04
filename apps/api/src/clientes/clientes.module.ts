import { Module } from '@nestjs/common';
import { ClientesController } from './clientes.controller.js';
import { ClientesRepositorio } from './clientes.repositorio.js';
import { ClientesService } from './clientes.service.js';

@Module({
  controllers: [ClientesController],
  providers: [ClientesService, ClientesRepositorio],
  exports: [ClientesService],
})
export class ClientesModule {}
