import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AgendamentoModule } from './agendamento/agendamento.module.js';
import { ExecucaoModule } from './execucao/execucao.module.js';
import { PainelModule } from './painel/painel.module.js';
import { RelatoriosModule } from './relatorios/relatorios.module.js';
import { AutenticacaoModule } from './autenticacao/autenticacao.module.js';
import { CatalogoModule } from './catalogo/catalogo.module.js';
import { ClientesModule } from './clientes/clientes.module.js';
import { ContratacoesModule } from './contratacoes/contratacoes.module.js';
import { FiltroErros } from './common/filtro-erros.js';
import { DatabaseModule } from './database/database.module.js';
import { FuncionariosModule } from './funcionarios/funcionarios.module.js';
import { OrdensServicoModule } from './ordens-servico/ordens-servico.module.js';
import { SaudeModule } from './saude/saude.module.js';

@Module({
  imports: [DatabaseModule, AutenticacaoModule, SaudeModule, FuncionariosModule, ClientesModule, CatalogoModule, ContratacoesModule, OrdensServicoModule, AgendamentoModule, ExecucaoModule, RelatoriosModule, PainelModule],
  providers: [{ provide: APP_FILTER, useClass: FiltroErros }],
})
export class AppModule {}
