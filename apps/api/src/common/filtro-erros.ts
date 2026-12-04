import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { CorpoErro, ErroApi, itemErro } from './erro-api.js';
import { classificarErroBanco } from './erros-banco.js';

/**
 * Converte qualquer exceção para o envelope de erro da API. Nunca expõe SQL,
 * stack trace ou detalhes internos. Erros do banco recebem mensagens próprias
 * (MSGE-39 a MSGE-41 ou o código do gatilho); só falhas realmente
 * inesperadas do servidor viram MSGE-11 (HTTP 500).
 */
@Catch()
export class FiltroErros implements ExceptionFilter {
  private readonly logger = new Logger(FiltroErros.name);

  catch(excecao: unknown, host: ArgumentsHost): void {
    const resposta = host.switchToHttp().getResponse<Response>();
    const { status, corpo } = this.traduzir(excecao);
    resposta.status(status).json(corpo);
  }

  private traduzir(excecao: unknown): { status: number; corpo: CorpoErro } {
    if (excecao instanceof ErroApi) {
      return { status: excecao.getStatus(), corpo: excecao.getResponse() as CorpoErro };
    }
    if (excecao instanceof ThrottlerException) {
      return { status: HttpStatus.TOO_MANY_REQUESTS, corpo: itemErro('MSGE-31') };
    }
    if (excecao instanceof HttpException) {
      const status = excecao.getStatus();
      if (status === HttpStatus.NOT_FOUND) return { status, corpo: itemErro('MSGE-42') };
      if (status === HttpStatus.FORBIDDEN) return { status, corpo: itemErro('MSGE-07') };
      if (status === HttpStatus.UNAUTHORIZED) return { status, corpo: itemErro('MSGE-28') };
      // JSON malformado e afins: tratados como requisição inválida.
      if (status < 500) return { status: HttpStatus.BAD_REQUEST, corpo: itemErro('MSGE-01') };
    }
    const banco = classificarErroBanco(excecao);
    this.logger.error(
      excecao instanceof Error ? (excecao.stack ?? excecao.message) : String(excecao),
    );
    if (banco) return { status: banco.status, corpo: itemErro(banco.codigo) };
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, corpo: itemErro('MSGE-11') };
  }
}
