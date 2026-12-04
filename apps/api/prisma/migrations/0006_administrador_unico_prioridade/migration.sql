-- Decisões do responsável (29/11/2026).

-- 1) O sistema admite um único Administrador. O índice único parcial garante
--    a regra também sob cadastros e edições simultâneos.
CREATE UNIQUE INDEX uq_funcionario_administrador_unico
  ON funcionario ((true)) WHERE perfil = 'ADMINISTRADOR';

-- 2) Prioridade obrigatória a partir do agendamento (Tabela 59 passa a "Sim").
--    Só OS Aberta (ainda não agendada) ou Cancelada antes do agendamento podem
--    estar sem prioridade.
ALTER TABLE ordem_servico ADD CONSTRAINT ck_os_prioridade_apos_agendamento
  CHECK (prioridade IS NOT NULL OR status IN ('ABERTA', 'CANCELADA'));
