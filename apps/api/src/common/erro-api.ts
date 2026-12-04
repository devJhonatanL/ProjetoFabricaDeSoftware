import { HttpException, HttpStatus } from '@nestjs/common';
import { CodigoMensagem, mensagem } from './mensagens.js';

export interface ItemErro {
  codigo: CodigoMensagem;
  mensagem: string;
  campo?: string;
}

export interface CorpoErro extends ItemErro {
  erros?: ItemErro[];
}

/** Rótulos exibidos nas mensagens com {campo}. */
const ROTULOS: Record<string, string> = {
  email: 'e-mail',
  senhaTemporaria: 'senha temporária',
  novaSenha: 'nova senha',
  confirmacao: 'confirmação',
  tipoPessoa: 'tipo de pessoa',
  nomeOuRazaoSocial: 'nome ou razão social',
  cpfOuCnpj: 'CPF ou CNPJ',
  endereco: 'endereço',
  uf: 'UF',
  descricao: 'descrição',
  tipoServicoId: 'tipo de serviço',
  clienteId: 'cliente',
  servicoContratadoId: 'serviço contratado',
  servicoSolicitado: 'serviço solicitado',
  dataInicial: 'data inicial',
  dataFinal: 'data final',
  tecnicoId: 'técnico',
  dataVisita: 'data da visita',
  horarioVisita: 'horário',
  justificativa: 'justificativa',
  dataConclusao: 'data de conclusão',
  horaConclusao: 'hora de conclusão',
  observacoes: 'observações',
};

export function rotulo(campo: string): string {
  return ROTULOS[campo] ?? campo;
}

export function itemErro(codigo: CodigoMensagem, campo?: string): ItemErro {
  return {
    codigo,
    mensagem: mensagem(codigo, campo ? rotulo(campo) : undefined),
    ...(campo ? { campo } : {}),
  };
}

/**
 * Erro com o contrato de resposta da API: `codigo`, `mensagem`, `campo` e,
 * para validação (400), a lista `erros` com um item por campo inválido.
 */
export class ErroApi extends HttpException {
  constructor(status: HttpStatus, codigo: CodigoMensagem, campo?: string) {
    super(itemErro(codigo, campo), status);
  }

  static validacao(erros: ItemErro[]): ErroApi {
    const erro = new ErroApi(HttpStatus.BAD_REQUEST, erros[0].codigo, erros[0].campo);
    (erro.getResponse() as CorpoErro).erros = erros;
    return erro;
  }

  static naoEncontrado(): ErroApi {
    return new ErroApi(HttpStatus.NOT_FOUND, 'MSGE-42');
  }

  static semPermissao(): ErroApi {
    return new ErroApi(HttpStatus.FORBIDDEN, 'MSGE-07');
  }

  static sessaoExpirada(): ErroApi {
    return new ErroApi(HttpStatus.UNAUTHORIZED, 'MSGE-28');
  }
}
