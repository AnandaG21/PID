-- ============================================================
-- SISTEMA ESCOLA MUSICAL (SEM)
-- Schema do Banco de Dados PostgreSQL
-- ============================================================

-- Limpa tabelas se existirem (ordem inversa de dependência)
DROP TABLE IF EXISTS user_sessions CASCADE;
DROP TABLE IF EXISTS sistema_integracoes CASCADE;
DROP TABLE IF EXISTS site_config CASCADE;
DROP TABLE IF EXISTS pagamentos_mp CASCADE;
DROP TABLE IF EXISTS boletos CASCADE;
DROP TABLE IF EXISTS mensalidades CASCADE;
DROP TABLE IF EXISTS avaliacoes CASCADE;
DROP TABLE IF EXISTS presencas CASCADE;
DROP TABLE IF EXISTS diario_classe CASCADE;
DROP TABLE IF EXISTS horarios CASCADE;
DROP TABLE IF EXISTS matriculas CASCADE;
DROP TABLE IF EXISTS professor_cursos CASCADE;
DROP TABLE IF EXISTS turmas CASCADE;
DROP TABLE IF EXISTS cursos CASCADE;
DROP TABLE IF EXISTS professores CASCADE;
DROP TABLE IF EXISTS responsavel_alunos CASCADE;
DROP TABLE IF EXISTS alunos CASCADE;
DROP TABLE IF EXISTS usuarios CASCADE;

-- ============================================================
-- USUÁRIOS (autenticação e perfis)
-- ============================================================
CREATE TABLE usuarios (
  id         SERIAL PRIMARY KEY,
  nome       VARCHAR(150) NOT NULL,
  email      VARCHAR(150) UNIQUE NOT NULL,
  senha      VARCHAR(255) NOT NULL,
  perfil     VARCHAR(20)  NOT NULL CHECK (perfil IN ('super_admin', 'admin', 'professor', 'aluno', 'responsavel')),
  ativo              BOOLEAN      DEFAULT TRUE,
  trocar_senha       BOOLEAN      NOT NULL DEFAULT FALSE,
  reset_token        VARCHAR(255),
  reset_token_expira TIMESTAMPTZ,
  created_at         TIMESTAMP    DEFAULT NOW(),
  updated_at         TIMESTAMP    DEFAULT NOW()
);

-- ============================================================
-- ALUNOS
-- ============================================================
CREATE TABLE alunos (
  id                   SERIAL PRIMARY KEY,
  ra                   VARCHAR(20)  UNIQUE NOT NULL,
  nome                 VARCHAR(150) NOT NULL,
  nome_social          VARCHAR(150),
  cpf                  VARCHAR(14)  UNIQUE,
  rg                   VARCHAR(20),
  data_nascimento      DATE,
  genero               VARCHAR(30),
  nacionalidade        VARCHAR(80),
  cidade_nascimento    VARCHAR(100),
  estado_nascimento    CHAR(2),
  email                VARCHAR(150),
  telefone             VARCHAR(20),
  endereco             VARCHAR(200),
  numero               VARCHAR(10),
  bairro               VARCHAR(100),
  cidade               VARCHAR(100),
  estado               CHAR(2),
  cep                  VARCHAR(9),
  ponto_referencia     VARCHAR(200),
  responsavel          VARCHAR(150),
  parentesco_responsavel VARCHAR(50),
  cpf_responsavel      VARCHAR(14),
  rg_responsavel       VARCHAR(20),
  telefone_responsavel VARCHAR(20),
  email_responsavel    VARCHAR(150),
  contato_recado_responsavel VARCHAR(150),
  responsavel_2        VARCHAR(150),
  parentesco_responsavel_2 VARCHAR(50),
  cpf_responsavel_2    VARCHAR(14),
  rg_responsavel_2     VARCHAR(20),
  telefone_responsavel_2 VARCHAR(20),
  email_responsavel_2  VARCHAR(150),
  contato_recado_responsavel_2 VARCHAR(150),
  escola_atual         VARCHAR(150),
  escolaridade         VARCHAR(80),
  serie_escolar        VARCHAR(80),
  turno_escolar        VARCHAR(20),
  situacao_escolar     VARCHAR(30),
  foto_url             TEXT,
  autoriza_acompanhamento_medico BOOLEAN NOT NULL DEFAULT FALSE,
  autoriza_saida_desacompanhada BOOLEAN NOT NULL DEFAULT FALSE,
  autoriza_uso_imagem_voz BOOLEAN NOT NULL DEFAULT FALSE,
  autoriza_whatsapp_email BOOLEAN NOT NULL DEFAULT FALSE,
  observacoes          TEXT,
  status               VARCHAR(10)  DEFAULT 'ativo' CHECK (status IN ('ativo', 'inativo')),
  usuario_id           INTEGER      REFERENCES usuarios(id) ON DELETE SET NULL,
  created_at           TIMESTAMP    DEFAULT NOW(),
  updated_at           TIMESTAMP    DEFAULT NOW()
);

