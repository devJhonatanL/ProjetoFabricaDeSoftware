-- Complemento da 0007: nas OS concluídas pelo antigo fluxo de aprovação, o técnico
-- registrou resultado e data ao solicitar a aprovação, em dia anterior à aprovação.
-- Essas conclusões ficaram às 00:00; recebem o horário da última solicitação de
-- aprovação feita no mesmo dia da data de conclusão.
UPDATE execucao e
   SET data_conclusao = s.data_hora
  FROM (SELECT DISTINCT ON (ordem_servico_numero, (data_hora AT TIME ZONE 'America/Sao_Paulo')::date)
               ordem_servico_numero, data_hora
          FROM historico_status
         WHERE status_novo = 'AGUARDANDO_APROVACAO'
         ORDER BY ordem_servico_numero, (data_hora AT TIME ZONE 'America/Sao_Paulo')::date, id DESC) s
 WHERE s.ordem_servico_numero = e.ordem_servico_numero
   AND (e.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::time = '00:00'
   AND (s.data_hora AT TIME ZONE 'America/Sao_Paulo')::date = (e.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date;
