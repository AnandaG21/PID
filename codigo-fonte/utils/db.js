const { Pool } = require('pg');
require('dotenv').config();

const poolConfig = process.env.DATABASE_URL 
  ? { 
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 5432,
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME || 'escolamusical',
    };

const pool = new Pool({
  ...poolConfig,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('Erro inesperado no pool de conexões PostgreSQL', err);
});

let schemaFinanceiroPromise = null;
let schemaAvaliacaoPromise = null;
let schemaAlunoFotoPromise = null;
let schemaSuperAdminIntegracoesPromise = null;

async function ensureSuperAdminEIntegracoesSchema() {
  if (!schemaSuperAdminIntegracoesPromise) {
    schemaSuperAdminIntegracoesPromise = (async () => {
      try {
        await pool.query(`
          DO $$
          DECLARE
            c RECORD;
          BEGIN
            FOR c IN
              SELECT conname
              FROM pg_constraint
              WHERE conrelid = 'usuarios'::regclass
                AND contype = 'c'
                AND pg_get_constraintdef(oid) ILIKE '%perfil%'
                AND pg_get_constraintdef(oid) NOT ILIKE '%super_admin%'
            LOOP
              EXECUTE format('ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS %I', c.conname);
            END LOOP;

            IF NOT EXISTS (
              SELECT 1
              FROM pg_constraint
              WHERE conrelid = 'usuarios'::regclass
                AND contype = 'c'
                AND pg_get_constraintdef(oid) ILIKE '%super_admin%'
            ) THEN
              ALTER TABLE usuarios
                ADD CONSTRAINT usuarios_perfil_check
                CHECK (perfil IN ('super_admin', 'admin', 'professor', 'aluno', 'responsavel'));
            END IF;
          END $$;

          CREATE TABLE IF NOT EXISTS sistema_integracoes (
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
        `);
      } catch (colErr) {
        schemaSuperAdminIntegracoesPromise = null;
        console.warn('⚠️ Aviso ao garantir schema super_admin/integrações:', colErr.message);
      }
    })();
  }
  return schemaSuperAdminIntegracoesPromise;
}

async function ensureAlunoFotoSchema() {
  if (!schemaAlunoFotoPromise) {
    schemaAlunoFotoPromise = (async () => {
      try {
        await pool.query(`
          DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'alunos'
                AND column_name = 'foto_url'
                AND data_type <> 'text'
            ) THEN
              ALTER TABLE alunos ALTER COLUMN foto_url TYPE TEXT;
            END IF;
          END $$;
        `);
      } catch (colErr) {
        schemaAlunoFotoPromise = null;
        console.warn('⚠️ Aviso ao garantir coluna foto_url:', colErr.message);
      }
    })();
  }
  return schemaAlunoFotoPromise;
}

async function ensureAvaliacaoSchema() {
  if (!schemaAvaliacaoPromise) {
    schemaAvaliacaoPromise = (async () => {
      try {
        await pool.query(`
          DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'avaliacoes'
                AND column_name = 'conceito'
                AND character_maximum_length IS NOT NULL
                AND character_maximum_length < 30
            ) THEN
              ALTER TABLE avaliacoes ALTER COLUMN conceito TYPE VARCHAR(30);
            END IF;
          END $$;
        `);
      } catch (colErr) {
        schemaAvaliacaoPromise = null;
        console.warn('⚠️ Aviso ao garantir schema de avaliações:', colErr.message);
      }
    })();
  }
  return schemaAvaliacaoPromise;
}

async function ensureFinanceiroSchema() {
  if (!schemaFinanceiroPromise) {
    schemaFinanceiroPromise = (async () => {
      try {
        await pool.query(`
          ALTER TABLE mensalidades ADD COLUMN IF NOT EXISTS gateway_ref VARCHAR(255);
          ALTER TABLE mensalidades ADD COLUMN IF NOT EXISTS payment_url TEXT;
          ALTER TABLE mensalidades ADD COLUMN IF NOT EXISTS pix_copia_cola TEXT;
          ALTER TABLE mensalidades ADD COLUMN IF NOT EXISTS pix_qrcode_base64 TEXT;
          ALTER TABLE boletos ADD COLUMN IF NOT EXISTS pdf_url TEXT;
          ALTER TABLE boletos ADD COLUMN IF NOT EXISTS gateway_ref VARCHAR(255);
          ALTER TABLE boletos ADD COLUMN IF NOT EXISTS codigo_barras TEXT;
          CREATE TABLE IF NOT EXISTS pagamentos_mp (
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
          CREATE INDEX IF NOT EXISTS idx_pagamentos_mp_mensalidade ON pagamentos_mp(mensalidade_id);
        `);
      } catch (colErr) {
        schemaFinanceiroPromise = null;
        console.warn('⚠️ Aviso ao garantir schema financeiro:', colErr.message);
      }
    })();
  }
  return schemaFinanceiroPromise;
}

const db = {
  /**
   * Executa uma query SQL.
   * Retorna [rows, { rowCount }] para manter compatibilidade com o padrão do projeto.
   */
  query: async (sql, params = []) => {
    try {
      const result = await pool.query(sql, params);
      return [result.rows, { rowCount: result.rowCount }];
    } catch (error) {
      console.error('Erro na query SQL:', error.message);
      if (process.env.NODE_ENV !== 'production') {
        console.error('SQL:', sql);
      }
      throw error;
    }
  },

  pool,
  ensureFinanceiroSchema,
  ensureAvaliacaoSchema,
  ensureAlunoFotoSchema,
  ensureSuperAdminEIntegracoesSchema,

  // Testa a conexão com o banco e garante colunas necessárias
  testConnection: async () => {
    try {
      const [rows] = await db.query('SELECT NOW() as now');
      console.log('✅ Conexão com PostgreSQL estabelecida:', rows[0].now);

      // Garante colunas/tabelas de integração financeira (mensalidades, boletos e pagamentos_mp)
      await ensureFinanceiroSchema();

      // Garante tamanho suficiente em avaliacoes.conceito (ex: 'Em evolução', 'Insuficiente')
      await ensureAvaliacaoSchema();

      // Garante alunos.foto_url como TEXT para compatibilidade com Data URL em ambiente serverless
      await ensureAlunoFotoSchema();

      // Garante perfil super_admin e tabela sistema_integracoes
      await ensureSuperAdminEIntegracoesSchema();

      // Garante colunas de reset de senha na tabela usuarios
      try {
        await pool.query(`
          ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS reset_token VARCHAR(255);
          ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS reset_token_expira TIMESTAMPTZ;
        `);
      } catch (colErr) {
        // Silencioso se não tiver permissão de ALTER TABLE
      }

      return true;
    } catch (error) {
      console.error('❌ Falha ao conectar ao PostgreSQL:', error.message);
      return false;
    }
  }
};

module.exports = db;