-- Responsáveis podem acompanhar um ou mais alunos sem compartilhar senhas.
CREATE TABLE responsavel_alunos (
  responsavel_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  aluno_id       INTEGER NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  created_at     TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (responsavel_id, aluno_id)
);

-- ============================================================
-- PROFESSORES
-- ============================================================
CREATE TABLE professores (
  id              SERIAL PRIMARY KEY,
  codigo          VARCHAR(20)  UNIQUE NOT NULL,
  nome            VARCHAR(150) NOT NULL,
  cpf             VARCHAR(14)  UNIQUE,
  rg              VARCHAR(20),
  data_nascimento DATE,
  email           VARCHAR(150),
  telefone        VARCHAR(20),
  endereco        VARCHAR(200),
  numero          VARCHAR(10),
  bairro          VARCHAR(100),
  cidade          VARCHAR(100),
  estado          CHAR(2),
  cep             VARCHAR(9),
  especialidades  TEXT,
  observacoes     TEXT,
  status          VARCHAR(10)  DEFAULT 'ativo' CHECK (status IN ('ativo', 'inativo')),
  usuario_id      INTEGER      REFERENCES usuarios(id) ON DELETE SET NULL,
  created_at      TIMESTAMP    DEFAULT NOW(),
  updated_at      TIMESTAMP    DEFAULT NOW()
);

-- ============================================================
-- CURSOS / MODALIDADES MUSICAIS
-- ============================================================
CREATE TABLE cursos (
  id           SERIAL PRIMARY KEY,
  nome         VARCHAR(100) NOT NULL,
  descricao    TEXT,
  nivel        VARCHAR(50),
  duracao      VARCHAR(50),
  carga_horaria INTEGER,
  valor        NUMERIC(10,2),
  faixa_etaria VARCHAR(50),
  status       VARCHAR(10)  DEFAULT 'ativo' CHECK (status IN ('ativo', 'inativo')),
  created_at   TIMESTAMP    DEFAULT NOW()
);

-- ============================================================
-- TURMAS
-- ============================================================
CREATE TABLE turmas (
  id               SERIAL PRIMARY KEY,
  nome             VARCHAR(100) NOT NULL,
  curso_id         INTEGER      NOT NULL REFERENCES cursos(id) ON DELETE RESTRICT,
  professor_id     INTEGER      NOT NULL REFERENCES professores(id) ON DELETE RESTRICT,
  capacidade_maxima INTEGER     DEFAULT 10,
  periodo          VARCHAR(10)  NOT NULL DEFAULT 'manha' CHECK (periodo IN ('manha', 'tarde', 'noite')),
  nivel            VARCHAR(50),
  faixa_etaria     VARCHAR(50),
  dia_semana       VARCHAR(20),
  horario_inicio   TIME,
  horario_fim      TIME,
  status           VARCHAR(10)  DEFAULT 'ativa' CHECK (status IN ('ativa', 'inativa', 'concluida')),
  created_at       TIMESTAMP    DEFAULT NOW(),
  updated_at       TIMESTAMP    DEFAULT NOW()
);

-- ============================================================
-- PROFESSOR_CURSOS (N:N)
-- ============================================================
CREATE TABLE professor_cursos (
  professor_id INTEGER REFERENCES professores(id) ON DELETE CASCADE,
  curso_id     INTEGER REFERENCES cursos(id) ON DELETE CASCADE,
  PRIMARY KEY (professor_id, curso_id)
);

-- ============================================================
-- MATRÍCULAS
-- ============================================================
CREATE TABLE matriculas (
  id                SERIAL PRIMARY KEY,
  numero            VARCHAR(20)  UNIQUE NOT NULL,
  aluno_id          INTEGER      NOT NULL REFERENCES alunos(id) ON DELETE RESTRICT,
  turma_id          INTEGER      NOT NULL REFERENCES turmas(id) ON DELETE RESTRICT,
  data_matricula    DATE         DEFAULT CURRENT_DATE,
  valor_mensalidade NUMERIC(10,2),
  dia_vencimento    INTEGER      DEFAULT 10 CHECK (dia_vencimento BETWEEN 1 AND 28),
  status            VARCHAR(20)  DEFAULT 'ativa' CHECK (status IN ('ativa', 'cancelada', 'concluida', 'trancada')),
  observacoes       TEXT,
  created_at        TIMESTAMP    DEFAULT NOW(),
  updated_at        TIMESTAMP    DEFAULT NOW()
);

