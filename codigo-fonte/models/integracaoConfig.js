const crypto = require('crypto');
const db = require('../utils/db');

const CACHE_TTL_MS = 15 * 1000;
const PROVEDORES_EMAIL = new Set(['env', 'smtp', 'resend', 'sendgrid']);

let cacheDecrypted = null;
let cacheExpiraEm = 0;

function obterChaveCriptografia() {
  const segredo = process.env.SESSION_SECRET || process.env.DATABASE_URL || 'sem-integracoes-dev-key';
  return crypto.createHash('sha256').update(`sem-integracoes:${segredo}`).digest();
}

function criptografar(texto) {
  const limpo = String(texto || '').trim();
  if (!limpo) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', obterChaveCriptografia(), iv);
  const enc = Buffer.concat([cipher.update(limpo, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function descriptografar(valor) {
  if (!valor || typeof valor !== 'string') return '';
  if (!valor.startsWith('v1:')) return valor;
  try {
    const [, ivB64, tagB64, encB64] = valor.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      obterChaveCriptografia(),
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(encB64, 'base64')),
      decipher.final()
    ]);
    return dec.toString('utf8');
  } catch (err) {
    console.warn('⚠️ Não foi possível descriptografar credencial salva:', err.message);
    return '';
  }
}

function mascararSegredo(valor) {
  const s = String(valor || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

function defaultConfig() {
  return {
    permitir_admin_integracoes: false,
    email_provider: 'env',
    email_host: '',
    email_port: 465,
    email_secure: true,
    email_user: '',
    email_pass: '',
    email_from: '',
    email_from_name: '',
    resend_api_key: '',
    resend_from: '',
    sendgrid_api_key: '',
    mp_ativo_custom: false,
    mp_public_key: '',
    mp_access_token: '',
    mp_webhook_secret: '',
    mp_sandbox: false,
    updated_at: null,
    updated_by: null
  };
}

function rowParaConfig(row) {
  if (!row) return defaultConfig();
  return {
    permitir_admin_integracoes: Boolean(row.permitir_admin_integracoes),
    email_provider: PROVEDORES_EMAIL.has(row.email_provider) ? row.email_provider : 'env',
    email_host: row.email_host || '',
    email_port: Number.isInteger(row.email_port) ? row.email_port : (parseInt(row.email_port, 10) || 465),
    email_secure: row.email_secure !== false,
    email_user: row.email_user || '',
    email_pass: descriptografar(row.email_pass_enc),
    email_from: row.email_from || '',
    email_from_name: row.email_from_name || '',
    resend_api_key: descriptografar(row.resend_api_key_enc),
    resend_from: row.resend_from || '',
    sendgrid_api_key: descriptografar(row.sendgrid_api_key_enc),
    mp_ativo_custom: Boolean(row.mp_ativo_custom),
    mp_public_key: row.mp_public_key || '',
    mp_access_token: descriptografar(row.mp_access_token_enc),
    mp_webhook_secret: descriptografar(row.mp_webhook_secret_enc),
    mp_sandbox: Boolean(row.mp_sandbox),
    updated_at: row.updated_at || null,
    updated_by: row.updated_by || null
  };
}

const IntegracaoConfig = {
  invalidarCache() {
    cacheDecrypted = null;
    cacheExpiraEm = 0;
  },

  getSnapshotSync() {
    return cacheDecrypted || defaultConfig();
  },

  async carregar(force = false) {
    if (!force && cacheDecrypted && Date.now() < cacheExpiraEm) {
      return cacheDecrypted;
    }
    try {
      await db.ensureSuperAdminEIntegracoesSchema();
      const [rows] = await db.query('SELECT * FROM sistema_integracoes WHERE id = 1 LIMIT 1');
      const cfg = rowParaConfig(rows[0]);
      cacheDecrypted = cfg;
      cacheExpiraEm = Date.now() + CACHE_TTL_MS;
      return cfg;
    } catch (err) {
      console.warn('⚠️ Falha ao carregar sistema_integracoes (usando .env):', err.message);
      return cacheDecrypted || defaultConfig();
    }
  },

  async isAdminPermitido() {
    const cfg = await this.carregar();
    return Boolean(cfg.permitir_admin_integracoes);
  },

  async getMascarada() {
    const cfg = await this.carregar(true);
    const envEmailAtivo = Boolean(
      process.env.RESEND_API_KEY ||
      process.env.SENDGRID_API_KEY ||
      process.env.EMAIL_USER
    );
    const envEmailProvedor = process.env.RESEND_API_KEY
      ? 'Resend (.env)'
      : (process.env.SENDGRID_API_KEY
        ? 'SendGrid (.env)'
        : (process.env.EMAIL_USER ? `SMTP (${process.env.EMAIL_HOST || 'outlook'} — .env)` : 'Não configurado no .env'));
    const envMpAtivo = Boolean((process.env.MP_ACCESS_TOKEN || process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim());

    return {
      permitir_admin_integracoes: cfg.permitir_admin_integracoes,
      email_provider: cfg.email_provider,
      email_host: cfg.email_host,
      email_port: cfg.email_port,
      email_secure: cfg.email_secure,
      email_user: cfg.email_user,
      email_from: cfg.email_from,
      email_from_name: cfg.email_from_name,
      resend_from: cfg.resend_from,
      tem_email_pass: Boolean(cfg.email_pass),
      tem_resend_key: Boolean(cfg.resend_api_key),
      resend_key_mask: mascararSegredo(cfg.resend_api_key),
      tem_sendgrid_key: Boolean(cfg.sendgrid_api_key),
      sendgrid_key_mask: mascararSegredo(cfg.sendgrid_api_key),
      env_email_ativo: envEmailAtivo,
      env_email_provedor: envEmailProvedor,

      mp_ativo_custom: cfg.mp_ativo_custom,
      mp_public_key: cfg.mp_public_key,
      tem_mp_access_token: Boolean(cfg.mp_access_token),
      mp_access_token_mask: mascararSegredo(cfg.mp_access_token),
      tem_mp_webhook_secret: Boolean(cfg.mp_webhook_secret),
      mp_webhook_secret_mask: mascararSegredo(cfg.mp_webhook_secret),
      mp_sandbox: cfg.mp_sandbox,
      env_mp_ativo: envMpAtivo,
      updated_at: cfg.updated_at
    };
  },

  async salvarPermissaoAdmin(permitir, usuarioId) {
    await db.ensureSuperAdminEIntegracoesSchema();
    await db.query(
      `UPDATE sistema_integracoes
       SET permitir_admin_integracoes = $1, updated_by = $2, updated_at = NOW()
       WHERE id = 1`,
      [Boolean(permitir), usuarioId || null]
    );
    this.invalidarCache();
    return this.carregar(true);
  },

  async salvarEmail(dados, usuarioId) {
    await db.ensureSuperAdminEIntegracoesSchema();
    const atual = await this.carregar(true);
    const provider = PROVEDORES_EMAIL.has(dados.email_provider) ? dados.email_provider : 'env';

    const emailHost = String(dados.email_host || '').trim();
    const emailPort = Math.min(65535, Math.max(1, parseInt(dados.email_port, 10) || 465));
    const emailSecure = dados.email_secure === true || dados.email_secure === 'true' || dados.email_secure === '1' || dados.email_secure === 'on';
    const emailUser = String(dados.email_user || '').trim();
    const emailFrom = String(dados.email_from || '').trim();
    const emailFromName = String(dados.email_from_name || '').trim();
    const resendFrom = String(dados.resend_from || '').trim();

    const novaEmailPass = String(dados.email_pass || '').trim();
    const novaResendKey = String(dados.resend_api_key || '').trim();
    const novaSendgridKey = String(dados.sendgrid_api_key || '').trim();

    const emailPassEnc = novaEmailPass ? criptografar(novaEmailPass) : criptografar(atual.email_pass);
    const resendKeyEnc = novaResendKey ? criptografar(novaResendKey) : criptografar(atual.resend_api_key);
    const sendgridKeyEnc = novaSendgridKey ? criptografar(novaSendgridKey) : criptografar(atual.sendgrid_api_key);

    await db.query(
      `UPDATE sistema_integracoes
       SET email_provider = $1,
           email_host = $2,
           email_port = $3,
           email_secure = $4,
           email_user = $5,
           email_pass_enc = $6,
           email_from = $7,
           email_from_name = $8,
           resend_api_key_enc = $9,
           resend_from = $10,
           sendgrid_api_key_enc = $11,
           updated_by = $12,
           updated_at = NOW()
       WHERE id = 1`,
      [
        provider,
        emailHost || null,
        emailPort,
        emailSecure,
        emailUser || null,
        emailPassEnc,
        emailFrom || null,
        emailFromName || null,
        resendKeyEnc,
        resendFrom || null,
        sendgridKeyEnc,
        usuarioId || null
      ]
    );
    this.invalidarCache();
    return this.carregar(true);
  },

  async restaurarEmailPadrao(usuarioId) {
    await db.ensureSuperAdminEIntegracoesSchema();
    await db.query(
      `UPDATE sistema_integracoes
       SET email_provider = 'env',
           email_host = NULL,
           email_port = 465,
           email_secure = TRUE,
           email_user = NULL,
           email_pass_enc = NULL,
           email_from = NULL,
           email_from_name = NULL,
           resend_api_key_enc = NULL,
           resend_from = NULL,
           sendgrid_api_key_enc = NULL,
           updated_by = $1,
           updated_at = NOW()
       WHERE id = 1`,
      [usuarioId || null]
    );
    this.invalidarCache();
    return this.carregar(true);
  },

  async salvarMercadoPago(dados, usuarioId) {
    await db.ensureSuperAdminEIntegracoesSchema();
    const atual = await this.carregar(true);
    const mpAtivoCustom = dados.mp_ativo_custom === true || dados.mp_ativo_custom === 'true' || dados.mp_ativo_custom === '1' || dados.mp_ativo_custom === 'on';
    const mpPublicKey = String(dados.mp_public_key || '').trim();
    const novoAccessToken = String(dados.mp_access_token || '').trim();
    const novoWebhookSecret = String(dados.mp_webhook_secret || '').trim();
    const limparWebhook = dados.limpar_webhook_secret === '1' || dados.limpar_webhook_secret === 'on';
    const mpSandbox = dados.mp_sandbox === true || dados.mp_sandbox === 'true' || dados.mp_sandbox === '1' || dados.mp_sandbox === 'on';

    const accessTokenFinal = novoAccessToken || atual.mp_access_token;
    if (mpAtivoCustom && !accessTokenFinal) {
      throw new Error('Informe o Access Token do Mercado Pago para ativar a conta personalizada.');
    }

    const accessTokenEnc = criptografar(accessTokenFinal);
    const webhookSecretEnc = limparWebhook
      ? null
      : (novoWebhookSecret ? criptografar(novoWebhookSecret) : criptografar(atual.mp_webhook_secret));

    await db.query(
      `UPDATE sistema_integracoes
       SET mp_ativo_custom = $1,
           mp_public_key = $2,
           mp_access_token_enc = $3,
           mp_webhook_secret_enc = $4,
           mp_sandbox = $5,
           updated_by = $6,
           updated_at = NOW()
       WHERE id = 1`,
      [
        mpAtivoCustom,
        mpPublicKey || null,
        accessTokenEnc,
        webhookSecretEnc,
        mpSandbox,
        usuarioId || null
      ]
    );
    this.invalidarCache();
    return this.carregar(true);
  },

  async restaurarMercadoPagoPadrao(usuarioId) {
    await db.ensureSuperAdminEIntegracoesSchema();
    await db.query(
      `UPDATE sistema_integracoes
       SET mp_ativo_custom = FALSE,
           mp_public_key = NULL,
           mp_access_token_enc = NULL,
           mp_webhook_secret_enc = NULL,
           mp_sandbox = FALSE,
           updated_by = $1,
           updated_at = NOW()
       WHERE id = 1`,
      [usuarioId || null]
    );
    this.invalidarCache();
    return this.carregar(true);
  },

  criptografar,
  descriptografar
};

module.exports = IntegracaoConfig;
