import { ArgumentsHost } from '@nestjs/common';
import { classificarErroBanco } from './erros-banco.js';
import { FiltroErros } from './filtro-erros.js';

/** Executa o filtro global e devolve o status e o corpo enviados ao cliente. */
function responder(erro: unknown): { status: number; corpo: { codigo: string; mensagem: string } } {
  const saida = { status: 0, corpo: { codigo: '', mensagem: '' } };
  const resposta = {
    status(s: number) {
      saida.status = s;
      return this;
    },
    json(c: { codigo: string; mensagem: string }) {
      saida.corpo = c;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => resposta }) } as unknown as ArgumentsHost;
  const filtro = new FiltroErros();
  (filtro as unknown as { logger: { error: () => void } }).logger = { error: () => undefined };
  filtro.catch(erro, host);
  return saida;
}

describe('Tratamento de erros do banco e do servidor', () => {
  /** Formato do Prisma 7 com o driver adapter do PostgreSQL. */
  const doBanco = (sqlstate: string, mensagemBanco: string) => ({
    name: 'PrismaClientKnownRequestError',
    code: 'P2039',
    message: 'Invalid `prisma.x.create()` invocation: texto com trechos do código-fonte, MSGE-99',
    meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode: sqlstate, originalMessage: mensagemBanco, kind: 'postgres' } } },
  });

  it.each([
    ['unicidade (P2002)', { code: 'P2002', meta: { target: ['email'] } }, 409, 'MSGE-40'],
    ['chave estrangeira (P2003)', { code: 'P2003', meta: {} }, 409, 'MSGE-40'],
    ['unicidade (SQLSTATE 23505)', doBanco('23505', 'duplicate key value violates unique constraint'), 409, 'MSGE-40'],
    ['chave estrangeira (SQLSTATE 23503)', doBanco('23503', 'violates foreign key constraint'), 409, 'MSGE-40'],
    ['restrição CHECK (SQLSTATE 23514)', doBanco('23514', 'violates check constraint'), 400, 'MSGE-41'],
    ['NOT NULL (P2011)', { code: 'P2011', meta: {} }, 400, 'MSGE-41'],
    ['registro inexistente (P2025)', { code: 'P2025', meta: {} }, 404, 'MSGE-42'],
    ['gatilho com código de mensagem', doBanco('P0001', 'MSGE-18'), 409, 'MSGE-18'],
    ['banco fora do ar (P1001)', { code: 'P1001', message: "Can't reach database server" }, 503, 'MSGE-39'],
    ['conexão encerrada pelo servidor (57P01)', doBanco('57P01', 'terminating connection'), 503, 'MSGE-39'],
    ['conexão recusada', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }), 503, 'MSGE-39'],
  ])('%s', (_caso, erro, status, codigo) => {
    expect(classificarErroBanco(erro)).toEqual({ status, codigo });
    const r = responder(erro);
    expect(r.status).toBe(status);
    expect(r.corpo.codigo).toBe(codigo);
  });

  it('erro que não vem do banco continua como falha do servidor (MSGE-11, HTTP 500)', () => {
    expect(classificarErroBanco(new TypeError('x is undefined'))).toBeNull();
    const r = responder(new TypeError('x is undefined'));
    expect(r.status).toBe(500);
    expect(r.corpo.codigo).toBe('MSGE-11');
    expect(r.corpo.mensagem).not.toMatch(/conexão/i);
  });
});
