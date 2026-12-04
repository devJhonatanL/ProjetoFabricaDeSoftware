import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { mensagem } from '../common/mensagens.js';
import { AutenticacaoService, UsuarioResposta } from './autenticacao.service.js';
import { COOKIE_SESSAO, definirCookieSessao, limparCookieSessao } from './cookies.js';
import {
  PermiteSenhaTemporaria,
  Publico,
  QualquerPerfil,
  UsuarioAtual,
  type UsuarioSessao,
} from './decoradores.js';

@Controller('auth')
export class AutenticacaoController {
  constructor(private readonly autenticacao: AutenticacaoService) {}

  @Post('login')
  @Publico()
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  async entrar(
    @Body() corpo: unknown,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<{ usuario: UsuarioResposta }> {
    const { token, usuario } = await this.autenticacao.entrar(corpo);
    definirCookieSessao(resposta, token);
    return { usuario };
  }

  @Get('me')
  @QualquerPerfil()
  @PermiteSenhaTemporaria()
  eu(@UsuarioAtual() usuario: UsuarioSessao): { usuario: UsuarioResposta } {
    return { usuario: this.autenticacao.usuarioAtual(usuario) };
  }

  @Post('trocar-senha')
  @QualquerPerfil()
  @PermiteSenhaTemporaria()
  @HttpCode(200)
  async trocarSenha(
    @UsuarioAtual() usuario: UsuarioSessao,
    @Body() corpo: unknown,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<{ codigo: 'MSGS-09'; mensagem: string }> {
    const { token } = await this.autenticacao.trocarSenha(usuario, corpo);
    definirCookieSessao(resposta, token);
    return { codigo: 'MSGS-09', mensagem: mensagem('MSGS-09') };
  }

  @Post('logout')
  @Publico()
  @HttpCode(204)
  async sair(@Req() requisicao: Request, @Res({ passthrough: true }) resposta: Response): Promise<void> {
    const cookies = requisicao.cookies as Record<string, string | undefined>;
    await this.autenticacao.sair(cookies[COOKIE_SESSAO]);
    limparCookieSessao(resposta);
  }
}
