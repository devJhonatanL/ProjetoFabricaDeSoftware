-- RN-07: nome do tipo de serviço único sem diferenciar maiúsculas NEM acentos.
-- O índice da monografia (uq_tipo_servico_nome, com lower) só cobre
-- maiúsculas; este índice complementa a regra e também protege cadastros
-- simultâneos (guia, Partes 7.4 e 13).
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() não é IMMUTABLE e por isso não pode ir direto num índice.
-- O wrapper fixa o dicionário, o que o torna seguro para indexação.
CREATE FUNCTION f_sem_acento(texto text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, texto) $$;

CREATE UNIQUE INDEX uq_tipo_servico_nome_sem_acento
  ON tipo_servico (f_sem_acento(lower(nome)));
