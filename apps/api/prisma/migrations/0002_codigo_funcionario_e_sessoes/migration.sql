-- RN-03: código interno único gerado pelo banco (FUN-0001, FUN-0002, ...),
-- seguro sob concorrência, sem depender de count + 1.
CREATE SEQUENCE seq_funcionario_codigo_interno;

ALTER TABLE funcionario
  ALTER COLUMN codigo_interno
  SET DEFAULT 'FUN-' || lpad(nextval('seq_funcionario_codigo_interno')::text, 4, '0');

ALTER SEQUENCE seq_funcionario_codigo_interno OWNED BY funcionario.codigo_interno;

-- Revogação de sessões por funcionário (inativação, mudança para Outros, nova senha).
CREATE INDEX ix_sessao_credencial ON sessao (credencial_id);
