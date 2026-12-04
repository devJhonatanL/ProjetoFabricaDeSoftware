import { Injectable } from '@angular/core';

/** Confirmações exigidas pela monografia (MSGC-01 a MSGC-04). Recusar não executa nada. */
@Injectable({ providedIn: 'root' })
export class ConfirmacaoService {
  confirmar(mensagem: string): boolean {
    return window.confirm(mensagem);
  }
}

export const CONFIRMACOES = {
  inativar: 'Deseja inativar este registro? O histórico será preservado.',
  reativar: 'Deseja reativar este registro?',
  mudarParaOutros: 'Ao selecionar Outros, o funcionário perderá o acesso ao sistema. Deseja continuar?',
} as const;
