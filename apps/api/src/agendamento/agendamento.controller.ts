import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Perfis, UsuarioAtual, type UsuarioSessao } from '../autenticacao/decoradores.js';
import { AgendamentoService } from './agendamento.service.js';

/** UC-13: agendar, reagendar e escolher o técnico. Administrador e Supervisor técnico. */
@Controller()
@Perfis('ADMINISTRADOR', 'SUPERVISOR_TECNICO')
export class AgendamentoController {
  constructor(private readonly agendamento: AgendamentoService) {}

  @Get('tecnicos')
  tecnicos() {
    return this.agendamento.tecnicosDisponiveis();
  }

  @Post('ordens-servico/:numero/agendamento')
  @HttpCode(200)
  agendar(@Param('numero') numero: string, @Body() corpo: unknown, @UsuarioAtual() autor: UsuarioSessao) {
    return this.agendamento.agendar(numero, corpo, autor);
  }

  @Patch('ordens-servico/:numero/agendamento')
  reagendar(@Param('numero') numero: string, @Body() corpo: unknown, @UsuarioAtual() autor: UsuarioSessao) {
    return this.agendamento.reagendar(numero, corpo, autor);
  }
}
