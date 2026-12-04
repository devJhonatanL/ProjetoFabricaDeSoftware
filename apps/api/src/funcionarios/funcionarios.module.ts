import { Module } from '@nestjs/common';
import { AutenticacaoModule } from '../autenticacao/autenticacao.module.js';
import { FuncionariosController } from './funcionarios.controller.js';
import { FuncionariosRepositorio } from './funcionarios.repositorio.js';
import { FuncionariosService } from './funcionarios.service.js';
import { PermissoesController } from './permissoes.controller.js';

@Module({
  imports: [AutenticacaoModule],
  controllers: [FuncionariosController, PermissoesController],
  providers: [FuncionariosService, FuncionariosRepositorio],
  exports: [FuncionariosService],
})
export class FuncionariosModule {}
