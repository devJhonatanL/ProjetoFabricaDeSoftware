-- Decisão do responsável (30/11/2026): o tipo status_os passa a ter somente os
-- cinco status do sistema. O PostgreSQL não remove valores de um ENUM; por isso o
-- tipo é recriado e as colunas são convertidas.

-- 1) Histórico antigo: os registros que usavam AGUARDANDO_APROVACAO passam a
--    Em Atendimento (estado em que a OS estava de fato). Os registros, datas,
--    autores e motivos são mantidos; só o valor do status muda. A regra de
--    somente inclusão é suspensa apenas durante esta conversão.
ALTER TABLE historico_status DISABLE TRIGGER tg_historico_somente_inclusao;

UPDATE historico_status SET status_anterior = 'EM_ATENDIMENTO'
 WHERE status_anterior = 'AGUARDANDO_APROVACAO';
UPDATE historico_status SET status_novo = 'EM_ATENDIMENTO'
 WHERE status_novo = 'AGUARDANDO_APROVACAO';

-- 2) Restrições que citam valores do tipo são recriadas depois da conversão.
ALTER TABLE ordem_servico DROP CONSTRAINT ck_os_sem_aguardando_aprovacao;
ALTER TABLE ordem_servico DROP CONSTRAINT ck_os_cancelamento;
ALTER TABLE ordem_servico DROP CONSTRAINT ck_os_prioridade_apos_agendamento;

-- 3) Novo tipo com os cinco status.
ALTER TYPE status_os RENAME TO status_os_antigo;
CREATE TYPE status_os AS ENUM ('ABERTA', 'AGENDADA', 'EM_ATENDIMENTO', 'CONCLUIDA', 'CANCELADA');

ALTER TABLE ordem_servico ALTER COLUMN status DROP DEFAULT;
ALTER TABLE ordem_servico
  ALTER COLUMN status TYPE status_os USING status::text::status_os;
ALTER TABLE ordem_servico ALTER COLUMN status SET DEFAULT 'ABERTA';

ALTER TABLE historico_status
  ALTER COLUMN status_anterior TYPE status_os USING status_anterior::text::status_os,
  ALTER COLUMN status_novo     TYPE status_os USING status_novo::text::status_os;

DROP TYPE status_os_antigo;

ALTER TABLE ordem_servico ADD CONSTRAINT ck_os_cancelamento
  CHECK (status <> 'CANCELADA' OR justificativa_cancelamento IS NOT NULL);
ALTER TABLE ordem_servico ADD CONSTRAINT ck_os_prioridade_apos_agendamento
  CHECK (prioridade IS NOT NULL OR status IN ('ABERTA', 'CANCELADA'));

ALTER TABLE historico_status ENABLE TRIGGER tg_historico_somente_inclusao;
