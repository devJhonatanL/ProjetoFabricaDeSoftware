import { inject } from '@angular/core';
import { Router } from '@angular/router';

/**
 * Lê a mensagem de sucesso enviada pela tela anterior (state da navegação) e
 * a retira do histórico, para que um recarregamento não a exiba de novo.
 * Deve ser chamada no construtor do componente de destino.
 */
export function consumirMensagemSucesso(): string {
  const mensagem = inject(Router).currentNavigation()?.extras.state?.['sucesso'];
  if (typeof mensagem !== 'string') return '';
  // O roteador grava o state no histórico depois de ativar o componente.
  setTimeout(() => {
    const { sucesso: _removida, ...restante } = (history.state ?? {}) as Record<string, unknown>;
    history.replaceState(restante, '');
  });
  return mensagem;
}
