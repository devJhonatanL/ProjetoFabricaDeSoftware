import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Perfis, QualquerPerfil, UsuarioAtual, type UsuarioSessao } from '../autenticacao/decoradores.js';
import { OrdensServicoService } from './ordens-servico.service.js';

/**
 * Abrir (UC-10) e editar a solicitação (UC-12): Administrador e Atendente.
 * Consultar OS e histórico (UC-11): todos os perfis com acesso; o Técnico só
 * as OS atribuídas a ele (restrição aplicada no serviço).
 */
@Controller('ordens-servico')
export class OrdensServicoController {
  constructor(private readonly ordens: OrdensServicoService) {}

  @Get()
  @QualquerPerfil()
  listar(@Query() consulta: unknown, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.ordens.listar(consulta, usuario);
  }

  @Get(':numero')
  @QualquerPerfil()
  obter(@Param('numero') numero: string, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.ordens.obter(numero, usuario);
  }

  @Get(':numero/historico')
  @QualquerPerfil()
  historico(@Param('numero') numero: string, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.ordens.historico(numero, usuario);
  }

  @Post()
  // Supervisor técnico também abre OS (decisão do responsável, 30/11/2026).
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  @HttpCode(201)
  abrir(@Body() corpo: unknown, @UsuarioAtual() autor: UsuarioSessao) {
    return this.ordens.abrir(corpo, autor);
  }

  @Put(':numero')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  editarSolicitacao(@Param('numero') numero: string, @Body() corpo: unknown) {
    return this.ordens.editarSolicitacao(numero, corpo);
  }
}
