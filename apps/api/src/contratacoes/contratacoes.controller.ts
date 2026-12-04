import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Perfis } from '../autenticacao/decoradores.js';
import { idDaRota } from '../common/validacao.js';
import { ContratacoesService } from './contratacoes.service.js';

/**
 * Manutenção (UC-08): Administrador e Atendente.
 * Consulta (UC-09): também Supervisor técnico e Gestor. O Técnico não faz
 * consulta geral; recebe os dados da instalação só nas OS atribuídas (UC-11).
 */
@Controller('servicos-contratados')
export class ContratacoesController {
  constructor(private readonly contratacoes: ContratacoesService) {}

  @Get()
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR')
  listar(@Query() consulta: unknown) {
    return this.contratacoes.listar(consulta);
  }

  @Get(':id')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR')
  obter(@Param('id') id: string) {
    return this.contratacoes.obter(idDaRota(id));
  }

  @Post()
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  @HttpCode(201)
  criar(@Body() corpo: unknown) {
    return this.contratacoes.criar(corpo);
  }

  @Put(':id')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  editar(@Param('id') id: string, @Body() corpo: unknown) {
    return this.contratacoes.editar(idDaRota(id), corpo);
  }

  @Patch(':id/status')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  alterarStatus(@Param('id') id: string, @Body() corpo: unknown) {
    return this.contratacoes.alterarStatus(idDaRota(id), corpo);
  }
}
