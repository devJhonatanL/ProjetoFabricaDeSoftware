import { Controller, Get } from '@nestjs/common';
import { QualquerPerfil, UsuarioAtual, type UsuarioSessao } from '../autenticacao/decoradores.js';
import { PainelService } from './painel.service.js';

/** Painel da página inicial: todos os perfis com acesso; o Técnico vê só as OS atribuídas a ele. */
@Controller('painel')
@QualquerPerfil()
export class PainelController {
  constructor(private readonly painel: PainelService) {}

  @Get()
  resumo(@UsuarioAtual() usuario: UsuarioSessao) {
    return this.painel.resumo(usuario);
  }
}
