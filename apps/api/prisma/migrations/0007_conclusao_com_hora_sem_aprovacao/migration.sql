-- Decisões do responsável (30/11/2026).

-- 1) A conclusão do atendimento passa a ter data e hora (antes só a data).
--    As datas existentes viram 00:00 no horário de Brasília e, a seguir, recebem o
--    horário real da conclusão registrado no histórico, quando for do mesmo dia.
ALTER TABLE execucao
  ALTER COLUMN data_conclusao TYPE timestamptz
  USING (data_conclusao::timestamp AT TIME ZONE 'America/Sao_Paulo');

UPDATE execucao e
   SET data_conclusao = h.data_hora
  FROM (SELECT DISTINCT ON (ordem_servico_numero) ordem_servico_numero, data_hora
          FROM historico_status
         WHERE status_novo = 'CONCLUIDA'
         ORDER BY ordem_servico_numero, id DESC) h
 WHERE h.ordem_servico_numero = e.ordem_servico_numero
   AND (h.data_hora AT TIME ZONE 'America/Sao_Paulo')::date
     = (e.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date;

-- A conclusão nunca fica antes do início do atendimento (regra TEC-07).
UPDATE execucao SET data_conclusao = inicio WHERE data_conclusao < inicio;

-- 2) Fluxo de aprovação retirado: as OS que aguardavam aprovação voltam para
--    Em Atendimento, com o registro no histórico (que só aceita inclusões).
INSERT INTO historico_status (ordem_servico_numero, funcionario_id, status_anterior, status_novo, motivo_ou_observacoes)
SELECT o.numero,
       COALESCE((SELECT id FROM funcionario WHERE perfil = 'ADMINISTRADOR' ORDER BY id LIMIT 1), a.tecnico_id),
       'AGUARDANDO_APROVACAO',
       'EM_ATENDIMENTO',
       'Fluxo de aprovação retirado do sistema; OS devolvida ao atendimento para conclusão direta.'
  FROM ordem_servico o
  JOIN agendamento a ON a.ordem_servico_numero = o.numero
 WHERE o.status = 'AGUARDANDO_APROVACAO';

UPDATE ordem_servico SET status = 'EM_ATENDIMENTO' WHERE status = 'AGUARDANDO_APROVACAO';

-- O valor continua no tipo status_os para o histórico antigo, mas nenhuma OS volta a usá-lo.
ALTER TABLE ordem_servico
  ADD CONSTRAINT ck_os_sem_aguardando_aprovacao CHECK (status <> 'AGUARDANDO_APROVACAO');
