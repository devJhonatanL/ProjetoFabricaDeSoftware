import { Module } from '@nestjs/common';
import { OrdensServicoModule } from '../ordens-servico/ordens-servico.module.js';
import { AgendamentoController } from './agendamento.controller.js';
import { AgendamentoRepositorio } from './agendamento.repositorio.js';
import { AgendamentoService } from './agendamento.service.js';

@Module({
  imports: [OrdensServicoModule],
  controllers: [AgendamentoController],
  providers: [AgendamentoService, AgendamentoRepositorio],
  exports: [AgendamentoRepositorio],
})
export class AgendamentoModule {}
