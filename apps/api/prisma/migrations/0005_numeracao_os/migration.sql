-- RN-03 / RN-09: número único da OS no formato OS-AAAA-NNNN, gerado no banco.
-- Um contador por ano (horário de Brasília), incrementado com UPSERT: a linha
-- do ano fica bloqueada até o fim da transação, então aberturas simultâneas
-- nunca recebem o mesmo número e não há buracos causados por count + 1.
-- A parte numérica tem no mínimo 4 dígitos e cresce além disso sem truncar
-- (OS-2026-10000 ainda cabe nos 15 caracteres da coluna).
CREATE TABLE contador_os (
  ano    INTEGER PRIMARY KEY,
  ultimo INTEGER NOT NULL CHECK (ultimo > 0)
);

CREATE FUNCTION fn_proximo_numero_os() RETURNS varchar AS $$
DECLARE
  v_ano    integer := extract(year FROM (now() AT TIME ZONE 'America/Sao_Paulo'))::integer;
  v_numero integer;
BEGIN
  INSERT INTO contador_os AS c (ano, ultimo) VALUES (v_ano, 1)
  ON CONFLICT (ano) DO UPDATE SET ultimo = c.ultimo + 1
  RETURNING c.ultimo INTO v_numero;

  RETURN 'OS-' || v_ano || '-' ||
         CASE WHEN v_numero < 10000 THEN lpad(v_numero::text, 4, '0') ELSE v_numero::text END;
END;
$$ LANGUAGE plpgsql;

-- Consultas de OS por cliente (UC-11) e histórico em ordem cronológica.
CREATE INDEX ix_os_cliente ON ordem_servico (cliente_id);
