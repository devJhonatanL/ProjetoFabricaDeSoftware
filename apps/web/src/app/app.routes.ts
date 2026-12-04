import { Routes } from '@angular/router';
import { autenticadoGuard, perfilGuard, visitanteGuard } from './core/guards';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [visitanteGuard],
    loadComponent: () => import('./features/auth/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [autenticadoGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./features/inicio/inicio').then((m) => m.Inicio),
      },
      {
        path: 'trocar-senha',
        loadComponent: () => import('./features/auth/trocar-senha').then((m) => m.TrocarSenha),
      },
      {
        path: 'funcionarios',
        canActivate: [perfilGuard('ADMINISTRADOR')],
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./features/funcionarios/lista-funcionarios').then((m) => m.ListaFuncionarios),
          },
          {
            path: 'novo',
            loadComponent: () =>
              import('./features/funcionarios/formulario-funcionario').then((m) => m.FormularioFuncionario),
          },
          {
            path: ':id',
            loadComponent: () =>
              import('./features/funcionarios/formulario-funcionario').then((m) => m.FormularioFuncionario),
          },
        ],
      },
      {
        path: 'clientes',
        canActivate: [perfilGuard('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR')],
        children: [
          {
            path: '',
            loadComponent: () => import('./features/clientes/lista-clientes').then((m) => m.ListaClientes),
          },
          {
            path: 'novo',
            canActivate: [perfilGuard('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')],
            loadComponent: () =>
              import('./features/clientes/formulario-cliente').then((m) => m.FormularioCliente),
          },
          {
            path: ':id',
            loadComponent: () =>
              import('./features/clientes/formulario-cliente').then((m) => m.FormularioCliente),
          },
        ],
      },
      {
        // UC-10: Administrador, Atendente e Supervisor técnico; UC-12: Administrador e Atendente. UC-11: todos (Técnico só as atribuídas, filtrado pela API).
        path: 'ordens-servico',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/ordens-servico/lista-os').then((m) => m.ListaOs),
          },
          {
            path: 'nova',
            canActivate: [perfilGuard('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')],
            loadComponent: () => import('./features/ordens-servico/abrir-os').then((m) => m.AbrirOs),
          },
          {
            path: ':numero',
            loadComponent: () => import('./features/ordens-servico/detalhe-os').then((m) => m.DetalheOs),
          },
        ],
      },
      {
        // UC-08 (manter): Administrador e Atendente. UC-09 (consultar): também Supervisor e Gestor.
        path: 'contratacoes',
        canActivate: [perfilGuard('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO', 'GESTOR')],
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./features/contratacoes/lista-contratacoes').then((m) => m.ListaContratacoes),
          },
          {
            path: 'nova',
            canActivate: [perfilGuard('ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO')],
            loadComponent: () =>
              import('./features/contratacoes/formulario-contratacao').then((m) => m.FormularioContratacao),
          },
          {
            path: ':id',
            loadComponent: () =>
              import('./features/contratacoes/formulario-contratacao').then((m) => m.FormularioContratacao),
          },
        ],
      },
      {
        // UC-07: todos os perfis com acesso consultam; só o Administrador mantém.
        path: 'catalogo',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'planos' },
          {
            path: 'planos',
            loadComponent: () => import('./features/catalogo/lista-planos').then((m) => m.ListaPlanos),
          },
          {
            path: 'planos/novo',
            canActivate: [perfilGuard('ADMINISTRADOR')],
            loadComponent: () => import('./features/catalogo/formulario-plano').then((m) => m.FormularioPlano),
          },
          {
            path: 'planos/:id',
            canActivate: [perfilGuard('ADMINISTRADOR')],
            loadComponent: () => import('./features/catalogo/formulario-plano').then((m) => m.FormularioPlano),
          },
          {
            path: 'tipos',
            loadComponent: () => import('./features/catalogo/lista-tipos').then((m) => m.ListaTipos),
          },
          {
            path: 'tipos/novo',
            canActivate: [perfilGuard('ADMINISTRADOR')],
            loadComponent: () => import('./features/catalogo/formulario-tipo').then((m) => m.FormularioTipo),
          },
          {
            path: 'tipos/:id',
            canActivate: [perfilGuard('ADMINISTRADOR')],
            loadComponent: () => import('./features/catalogo/formulario-tipo').then((m) => m.FormularioTipo),
          },
        ],
      },
      {
        // RF-06 / UC-21: Administrador e Gestor.
        path: 'relatorios',
        canActivate: [perfilGuard('ADMINISTRADOR', 'GESTOR')],
        loadComponent: () => import('./features/relatorios/relatorio-os').then((m) => m.RelatorioOs),
      },
      {
        path: 'permissoes',
        canActivate: [perfilGuard('ADMINISTRADOR')],
        loadComponent: () => import('./features/permissoes/permissoes').then((m) => m.Permissoes),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
