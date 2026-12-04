import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/** Alterna entre Planos e Tipos de serviço (UC-07, fluxo principal e FA-01). */
@Component({
  selector: 'app-abas-catalogo',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="abas" aria-label="Catálogo">
      <a routerLink="/catalogo/planos" routerLinkActive="ativa" [routerLinkActiveOptions]="{ exact: true }">Planos</a>
      <a routerLink="/catalogo/tipos" routerLinkActive="ativa" [routerLinkActiveOptions]="{ exact: true }">Tipos de serviço</a>
    </nav>
  `,
})
export class AbasCatalogo {}
