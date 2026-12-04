import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Publico } from '../autenticacao/decoradores.js';
import { EstadoSaude, SaudeService } from './saude.service.js';

/** Verificação de infraestrutura usada pelo Compose e pela tela inicial. Não expõe dados de negócio. */
@Controller('saude')
export class SaudeController {
  constructor(private readonly saude: SaudeService) {}

  @Get()
  @Publico()
  async obter(@Res({ passthrough: true }) resposta: Response): Promise<EstadoSaude> {
    const estado = await this.saude.verificar();
    if (estado.banco !== 'ok') resposta.status(HttpStatus.SERVICE_UNAVAILABLE);
    return estado;
  }
}
