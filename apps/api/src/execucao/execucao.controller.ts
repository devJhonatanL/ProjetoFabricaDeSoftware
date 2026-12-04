import { Body, Controller, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Perfis, UsuarioAtual, type UsuarioSessao } from '../autenticacao/decoradores.js';
import { ExecucaoService } from './execucao.service.js';

/**
 * Ações do ciclo de vida da OS (diagrama de estados da OS, monografia Seção 6.3.5.2). Os perfis abaixo
 * filtram a rota; o serviço confere a atribuição do Técnico e o estado.
 */
@Controller('ordens-servico/:numero')
export class ExecucaoController {
  constructor(private readonly execucao: ExecucaoService) {}

  @Post('iniciar')
  @Perfis('ADMINISTRADOR', 'TECNICO')
  @HttpCode(200)
  iniciar(@Param('numero') numero: string, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.execucao.iniciar(numero, usuario);
  }

  @Put('execucao')
  @Perfis('ADMINISTRADOR', 'TECNICO')
  registrar(@Param('numero') numero: string, @Body() corpo: unknown, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.execucao.registrarExecucao(numero, corpo, usuario);
  }

  @Post('concluir')
  @Perfis('ADMINISTRADOR', 'TECNICO')
  @HttpCode(200)
  concluir(@Param('numero') numero: string, @Body() corpo: unknown, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.execucao.concluir(numero, corpo, usuario);
  }

  @Post('cancelar')
  @Perfis('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')
  @HttpCode(200)
  cancelar(@Param('numero') numero: string, @Body() corpo: unknown, @UsuarioAtual() usuario: UsuarioSessao) {
    return this.execucao.cancelar(numero, corpo, usuario);
  }
}