-- ============================================================
-- HORÁRIOS
-- ============================================================
CREATE TABLE horarios (
  id             SERIAL PRIMARY KEY,
  turma_id       INTEGER NOT NULL REFERENCES turmas(id) ON DELETE CASCADE,
  professor_id   INTEGER NOT NULL REFERENCES professores(id) ON DELETE RESTRICT,
  dia_semana     VARCHAR(20) NOT NULL,
  horario_inicio TIME NOT NULL,
  horario_fim    TIME NOT NULL,
  created_at     TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- DIÁRIO DE CLASSE
-- ============================================================
CREATE TABLE diario_classe (
  id             SERIAL PRIMARY KEY,
  turma_id       INTEGER NOT NULL REFERENCES turmas(id) ON DELETE RESTRICT,
  professor_id   INTEGER NOT NULL REFERENCES professores(id) ON DELETE RESTRICT,
  data_aula      DATE NOT NULL,
  horario_inicio TIME,
  horario_fim    TIME,
  conteudo       TEXT NOT NULL,
  atividades     TEXT,
  observacoes    TEXT,
  created_at     TIMESTAMP DEFAULT NOW(),
  updated_at     TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- PRESENÇAS
-- ============================================================
CREATE TABLE presencas (
  id           SERIAL PRIMARY KEY,
  diario_id    INTEGER NOT NULL REFERENCES diario_classe(id) ON DELETE CASCADE,
  aluno_id     INTEGER NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  turma_id     INTEGER NOT NULL REFERENCES turmas(id) ON DELETE CASCADE,
  data_aula    DATE NOT NULL,
  situacao     VARCHAR(20) DEFAULT 'presente' CHECK (situacao IN ('presente', 'ausente', 'justificado')),
  justificativa TEXT,
  created_at   TIMESTAMP DEFAULT NOW(),
  UNIQUE (diario_id, aluno_id)
);

-- ============================================================
-- AVALIAÇÕES / DESEMPENHO
-- ============================================================
CREATE TABLE avaliacoes (
  id               SERIAL PRIMARY KEY,
  aluno_id         INTEGER NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  turma_id         INTEGER NOT NULL REFERENCES turmas(id) ON DELETE CASCADE,
  professor_id     INTEGER NOT NULL REFERENCES professores(id) ON DELETE RESTRICT,
  data_avaliacao   DATE    DEFAULT CURRENT_DATE,
  conceito         VARCHAR(30),
  nota             NUMERIC(4,2),
  evolucao_tecnica TEXT,
  evolucao_musical TEXT,
  dificuldades     TEXT,
  pontos_positivos TEXT,
  recomendacao     TEXT,
  observacoes      TEXT,
  created_at       TIMESTAMP DEFAULT NOW(),
  updated_at       TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- MENSALIDADES
-- ============================================================
CREATE TABLE mensalidades (
  id               SERIAL PRIMARY KEY,
  matricula_id     INTEGER NOT NULL REFERENCES matriculas(id) ON DELETE RESTRICT,
  aluno_id         INTEGER NOT NULL REFERENCES alunos(id) ON DELETE RESTRICT,
  mes_referencia   INTEGER NOT NULL CHECK (mes_referencia BETWEEN 1 AND 12),
  ano_referencia   INTEGER NOT NULL,
  valor            NUMERIC(10,2) NOT NULL,
  vencimento       DATE NOT NULL,
  data_pagamento   DATE,
  valor_pago       NUMERIC(10,2),
  metodo_pagamento VARCHAR(30),
  status           VARCHAR(20) DEFAULT 'pendente' CHECK (status IN ('pendente', 'pago', 'vencido', 'cancelado')),
  observacoes      TEXT,
  gateway_ref      VARCHAR(255),
  pix_copia_cola   TEXT,
  pix_qrcode_base64 TEXT,
  payment_url      TEXT,
  created_at       TIMESTAMP DEFAULT NOW(),
  updated_at       TIMESTAMP DEFAULT NOW(),
  UNIQUE (matricula_id, mes_referencia, ano_referencia)
);

-- ============================================================
-- BOLETOS
-- ============================================================
CREATE TABLE boletos (
  id             SERIAL PRIMARY KEY,
  mensalidade_id INTEGER NOT NULL REFERENCES mensalidades(id) ON DELETE CASCADE,
  aluno_id       INTEGER NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  codigo         VARCHAR(60) UNIQUE NOT NULL,
  valor          NUMERIC(10,2) NOT NULL,
  vencimento     DATE NOT NULL,
  descricao      TEXT,
  pdf_url        TEXT,
  gateway_ref    VARCHAR(255),
  codigo_barras  TEXT,
  status         VARCHAR(20) DEFAULT 'aberto' CHECK (status IN ('aberto', 'pago', 'vencido', 'cancelado')),
  created_at     TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- HISTÓRICO DE COBRANÇAS MERCADO PAGO (Orders / Payments)
-- ============================================================
CREATE TABLE pagamentos_mp (
  id             SERIAL PRIMARY KEY,
  mensalidade_id INTEGER NOT NULL REFERENCES mensalidades(id) ON DELETE CASCADE,
  gateway_id     VARCHAR(255) UNIQUE NOT NULL,
  tipo_api       VARCHAR(20) NOT NULL DEFAULT 'order',
  metodo         VARCHAR(30) NOT NULL,
  valor          NUMERIC(10,2) NOT NULL,
  status         VARCHAR(30) NOT NULL DEFAULT 'pending',
  ticket_url     TEXT,
  copia_cola     TEXT,
  qrcode_base64  TEXT,
  codigo_barras  TEXT,
  expira_em      TIMESTAMPTZ,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- CONFIGURAÇÕES DO SITE INSTITUCIONAL (CMS)
-- ============================================================
CREATE TABLE site_config (
  chave      VARCHAR(100) PRIMARY KEY,
  valor      TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- INTEGRAÇÕES DO SISTEMA (E-mail e Mercado Pago - credenciais criptografadas)
-- ============================================================
CREATE TABLE sistema_integracoes (
  id                          INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  permitir_admin_integracoes  BOOLEAN NOT NULL DEFAULT FALSE,
  email_provider              VARCHAR(20) NOT NULL DEFAULT 'env',
  email_host                  VARCHAR(255),
  email_port                  INTEGER DEFAULT 465,
  email_secure                BOOLEAN NOT NULL DEFAULT TRUE,
  email_user                  VARCHAR(255),
  email_pass_enc              TEXT,
  email_from                  VARCHAR(255),
  email_from_name             VARCHAR(150),
  resend_api_key_enc          TEXT,
  resend_from                 VARCHAR(255),
  sendgrid_api_key_enc        TEXT,
  mp_ativo_custom             BOOLEAN NOT NULL DEFAULT FALSE,
  mp_public_key               VARCHAR(255),
  mp_access_token_enc         TEXT,
  mp_webhook_secret_enc       TEXT,
  mp_sandbox                  BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by                  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  updated_at                  TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO sistema_integracoes (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- SESSÕES PERSISTENTES (connect-pg-simple)
-- ============================================================
CREATE TABLE user_sessions (
  sid    VARCHAR NOT NULL COLLATE "default" PRIMARY KEY,
  sess   JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);

-- ============================================================
-- ÍNDICES para performance
-- ============================================================
CREATE INDEX idx_user_sessions_expire ON user_sessions(expire);
CREATE INDEX idx_alunos_nome ON alunos(nome);
CREATE INDEX idx_alunos_status ON alunos(status);
CREATE INDEX idx_alunos_usuario ON alunos(usuario_id);
CREATE INDEX idx_responsavel_alunos_aluno ON responsavel_alunos(aluno_id);
CREATE INDEX idx_professores_nome ON professores(nome);
CREATE INDEX idx_professores_usuario ON professores(usuario_id);
CREATE INDEX idx_turmas_curso ON turmas(curso_id);
CREATE INDEX idx_turmas_professor ON turmas(professor_id);
CREATE INDEX idx_matriculas_aluno ON matriculas(aluno_id);
CREATE INDEX idx_matriculas_turma ON matriculas(turma_id);
CREATE INDEX idx_mensalidades_aluno ON mensalidades(aluno_id);
CREATE INDEX idx_mensalidades_status ON mensalidades(status);
CREATE INDEX idx_mensalidades_vencimento ON mensalidades(vencimento);
CREATE INDEX idx_boletos_mensalidade ON boletos(mensalidade_id);
CREATE INDEX idx_boletos_aluno ON boletos(aluno_id);
CREATE INDEX idx_pagamentos_mp_mensalidade ON pagamentos_mp(mensalidade_id);
CREATE INDEX idx_presencas_aluno ON presencas(aluno_id);
CREATE INDEX idx_presencas_diario ON presencas(diario_id);
CREATE INDEX idx_diario_turma ON diario_classe(turma_id);
CREATE INDEX idx_avaliacoes_aluno ON avaliacoes(aluno_id);
