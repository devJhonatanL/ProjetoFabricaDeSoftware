import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Perfis, UsuarioAtual, type UsuarioSessao } from '../autenticacao/decoradores.js';
import { idDaRota } from '../common/validacao.js';
import { FuncionariosService } from './funcionarios.service.js';

/** Somente o Administrador gerencia funcionários (UC-01). */
@Controller('funcionarios')
@Perfis('ADMINISTRADOR')
export class FuncionariosController {
  constructor(private readonly funcionarios: FuncionariosService) {}

  @Get()
  listar(@Query() consulta: unknown) {
    return this.funcionarios.listar(consulta);
  }

  @Get(':id')
  obter(@Param('id') id: string) {
    return this.funcionarios.obter(idDaRota(id));
  }

  @Post()
  @HttpCode(201)
  criar(@Body() corpo: unknown) {
    return this.funcionarios.criar(corpo);
  }

  @Put(':id')
  editar(@Param('id') id: string, @Body() corpo: unknown, @UsuarioAtual() autor: UsuarioSessao) {
    return this.funcionarios.editar(idDaRota(id), corpo, autor);
  }

  @Patch(':id/status')
  alterarStatus(@Param('id') id: string, @Body() corpo: unknown, @UsuarioAtual() autor: UsuarioSessao) {
    return this.funcionarios.alterarStatus(idDaRota(id), corpo, autor);
  }
}
