import { Controller, Get } from '@nestjs/common';
import { Perfis } from '../autenticacao/decoradores.js';
import { FuncionariosService } from './funcionarios.service.js';

/**
 * Matriz de perfis (monografia, Seção 5.1.8). É somente leitura: as permissões são
 * fixas no código, não editáveis pela interface (UC-22).
 */
export const MATRIZ_PERMISSOES = [
  {
    perfil: 'ADMINISTRADOR',
    descricao:
      'Todas as operações, inclusive execução, conclusão, impressão/PDF e consulta de permissões, sempre sujeitas às validações e transições do sistema.',
  },
  {
    perfil: 'ATENDENTE',
    descricao:
      'Gerencia clientes e contratações; abre e consulta OS; edita a solicitação e cancela a OS em Aberta ou Agendada, com justificativa; consulta planos e tipos.',
  },
  {
    perfil: 'SUPERVISOR_TECNICO',
    descricao:
      'Cadastra e edita clientes e contratações e abre OS; consulta catálogo e OS; agenda, reagenda, atribui técnico e define prioridade; cancela OS Em Atendimento, com justificativa.',
  },
  {
    perfil: 'TECNICO',
    descricao:
      'Consulta o catálogo e apenas as próprias OS, com os dados de cliente e instalação necessários; inicia, registra execução e materiais e conclui, conforme o estado.',
  },
  {
    perfil: 'GESTOR',
    descricao: 'Consulta clientes, catálogo, contratações e OS; gera, imprime e exporta relatórios.',
  },
  {
    perfil: 'OUTROS',
    descricao: 'Cadastro de funcionário sem credencial: não entra no sistema nem realiza operações.',
  },
] as const;

@Controller('permissoes')
@Perfis('ADMINISTRADOR')
export class PermissoesController {
  constructor(private readonly funcionarios: FuncionariosService) {}

  @Get()
  async consultar() {
    const { itens } = await this.funcionarios.listar({});
    return {
      perfis: MATRIZ_PERMISSOES,
      equipe: itens.map(({ id, nome, perfil, status, possuiAcesso }) => ({
        id,
        nome,
        perfil,
        status,
        possuiAcesso,
      })),
    };
  }
}
