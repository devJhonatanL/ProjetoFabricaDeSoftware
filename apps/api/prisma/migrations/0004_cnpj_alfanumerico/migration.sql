-- CNPJ alfanumérico (decisão do responsável, 28/11/2026; IN RFB 2.229/2024):
-- 12 posições com letras maiúsculas ou números + 2 dígitos verificadores
-- numéricos. CPF continua com 11 dígitos. Substitui a restrição da seção
-- 6.8.1, que aceitava só CNPJ numérico; os dados existentes continuam válidos.
ALTER TABLE cliente DROP CONSTRAINT ck_cliente_pf_pj;

ALTER TABLE cliente ADD CONSTRAINT ck_cliente_pf_pj CHECK (
  (tipo_pessoa = 'PF' AND cpf_ou_cnpj ~ '^[0-9]{11}$'
                      AND nascimento IS NOT NULL)
  OR
  (tipo_pessoa = 'PJ' AND cpf_ou_cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'
                      AND nascimento IS NULL));
