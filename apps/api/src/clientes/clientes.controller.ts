import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Perfis } from '../autenticacao/decoradores.js';
import { idDaRota } from '../common/validacao.js';
import { ClientesService } from './clientes.service.js';

/**
 * Manutenção (UC-03): Administrador e Atendente.
 * Consulta geral (UC-04): também Supervisor técnico e Gestor. O Técnico não
 * faz consulta geral; recebe os dados do cliente só nas OS atribuídas (UC-11).
 */
@Controller('clientes')
export class ClientesController {
  constructor(private readonly clientes: ClientesService) {}

  @Get()
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR')
  listar(@Query() consulta: unknown) {
    return this.clientes.listar(consulta);
  }

  @Get(':id')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR')
  obter(@Param('id') id: string) {
    return this.clientes.obter(idDaRota(id));
  }

  @Post()
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  @HttpCode(201)
  criar(@Body() corpo: unknown) {
    return this.clientes.criar(corpo);
  }

  @Put(':id')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  editar(@Param('id') id: string, @Body() corpo: unknown) {
    return this.clientes.editar(idDaRota(id), corpo);
  }

  @Patch(':id/status')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  alterarStatus(@Param('id') id: string, @Body() corpo: unknown) {
    return this.clientes.alterarStatus(idDaRota(id), corpo);
  }
}
