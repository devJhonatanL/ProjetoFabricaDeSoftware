import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Perfis, QualquerPerfil } from '../autenticacao/decoradores.js';
import { idDaRota } from '../common/validacao.js';
import { CatalogoService } from './catalogo.service.js';

/**
 * Consulta do catálogo (UC-07): todos os perfis com acesso, inclusive Técnico.
 * Manutenção de tipos (UC-06) e planos (UC-05): somente Administrador.
 * Não há exclusão de tipos nem de planos.
 */
@Controller('tipos-servico')
export class TiposServicoController {
  constructor(private readonly catalogo: CatalogoService) {}

  @Get()
  @QualquerPerfil()
  listar(@Query() consulta: unknown) {
    return this.catalogo.listarTipos(consulta);
  }

  @Get(':id')
  @QualquerPerfil()
  obter(@Param('id') id: string) {
    return this.catalogo.obterTipo(idDaRota(id));
  }

  @Post()
  @Perfis('ADMINISTRADOR')
  @HttpCode(201)
  criar(@Body() corpo: unknown) {
    return this.catalogo.criarTipo(corpo);
  }

  @Put(':id')
  @Perfis('ADMINISTRADOR')
  editar(@Param('id') id: string, @Body() corpo: unknown) {
    return this.catalogo.editarTipo(idDaRota(id), corpo);
  }
}

@Controller('planos')
export class PlanosController {
  constructor(private readonly catalogo: CatalogoService) {}

  @Get()
  @QualquerPerfil()
  listar(@Query() consulta: unknown) {
    return this.catalogo.listarPlanos(consulta);
  }

  @Get(':id')
  @QualquerPerfil()
  obter(@Param('id') id: string) {
    return this.catalogo.obterPlano(idDaRota(id));
  }

  @Post()
  @Perfis('ADMINISTRADOR')
  @HttpCode(201)
  criar(@Body() corpo: unknown) {
    return this.catalogo.criarPlano(corpo);
  }

  @Put(':id')
  @Perfis('ADMINISTRADOR')
  editar(@Param('id') id: string, @Body() corpo: unknown) {
    return this.catalogo.editarPlano(idDaRota(id), corpo);
  }
}
