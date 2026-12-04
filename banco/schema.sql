-- Sistema de Agendamento de Ordem de Servico
-- Criacao fisica do modelo de dados - PostgreSQL
-- Fonte: modelo logico (Cap. 6) e Atas 13, 14 e 15.
-- Regras dependentes de tempo, sessao ou perfil ficam na aplicacao.

CREATE TYPE perfil_acesso AS ENUM (
  'ADMINISTRADOR', 'ATENDENTE', 'SUPERVISOR_TECNICO',
  'TECNICO', 'GESTOR', 'OUTROS');
CREATE TYPE status_cadastro AS ENUM ('ATIVO', 'INATIVO');
CREATE TYPE tipo_pessoa AS ENUM ('PF', 'PJ');
CREATE TYPE status_os AS ENUM (
  'ABERTA', 'AGENDADA', 'EM_ATENDIMENTO',
  'AGUARDANDO_APROVACAO', 'CONCLUIDA', 'CANCELADA');
CREATE TYPE prioridade_os AS ENUM ('BAIXA', 'MEDIA', 'ALTA');

-- RF-01: funcionarios (e-mail obrigatorio e unico para todos)
CREATE TABLE funcionario (
   id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   codigo_interno VARCHAR(10) NOT NULL UNIQUE,      -- ex.: FUN-0001
   nome           VARCHAR(120) NOT NULL CHECK (btrim(nome) <> ''),
   cargo          VARCHAR(80) NOT NULL CHECK (btrim(cargo) <> ''),
   telefone       VARCHAR(11) NOT NULL CHECK (telefone ~ '^[0-9]{10,11}$'),
   email          VARCHAR(254) NOT NULL,
   perfil         perfil_acesso   NOT NULL,
   status         status_cadastro NOT NULL DEFAULT 'ATIVO'
);
CREATE UNIQUE INDEX uq_funcionario_email ON funcionario (lower(email));

