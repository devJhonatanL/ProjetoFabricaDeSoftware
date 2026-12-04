import { Module } from '@nestjs/common';
import { AgendamentoModule } from '../agendamento/agendamento.module.js';
import { OrdensServicoModule } from '../ordens-servico/ordens-servico.module.js';
import { ExecucaoController } from './execucao.controller.js';
import { ExecucaoRepositorio } from './execucao.repositorio.js';
import { ExecucaoService } from './execucao.service.js';

@Module({
  imports: [OrdensServicoModule, AgendamentoModule],
  controllers: [ExecucaoController],
  providers: [ExecucaoService, ExecucaoRepositorio],
})
export class ExecucaoModule {}
