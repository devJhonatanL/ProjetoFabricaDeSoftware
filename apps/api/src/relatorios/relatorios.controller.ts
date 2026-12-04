import { Controller, Get, Header, Query, StreamableFile } from '@nestjs/common';
import { Perfis, UsuarioAtual, type UsuarioSessao } from '../autenticacao/decoradores.js';
import { RelatoriosService } from './relatorios.service.js';

/** RF-06 / UC-21: Administrador e Gestor consultam, imprimem e exportam; os demais recebem MSGE-07. */
@Controller('relatorios/ordens-servico')
@Perfis('ADMINISTRADOR', 'GESTOR')
export class RelatoriosController {
  constructor(private readonly relatorios: RelatoriosService) {}

  @Get()
  consultar(@Query() consulta: unknown) {
    return this.relatorios.consultar(consulta);
  }

  /**
   * O arquivo só é enviado depois de gerado por inteiro (UC-21, FA-01). O tipo
   * application/pdf é definido pelo StreamableFile apenas no sucesso; erros de
   * validação ou de geração continuam saindo em JSON.
   */
  @Get('pdf')
  @Header('Cache-Control', 'no-store')
  async pdf(@Query() consulta: unknown, @UsuarioAtual() usuario: UsuarioSessao): Promise<StreamableFile> {
    const { nome, conteudo } = await this.relatorios.gerarPdf(consulta, usuario);
    return new StreamableFile(conteudo, {
      type: 'application/pdf',
      disposition: `attachment; filename="${nome}"`,
      length: conteudo.length,
    });
  }
}