-- RF-09 / RNF-02: login pelo e-mail do funcionario; OUTROS sem credencial.
-- A senha definida pelo administrador e temporaria (troca no 1o acesso).
CREATE TABLE credencial_acesso (
   id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   funcionario_id   BIGINT NOT NULL UNIQUE REFERENCES funcionario (id),
   senha_hash       CHAR(60) NOT NULL,              -- hash bcrypt
   senha_temporaria BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE sessao (
   id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
   credencial_id    BIGINT NOT NULL REFERENCES credencial_acesso (id),
   ultima_atividade TIMESTAMPTZ NOT NULL DEFAULT now(),
   revogada         BOOLEAN NOT NULL DEFAULT false
);

-- RF-02: clientes PF e PJ (documento so com digitos)
CREATE TABLE cliente (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  tipo_pessoa          tipo_pessoa NOT NULL,
  nome_ou_razao_social VARCHAR(150) NOT NULL
                         CHECK (btrim(nome_ou_razao_social) <> ''),
  cpf_ou_cnpj          VARCHAR(14) NOT NULL UNIQUE,
  nascimento           DATE,
  telefone             VARCHAR(11) NOT NULL
                         CHECK (telefone ~ '^[0-9]{10,11}$'),
  email                VARCHAR(254) NOT NULL,
  endereco             VARCHAR(200) NOT NULL,
  cidade               VARCHAR(80) NOT NULL,
  uf                   CHAR(2)      NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
  status               status_cadastro NOT NULL DEFAULT 'ATIVO',
  CONSTRAINT ck_cliente_pf_pj CHECK (
    (tipo_pessoa = 'PF' AND cpf_ou_cnpj ~ '^[0-9]{11}$'
                        AND nascimento IS NOT NULL)
    OR
    (tipo_pessoa = 'PJ' AND cpf_ou_cnpj ~ '^[0-9]{14}$'
                        AND nascimento IS NULL))
);
CREATE UNIQUE INDEX uq_cliente_email ON cliente (lower(email));

-- RF-08: tipos de servico (comparacao sem acentos feita na aplicacao)
CREATE TABLE tipo_servico (
   id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   nome      VARCHAR(80) NOT NULL CHECK (btrim(nome) <> ''),
   descricao VARCHAR(500)
);
CREATE UNIQUE INDEX uq_tipo_servico_nome ON tipo_servico (lower(nome));

-- RF-03: planos
CREATE TABLE plano (
   id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   nome            VARCHAR(80) NOT NULL CHECK (btrim(nome) <> ''),
   descricao       VARCHAR(500) NOT NULL CHECK (btrim(descricao) <> ''),
   tipo_servico_id BIGINT NOT NULL REFERENCES tipo_servico (id)
);
CREATE UNIQUE INDEX uq_plano_nome ON plano (lower(nome));

-- RF-07: servicos contratados (status Ativo/Inativo - Ata 15)
CREATE TABLE servico_contratado (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id          BIGINT NOT NULL REFERENCES cliente (id),
  plano_id            BIGINT NOT NULL REFERENCES plano (id),
  endereco_instalacao VARCHAR(250) NOT NULL
                        CHECK (btrim(endereco_instalacao) <> ''),
  status              status_cadastro NOT NULL DEFAULT 'ATIVO',
  CONSTRAINT uq_contratacao_cliente UNIQUE (id, cliente_id)

);

-- RF-04: ordens de servico (contratacao do mesmo cliente - Ata 13)
CREATE TABLE ordem_servico (
   numero                     VARCHAR(15) PRIMARY KEY, -- OS-AAAA-NNNN
   cliente_id                 BIGINT NOT NULL REFERENCES cliente (id),
   servico_contratado_id      BIGINT NOT NULL,
   servico_solicitado         VARCHAR(60)    NOT NULL,
   descricao                  VARCHAR(1000) NOT NULL
                                CHECK (btrim(descricao) <> ''),
   prioridade                 prioridade_os,           -- no agendamento
   status                     status_os NOT NULL DEFAULT 'ABERTA',
   data_abertura              TIMESTAMPTZ NOT NULL DEFAULT now(),
   endereco_atendimento       VARCHAR(250) NOT NULL, -- copia na abertura
   justificativa_cancelamento VARCHAR(500),
   CONSTRAINT fk_os_contratacao_do_cliente
     FOREIGN KEY (servico_contratado_id, cliente_id)
     REFERENCES servico_contratado (id, cliente_id),
   CONSTRAINT ck_os_cancelamento CHECK (
     status <> 'CANCELADA' OR justificativa_cancelamento IS NOT NULL)
);
CREATE INDEX ix_os_data_abertura ON ordem_servico (data_abertura);
CREATE INDEX ix_os_status ON ordem_servico (status);

-- RF-05: uma visita por OS (Ata 13)
CREATE TABLE agendamento (
   id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   ordem_servico_numero VARCHAR(15) NOT NULL UNIQUE
                          REFERENCES ordem_servico (numero),
   tecnico_id           BIGINT NOT NULL REFERENCES funcionario (id),
   data_visita          DATE NOT NULL,
   horario_visita       TIME NOT NULL,
   observacoes          VARCHAR(500)
);
CREATE INDEX ix_agendamento_tecnico ON agendamento (tecnico_id);

CREATE TABLE execucao (
   id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   ordem_servico_numero VARCHAR(15) NOT NULL UNIQUE
                          REFERENCES ordem_servico (numero),
   inicio               TIMESTAMPTZ NOT NULL DEFAULT now(),
   atividades           VARCHAR(2000),
   observacoes          VARCHAR(500),
   resultado            VARCHAR(1000),
   data_conclusao       DATE
);

-- Materiais: registro da execucao, sem controle de estoque
CREATE TABLE material_utilizado (
   id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   execucao_id BIGINT NOT NULL REFERENCES execucao (id),
   descricao   VARCHAR(120) NOT NULL CHECK (btrim(descricao) <> ''),
   quantidade NUMERIC(10,2) NOT NULL CHECK (quantidade > 0),
   unidade     VARCHAR(20)
);

-- RNF-07: historico somente de inclusao
CREATE TABLE historico_status (
   id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   ordem_servico_numero VARCHAR(15) NOT NULL
                           REFERENCES ordem_servico (numero),
   funcionario_id        BIGINT NOT NULL REFERENCES funcionario (id),
   status_anterior       status_os,
   status_novo           status_os NOT NULL,
   data_hora             TIMESTAMPTZ NOT NULL DEFAULT now(),
   motivo_ou_observacoes VARCHAR(500)
);
CREATE INDEX ix_historico_os ON historico_status (ordem_servico_numero);

-- RN-08: contratacao usada por OS nao troca cliente nem plano (MSGE-18)
CREATE FUNCTION fn_bloquear_troca_contratacao() RETURNS trigger AS $$
BEGIN
  IF (NEW.cliente_id <> OLD.cliente_id OR NEW.plano_id <> OLD.plano_id)
     AND EXISTS (SELECT 1 FROM ordem_servico
                 WHERE servico_contratado_id = OLD.id) THEN
    RAISE EXCEPTION 'MSGE-18';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tg_bloquear_troca_contratacao
  BEFORE UPDATE ON servico_contratado
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_troca_contratacao();

-- RN-09: nova OS somente com contratacao ativa (MSGE-19)
CREATE FUNCTION fn_os_contratacao_ativa() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM servico_contratado
                 WHERE id = NEW.servico_contratado_id
                   AND status = 'ATIVO') THEN
    RAISE EXCEPTION 'MSGE-19';
  END IF;
  RETURN NEW;

END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tg_os_contratacao_ativa
  BEFORE INSERT ON ordem_servico
  FOR EACH ROW EXECUTE FUNCTION fn_os_contratacao_ativa();

-- RN-10: historico nao pode ser alterado nem excluido
CREATE FUNCTION fn_historico_somente_inclusao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'historico_status aceita somente inclusao';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tg_historico_somente_inclusao
  BEFORE UPDATE OR DELETE ON historico_status
  FOR EACH ROW EXECUTE FUNCTION fn_historico_somente_inclusao();
