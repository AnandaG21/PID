require('dotenv').config();
const crypto = require('crypto');
const { MercadoPagoConfig, Order, Payment, Preference } = require('mercadopago');
const IntegracaoConfig = require('../models/integracaoConfig');

/**
 * Serviço de Integração com a API do Mercado Pago
 * - Pix, Boleto e Cartão (tokenizado via Card Payment Brick) via Orders API (/v1/orders),
 *   compatível com as novas credenciais de teste APP_USR- e produção, com fallback
 *   automático para a API legada /v1/payments se a conta não tiver escopo de orders.
 * - Checkout Pro filtrado por método como fallback quando faltarem dados obrigatórios
 *   (ex.: CPF/endereço para boleto) ou se MP_PUBLIC_KEY não estiver definida para o Brick.
 */

let avisoWebhookSecretExibido = false;

function getAccessToken() {
  const snap = IntegracaoConfig.getSnapshotSync();
  if (snap.mp_ativo_custom) {
    const customToken = String(snap.mp_access_token || '').trim();
    if (!customToken || customToken === 'SEU_MERCADO_PAGO_ACCESS_TOKEN' || customToken.startsWith('INSIRA_')) {
      return '';
    }
    return customToken;
  }
  const token = (process.env.MP_ACCESS_TOKEN || process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  if (!token || token === 'SEU_MERCADO_PAGO_ACCESS_TOKEN' || token.startsWith('INSIRA_')) {
    return '';
  }
  return token;
}

function getClient() {
  const token = getAccessToken();
  if (!token) return null;
  return new MercadoPagoConfig({
    accessToken: token,
    options: { timeout: 12000 }
  });
}

function isUrlLocal(url) {
  return !url || url.includes('localhost') || url.includes('127.0.0.1');
}

function isOrderId(id) {
  return /^ORD[A-Z0-9]+$/i.test(String(id || '').trim());
}

function isPaymentId(id) {
  return /^\d+$/.test(String(id || '').trim());
}

/** Valida CPF brasileiro (11 dígitos e dígitos verificadores) */
function cpfValido(cpf) {
  const num = String(cpf || '').replace(/\D/g, '');
  if (num.length !== 11 || /^(\d)\1{10}$/.test(num)) return false;
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(num[i], 10) * (10 - i);
  let d1 = (soma * 10) % 11;
  if (d1 === 10) d1 = 0;
  if (d1 !== parseInt(num[9], 10)) return false;
  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(num[i], 10) * (11 - i);
  let d2 = (soma * 10) % 11;
  if (d2 === 10) d2 = 0;
  return d2 === parseInt(num[10], 10);
}

/** Formata expiração ISO 8601 (-03:00) e duração ISO (P{n}D) dentro do limite do bolbradesco (1 a 29 dias) */
function formatarExpiracaoBoleto(vencimentoRaw) {
  const diaMs = 24 * 60 * 60 * 1000;
  const agora = new Date();
  const minMs = agora.getTime() + 1 * diaMs;
  const padraoVencidaMs = agora.getTime() + 3 * diaMs;
  const maxMs = agora.getTime() + 29 * diaMs;

  let alvo;
  if (typeof vencimentoRaw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(vencimentoRaw.trim())) {
    const m = vencimentoRaw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    alvo = new Date(`${m[1]}-${m[2]}-${m[3]}T23:59:59.000-03:00`);
  } else {
    alvo = vencimentoRaw ? new Date(vencimentoRaw) : new Date(padraoVencidaMs);
  }
  if (Number.isNaN(alvo.getTime()) || alvo.getTime() < minMs) {
    alvo = new Date(padraoVencidaMs);
  } else if (alvo.getTime() > maxMs) {
    alvo = new Date(maxMs);
  }
  const dias = Math.min(29, Math.max(1, Math.ceil((alvo.getTime() - agora.getTime()) / diaMs)));
  const isoDia = alvo.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  return {
    isoMP: `${isoDia}T23:59:59.000-03:00`,
    isoDia,
    durationIso: `P${dias}D`
  };
}

function extrairErroMP(err) {
  if (Array.isArray(err?.errors) && err.errors[0]) {
    const e = err.errors[0];
    const extra = Array.isArray(e.details) && e.details.length ? ` (${e.details.join('; ')})` : '';
    return `${e.code || ''} ${e.message || ''}${extra}`.trim();
  }
  const causa = Array.isArray(err?.cause) && err.cause[0]
    ? `${err.cause[0].code || ''} ${err.cause[0].description || ''}`.trim()
    : '';
  return causa || err?.message || 'Erro desconhecido na API do Mercado Pago';
}

function erroPermiteFallbackPayments(err) {
  const status = Number(err?.status || err?.statusCode || err?.api_response?.status || 0);
  if ([401, 403, 404].includes(status)) return true;
  const msg = extrairErroMP(err).toLowerCase();
  return msg.includes('unauthorized') || msg.includes('forbidden') || msg.includes('scope');
}

function extrairLinkDireto(mpPayment, metodo) {
  if (!mpPayment) return null;
  if (mpPayment.ticket_url) return mpPayment.ticket_url;
  if (metodo === 'pix') {
    return mpPayment.point_of_interaction?.transaction_data?.ticket_url || null;
  }
  if (metodo === 'boleto') {
    return mpPayment.transaction_details?.external_resource_url ||
      mpPayment.point_of_interaction?.transaction_data?.ticket_url || null;
  }
  return null;
}

function normalizarNomePagador(nome) {
  const partes = String(nome || 'Aluno SEM').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: partes[0] || 'Aluno',
    lastName: partes.slice(1).join(' ') || 'Musical'
  };
}

function emailValido(valor) {
  const email = String(valor || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/**
 * Resolve nome, CPF e e-mail do pagador, usando os dados do responsável
 * como fallback quando o aluno (ex.: menor de idade) não possui CPF próprio válido.
 */
function resolverDadosPagador(aluno = {}, mensalidadeId, payerEmail) {
  const cpfAluno = String(aluno.cpf || '').replace(/\D/g, '');
  const cpfResp = String(aluno.cpf_responsavel || '').replace(/\D/g, '');
  const usandoResponsavel = !cpfValido(cpfAluno) && cpfValido(cpfResp);

  const cpfFinal = cpfValido(cpfAluno) ? cpfAluno : (cpfValido(cpfResp) ? cpfResp : '');
  const nomeBase = usandoResponsavel && aluno.responsavel && String(aluno.responsavel).trim()
    ? aluno.responsavel
    : aluno.nome;
  const { firstName, lastName } = normalizarNomePagador(nomeBase);

  const candidatosEmail = usandoResponsavel
    ? [payerEmail, aluno.email_responsavel, aluno.email]
    : [payerEmail, aluno.email, aluno.email_responsavel];

  let email = null;
  for (const c of candidatosEmail) {
    email = emailValido(c);
    if (email) break;
  }
  if (!email) {
    email = `pagador.m${mensalidadeId}@escolamusical.com.br`;
  }

  return { firstName, lastName, cpf: cpfFinal, email, usandoResponsavel };
}

function traduzirStatusCartao(statusDetail) {
  const mapa = {
    accredited: 'Pagamento aprovado com sucesso!',
    pending_contingency: 'Estamos processando seu pagamento. Em breve você receberá a confirmação.',
    pending_review_manual: 'Pagamento em análise de segurança pelo Mercado Pago.',
    cc_rejected_bad_filled_card_number: 'Revise o número do cartão informado.',
    cc_rejected_bad_filled_date: 'Revise a data de validade do cartão.',
    cc_rejected_bad_filled_other: 'Revise os dados do cartão informados.',
    cc_rejected_bad_filled_security_code: 'Revise o código de segurança (CVV) do cartão.',
    cc_rejected_blacklist: 'Não foi possível processar o pagamento com este cartão.',
    cc_rejected_call_for_authorize: 'É necessário autorizar o pagamento junto à operadora do cartão.',
    cc_rejected_card_disabled: 'Ligue para a operadora para ativar este cartão.',
    cc_rejected_duplicated_payment: 'Já existe um pagamento recente com o mesmo valor.',
    cc_rejected_high_risk: 'Pagamento recusado por segurança. Tente outro cartão ou Pix.',
    cc_rejected_insufficient_amount: 'Saldo ou limite insuficiente no cartão.',
    cc_rejected_invalid_installments: 'O cartão não processa essa quantidade de parcelas.',
    cc_rejected_max_attempts: 'Você atingiu o limite de tentativas. Tente outro meio de pagamento.',
    cc_rejected_other_reason: 'A operadora não autorizou o pagamento. Tente outro cartão ou Pix.',
    rejected_by_issuer: 'A operadora recusou o pagamento. Tente outro cartão ou Pix.',
    rejected_insufficient_amount: 'Saldo ou limite insuficiente no cartão.',
    rejected_high_risk: 'Pagamento recusado por segurança. Tente outro cartão ou Pix.',
    rejected_invalid_installments: 'Número de parcelas não aceito pelo cartão.'
  };
  const key = String(statusDetail || '').toLowerCase();
  return mapa[key] || 'Não foi possível aprovar o pagamento com este cartão. Tente novamente ou use Pix/Boleto.';
}

/**
 * Converte uma resposta da Orders API (/v1/orders) para o formato unificado
 * usado na validação/baixa de mensalidades (compatível com /v1/payments).
 */
function normalizarOrdemComoPagamento(order) {
  if (!order || !order.id) return null;
  const payments = Array.isArray(order.transactions?.payments) ? order.transactions.payments : [];
  const pay = payments.find((item) => {
    const st = String(item.status || '').toLowerCase();
    return st === 'processed' || st === 'approved';
  }) || payments[0] || {};
  const pm = pay.payment_method || {};

  const orderStatus = String(order.status || '').toLowerCase();
  const orderDetail = String(order.status_detail || '').toLowerCase();
  const payStatus = String(pay.status || '').toLowerCase();
  const payDetail = String(pay.status_detail || '').toLowerCase();

  const totalPaid = parseFloat(order.total_paid_amount || pay.paid_amount || '0');
  const totalAmount = parseFloat(order.total_amount || pay.amount || '0');
  const temCreditoConfirmado =
    (Number.isFinite(totalPaid) && totalPaid > 0) ||
    orderDetail === 'accredited' ||
    payDetail === 'accredited';

  let statusNormalizado = orderStatus || payStatus || 'pending';
  if (
    orderStatus !== 'refunded' &&
    orderStatus !== 'canceled' &&
    orderStatus !== 'cancelled' &&
    orderStatus !== 'failed' &&
    ((orderStatus === 'processed' && temCreditoConfirmado) ||
      ((payStatus === 'processed' || payStatus === 'approved') && temCreditoConfirmado))
  ) {
    statusNormalizado = 'approved';
  } else if (['action_required', 'created', 'in_process', 'pending', 'at_terminal', 'opened'].includes(orderStatus)) {
    statusNormalizado = 'pending';
  } else if (orderStatus === 'failed' || payStatus === 'rejected' || payStatus === 'failed') {
    statusNormalizado = 'rejected';
  } else if (orderStatus === 'canceled') {
    statusNormalizado = 'cancelled';
  }

  return {
    id: String(order.id),
    source: 'order',
    order_id: String(order.id),
    payment_tx_id: pay.id ? String(pay.id) : null,
    status: statusNormalizado,
    raw_status: order.status || null,
    status_detail: pay.status_detail || order.status_detail || null,
    external_reference: order.external_reference || null,
    transaction_amount: Number.isFinite(totalPaid) && totalPaid > 0
      ? totalPaid
      : (Number.isFinite(totalAmount) ? totalAmount : 0),
    date_approved: order.last_updated_date || order.created_date || null,
    date_last_updated: order.last_updated_date || order.created_date || null,
    date_of_expiration: pay.date_of_expiration || null,
    payment_method_id: pm.id || null,
    payment_type_id: pm.type || null,
    ticket_url: pm.ticket_url || null,
    qr_code: pm.qr_code || '',
    qr_code_base64: pm.qr_code_base64 || '',
    barcode_content: pm.barcode_content || null,
    digitable_line: pm.digitable_line || null,
    authorization_code: pay.authorization_code || null,
    reference_id: pay.reference_id || null,
    installments: pm.installments || null,
    installment_amount: pm.installment_amount ? parseFloat(pm.installment_amount) : null,
    network_transaction_id: pay.card_network_reference?.network_transaction_id || null
  };
}

function correspondeAoMetodo(registro, metodo) {
  const methodId = String(registro?.payment_method_id || '').toLowerCase();
  const typeId = String(registro?.payment_type_id || '').toLowerCase();
  if (metodo === 'pix') return methodId === 'pix' || typeId === 'bank_transfer';
  if (metodo === 'boleto') return typeId === 'ticket' || methodId.startsWith('bol');
  return false;
}

function naoExpirado(registro, agoraMs) {
  if (!registro?.date_of_expiration) return true;
  const expMs = new Date(registro.date_of_expiration).getTime();
  return Number.isNaN(expMs) || expMs > agoraMs + 60 * 1000;
}

function extrairPendenteReaproveitavel(registro, metodo, valorAlvo, agoraMs) {
  if (!registro || registro.status !== 'pending') return null;
  if (!correspondeAoMetodo(registro, metodo)) return null;
  if (!naoExpirado(registro, agoraMs)) return null;
  if (Math.abs(Number(registro.transaction_amount || 0) - valorAlvo) > 0.01) return null;
  const linkDireto = extrairLinkDireto(registro, metodo);
  if (!linkDireto) return null;
  return {
    paymentId: String(registro.id),
    tipoApi: registro.source === 'order' || isOrderId(registro.id) ? 'order' : 'payment',
    linkDireto,
    copiaECola: registro.qr_code || registro.point_of_interaction?.transaction_data?.qr_code || '',
    qrCodeBase64: registro.qr_code_base64 || registro.point_of_interaction?.transaction_data?.qr_code_base64 || '',
    codigoBarras: registro.digitable_line || registro.barcode_content || registro.barcode?.content || null,
    expiraEm: registro.date_of_expiration || null
  };
}

function ehPendenteValorDivergente(registro, metodo, valorAlvo, agoraMs) {
  if (!registro || registro.status !== 'pending') return false;
  if (!correspondeAoMetodo(registro, metodo)) return false;
  if (!naoExpirado(registro, agoraMs)) return false;
  return Math.abs(Number(registro.transaction_amount || 0) - valorAlvo) > 0.01;
}

const mercadoPagoService = {

  /** Retorna se a API oficial do Mercado Pago está configurada com token */
  isConfigured() {
    return !!getClient();
  },

  /**
   * Retorna true quando estiver em modo sandbox/teste.
   * Suporta tanto o prefixo legado TEST- quanto MP_SANDBOX=true no .env
   * (no painel atual do Mercado Pago, credenciais de teste também começam com APP_USR-).
   */
  isSandbox() {
    const snap = IntegracaoConfig.getSnapshotSync();
    if (snap.mp_ativo_custom) {
      return Boolean(snap.mp_sandbox) || getAccessToken().startsWith('TEST-');
    }
    const flag = String(process.env.MP_SANDBOX || '').trim().toLowerCase();
    if (flag === 'true' || flag === '1') return true;
    if (flag === 'false' || flag === '0') return false;
    return getAccessToken().startsWith('TEST-');
  },

  /** Retorna a Public Key para uso no frontend (Card Payment Brick) */
  getPublicKey() {
    const snap = IntegracaoConfig.getSnapshotSync();
    if (snap.mp_ativo_custom) {
      const pkCustom = String(snap.mp_public_key || '').trim();
      if (!pkCustom || pkCustom === 'SEU_MERCADO_PAGO_PUBLIC_KEY' || pkCustom.startsWith('INSIRA_')) return '';
      return pkCustom;
    }
    const pk = (process.env.MP_PUBLIC_KEY || process.env.MERCADOPAGO_PUBLIC_KEY || '').trim();
    if (!pk || pk === 'SEU_MERCADO_PAGO_PUBLIC_KEY' || pk.startsWith('INSIRA_')) return '';
    return pk;
  },

  /** Testa a conexão com a conta ativa do Mercado Pago (/users/me) */
  async testarConexao() {
    await IntegracaoConfig.carregar(true);
    const token = getAccessToken();
    if (!token) {
      return { sucesso: false, erro: 'Access Token do Mercado Pago não está configurado.' };
    }
    try {
      const resp = await fetch('https://api.mercadopago.com/users/me', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return { sucesso: false, erro: data.message || `Falha na autenticação (HTTP ${resp.status}).` };
      }
      const nome = [data.first_name, data.last_name].filter(Boolean).join(' ') || data.nickname || `Conta #${data.id}`;
      return {
        sucesso: true,
        contaId: data.id,
        nome,
        email: data.email || '',
        nickname: data.nickname || '',
        sandbox: this.isSandbox()
      };
    } catch (err) {
      return { sucesso: false, erro: err.message || 'Erro de conexão com o Mercado Pago.' };
    }
  },

  /** Verifica se o ID é uma referência válida do Mercado Pago (Order ORD... ou Payment numérico) */
  isValidTransactionId(id) {
    return isOrderId(id) || isPaymentId(id);
  },

  /** Converte o método retornado pelo Mercado Pago para o padrão salvo no banco */
  normalizarMetodoPagamento(mpPayment) {
    if (!mpPayment) return 'mercadopago';
    const typeId = String(mpPayment.payment_type_id || '').toLowerCase();
    const methodId = String(mpPayment.payment_method_id || '').toLowerCase();
    if (methodId === 'pix' || typeId === 'bank_transfer') return 'pix';
    if (typeId === 'credit_card') return 'cartao_credito';
    if (typeId === 'debit_card' || typeId === 'prepaid_card' || methodId.startsWith('deb')) return 'cartao_debito';
    if (typeId === 'ticket' || methodId.startsWith('bol')) return 'boleto';
    return methodId || 'mercadopago';
  },

  /**
   * Valida a assinatura HMAC-SHA256 (x-signature) do webhook do Mercado Pago
   * quando MP_WEBHOOK_SECRET estiver configurado no .env.
   */
  validarAssinaturaWebhook({ headers = {}, dataId }) {
    const snap = IntegracaoConfig.getSnapshotSync();
    const secret = snap.mp_ativo_custom
      ? String(snap.mp_webhook_secret || '').trim()
      : (process.env.MP_WEBHOOK_SECRET || process.env.MERCADOPAGO_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      if (!avisoWebhookSecretExibido) {
        avisoWebhookSecretExibido = true;
        console.warn('⚠️ [Webhook MP] MP_WEBHOOK_SECRET não definido; validando apenas via consulta direta à API.');
      }
      return true;
    }

    const xSignature = String(headers['x-signature'] || '');
    const xRequestId = String(headers['x-request-id'] || '');
    if (!xSignature) return false;

    const partes = {};
    xSignature.split(',').forEach((item) => {
      const idx = item.indexOf('=');
      if (idx > 0) {
        partes[item.slice(0, idx).trim()] = item.slice(idx + 1).trim();
      }
    });

    if (!partes.ts || !partes.v1) return false;

    // Proteção contra replay: valida janela de ±5 minutos quando ts for numérico
    const tsNum = Number(partes.ts);
    if (!Number.isFinite(tsNum) || tsNum <= 0) return false;
    const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
    if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return false;
    }

    const manifestParts = [];
    if (dataId) manifestParts.push(`id:${String(dataId).toLowerCase()};`);
    if (xRequestId) manifestParts.push(`request-id:${xRequestId};`);
    manifestParts.push(`ts:${partes.ts};`);
    const manifest = manifestParts.join('');

    const esperado = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    const a = Buffer.from(esperado, 'utf8');
    const b = Buffer.from(partes.v1.toLowerCase(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  },

  /**
   * Gera cobrança PIX direta via Orders API (/v1/orders), com fallback para /v1/payments.
   */
  async gerarPix({ mensalidade, aluno, payerEmail, baseUrl }) {
    const client = getClient();
    if (!client) {
      return { sucesso: false, erro: 'MP_ACCESS_TOKEN não configurado.' };
    }

    const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const descBase = `Mensalidade ${meses[(mensalidade.mes_referencia || 1) - 1]}/${mensalidade.ano_referencia} — ${aluno.nome || 'Aluno'}`;
    const descricao = (descBase + (mensalidade.estaVencido ? ' (com juros/multa)' : '')).slice(0, 150);

    const pagador = resolverDadosPagador(aluno, mensalidade.id, payerEmail);
    const valorCobrar = Number(parseFloat(mensalidade.valorTotal || mensalidade.valor).toFixed(2));
    const valorStr = valorCobrar.toFixed(2);
    const idempotencyBase = `pix-m${mensalidade.id}-${valorStr}-${Math.floor(Date.now() / 60000)}`;
    const expiraPadrao = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const payer = {
      email: pagador.email,
      first_name: pagador.firstName,
      last_name: pagador.lastName
    };
    if (pagador.cpf) {
      payer.identification = { type: 'CPF', number: pagador.cpf };
    }

    // 1) Orders API (/v1/orders — Checkout Transparente atual)
    try {
      const orderClient = new Order(client);
      const orderBody = {
        type: 'online',
        processing_mode: 'automatic',
        external_reference: String(mensalidade.id),
        total_amount: valorStr,
        description: descricao,
        expiration_time: 'PT24H',
        payer,
        transactions: {
          payments: [
            {
              amount: valorStr,
              payment_method: { id: 'pix', type: 'bank_transfer' },
              expiration_time: 'PT24H'
            }
          ]
        }
      };

      const orderRes = await orderClient.create({
        body: orderBody,
        requestOptions: { idempotencyKey: `ord-${idempotencyBase}` }
      });
      const pay = orderRes.transactions?.payments?.[0] || {};
      const pm = pay.payment_method || {};
      const ticketUrl = pm.ticket_url || null;

      return {
        sucesso: !!(ticketUrl || pm.qr_code),
        gateway: 'mercadopago_orders',
        tipoApi: 'order',
        paymentId: String(orderRes.id),
        status: orderRes.status,
        copiaECola: pm.qr_code || '',
        qrCodeBase64: pm.qr_code_base64 || '',
        ticketUrl,
        expiraEm: pay.date_of_expiration || expiraPadrao,
        mensagem: 'Cobrança Pix criada com sucesso via Mercado Pago Orders API'
      };
    } catch (ordErr) {
      const detalheOrd = extrairErroMP(ordErr);
      console.warn('⚠️ [Mercado Pago Orders API] Erro ao gerar Pix direto:', detalheOrd);
      if (!erroPermiteFallbackPayments(ordErr)) {
        return { sucesso: false, erro: detalheOrd };
      }
    }

    // 2) Fallback legado: Payments API (/v1/payments)
    try {
      const payment = new Payment(client);
      const body = {
        transaction_amount: valorCobrar,
        description: descricao,
        payment_method_id: 'pix',
        date_of_expiration: expiraPadrao,
        payer,
        external_reference: String(mensalidade.id)
      };

      if (!isUrlLocal(baseUrl)) {
        body.notification_url = `${baseUrl}/webhook/mercadopago`;
      }

      const mpRes = await payment.create({
        body,
        requestOptions: { idempotencyKey: `pay-${idempotencyBase}` }
      });
      const txnData = mpRes.point_of_interaction?.transaction_data;
      const ticketUrl = txnData?.ticket_url || null;

      return {
        sucesso: !!(ticketUrl || txnData?.qr_code),
        gateway: 'mercadopago_api',
        tipoApi: 'payment',
        paymentId: String(mpRes.id),
        status: mpRes.status,
        copiaECola: txnData?.qr_code || '',
        qrCodeBase64: txnData?.qr_code_base64 || '',
        ticketUrl,
        expiraEm: mpRes.date_of_expiration || expiraPadrao,
        mensagem: 'Cobrança Pix criada com sucesso via Mercado Pago API'
      };
    } catch (err) {
      const detalhe = extrairErroMP(err);
      console.warn('⚠️ [Mercado Pago API] Erro ao gerar Pix direto:', detalhe);
      return { sucesso: false, erro: detalhe };
    }
  },

  /**
   * Gera Boleto Bancário direto via Orders API (/v1/orders — bolbradesco),
   * usando CPF/e-mail do responsável quando o aluno (menor) não tiver CPF próprio válido.
   * Fallback automático para /v1/payments em contas legadas.
   */
  async gerarBoleto({ mensalidade, aluno, payerEmail, baseUrl }) {
    const client = getClient();
    if (!client) {
      return { sucesso: false, erro: 'MP_ACCESS_TOKEN não configurado.' };
    }

    const pagador = resolverDadosPagador(aluno, mensalidade.id, payerEmail);
    const cepLimpo = String(aluno.cep || '').replace(/\D/g, '');
    const ufLimpa = String(aluno.estado || '').trim().toUpperCase();
    const rua = String(aluno.endereco || '').trim();
    const cidade = String(aluno.cidade || '').trim();

    if (!pagador.cpf) {
      return {
        sucesso: false,
        motivo: 'dados_incompletos',
        erro: 'CPF válido do aluno ou responsável ausente para emissão direta de boleto.'
      };
    }
    if (cepLimpo.length !== 8 || !rua || !cidade || ufLimpa.length !== 2) {
      return {
        sucesso: false,
        motivo: 'dados_incompletos',
        erro: 'Endereço completo (CEP, rua, cidade e UF) ausente para emissão direta de boleto.'
      };
    }

    const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const descBase = `Mensalidade ${meses[(mensalidade.mes_referencia || 1) - 1]}/${mensalidade.ano_referencia} — ${aluno.nome || 'Aluno'}`;
    const descricao = (descBase + (mensalidade.estaVencido ? ' (com juros/multa)' : '')).slice(0, 150);

    const { isoMP, isoDia, durationIso } = formatarExpiracaoBoleto(mensalidade.vencimento);
    const valorCobrar = Number(parseFloat(mensalidade.valorTotal || mensalidade.valor).toFixed(2));
    const valorStr = valorCobrar.toFixed(2);
    const numeroEnd = String(aluno.numero || 'S/N').trim();
    const bairroEnd = String(aluno.bairro || 'Centro').trim();
    const idempotencyBase = `bol-m${mensalidade.id}-${valorStr}-${isoDia}-${Math.floor(Date.now() / 60000)}`;

    // 1) Orders API (/v1/orders — Checkout Transparente atual)
    try {
      const orderClient = new Order(client);
      const orderBody = {
        type: 'online',
        processing_mode: 'automatic',
        external_reference: String(mensalidade.id),
        total_amount: valorStr,
        description: descricao,
        payer: {
          email: pagador.email,
          first_name: pagador.firstName,
          last_name: pagador.lastName,
          identification: { type: 'CPF', number: pagador.cpf },
          address: {
            zip_code: cepLimpo,
            street_name: rua,
            street_number: numeroEnd,
            neighborhood: bairroEnd,
            city: cidade,
            state: ufLimpa
          }
        },
        transactions: {
          payments: [
            {
              amount: valorStr,
              payment_method: { id: 'bolbradesco', type: 'ticket' },
              expiration_time: durationIso
            }
          ]
        }
      };

      const orderRes = await orderClient.create({
        body: orderBody,
        requestOptions: { idempotencyKey: `ord-${idempotencyBase}` }
      });
      const pay = orderRes.transactions?.payments?.[0] || {};
      const pm = pay.payment_method || {};
      const pdfUrl = pm.ticket_url || null;
      const codigoBarras = pm.digitable_line || pm.barcode_content || null;
      const dataExpiracao = pay.date_of_expiration
        ? new Date(pay.date_of_expiration).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
        : isoDia;

      return {
        sucesso: !!pdfUrl,
        gateway: 'mercadopago_orders',
        tipoApi: 'order',
        paymentId: String(orderRes.id),
        codigoBarras,
        pdfUrl,
        dataExpiracao,
        expiraEm: pay.date_of_expiration || isoMP,
        usandoResponsavel: pagador.usandoResponsavel,
        status: orderRes.status
      };
    } catch (ordErr) {
      const detalheOrd = extrairErroMP(ordErr);
      console.warn('⚠️ [Mercado Pago Orders API] Erro ao emitir boleto direto:', detalheOrd);
      if (!erroPermiteFallbackPayments(ordErr)) {
        return { sucesso: false, erro: detalheOrd };
      }
    }

    // 2) Fallback legado: Payments API (/v1/payments)
    try {
      const payment = new Payment(client);
      const body = {
        transaction_amount: valorCobrar,
        description: descricao,
        payment_method_id: 'bolbradesco',
        payer: {
          email: pagador.email,
          first_name: pagador.firstName,
          last_name: pagador.lastName,
          identification: { type: 'CPF', number: pagador.cpf },
          address: {
            zip_code: cepLimpo,
            street_name: rua,
            street_number: numeroEnd,
            neighborhood: bairroEnd,
            city: cidade,
            federal_unit: ufLimpa
          }
        },
        date_of_expiration: isoMP,
        external_reference: String(mensalidade.id)
      };

      if (!isUrlLocal(baseUrl)) {
        body.notification_url = `${baseUrl}/webhook/mercadopago`;
      }

      const mpRes = await payment.create({
        body,
        requestOptions: { idempotencyKey: `pay-${idempotencyBase}` }
      });
      const barcode = mpRes.barcode?.content || null;
      const pdfUrl = extrairLinkDireto(mpRes, 'boleto');

      return {
        sucesso: !!pdfUrl,
        gateway: 'mercadopago_api',
        tipoApi: 'payment',
        paymentId: String(mpRes.id),
        codigoBarras: barcode,
        pdfUrl,
        dataExpiracao: isoDia,
        expiraEm: mpRes.date_of_expiration || isoMP,
        usandoResponsavel: pagador.usandoResponsavel,
        status: mpRes.status
      };
    } catch (err) {
      const detalhe = extrairErroMP(err);
      console.warn('⚠️ [Mercado Pago API] Erro ao emitir boleto direto:', detalhe);
      return { sucesso: false, erro: detalhe };
    }
  },

  /**
   * Processa pagamento com cartão tokenizado via Card Payment Brick (PCI-safe).
   * Nunca recebe número de cartão nem CVV — apenas o `token` gerado pelo MercadoPago.js.
   */
  async pagarCartao({
    mensalidade,
    aluno,
    token,
    paymentMethodId,
    paymentTypeId,
    installments,
    issuerId,
    payerEmail,
    payerDocType,
    payerDocNumber,
    baseUrl
  }) {
    const client = getClient();
    if (!client) {
      return { sucesso: false, erro: 'MP_ACCESS_TOKEN não configurado.' };
    }
    const tokenLimpo = String(token || '').trim();
    const metodoId = String(paymentMethodId || '').trim().toLowerCase();
    if (!tokenLimpo || !metodoId) {
      return { sucesso: false, erro: 'Token do cartão ou bandeira ausentes.' };
    }

    const typeBruto = String(paymentTypeId || '').trim().toLowerCase();
    const tipoCartao = (typeBruto === 'debit_card' || metodoId.startsWith('deb'))
      ? 'debit_card'
      : (typeBruto === 'prepaid_card' ? 'prepaid_card' : 'credit_card');
    const parcelas = tipoCartao === 'credit_card'
      ? Math.min(12, Math.max(1, parseInt(installments, 10) || 1))
      : 1;

    const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const descBase = `Mensalidade ${meses[(mensalidade.mes_referencia || 1) - 1]}/${mensalidade.ano_referencia} — ${aluno.nome || 'Aluno'}`;
    const descricao = (descBase + (mensalidade.estaVencido ? ' (com juros/multa)' : '')).slice(0, 150);

    const pagador = resolverDadosPagador(aluno, mensalidade.id, payerEmail);
    const valorCobrar = Number(parseFloat(mensalidade.valorTotal || mensalidade.valor).toFixed(2));
    const valorStr = valorCobrar.toFixed(2);
    const docNumLimpo = String(payerDocNumber || '').replace(/\D/g, '');
    const docTypeFinal = String(payerDocType || 'CPF').toUpperCase();

    const payer = {
      email: pagador.email,
      first_name: pagador.firstName,
      last_name: pagador.lastName
    };
    if (docNumLimpo) {
      payer.identification = { type: docTypeFinal, number: docNumLimpo };
    } else if (pagador.cpf) {
      payer.identification = { type: 'CPF', number: pagador.cpf };
    }

    const idempotencyKey = `card-m${mensalidade.id}-${crypto.createHash('sha256').update(tokenLimpo).digest('hex').slice(0, 16)}`;

    // 1) Orders API (/v1/orders — Checkout Transparente atual)
    try {
      const orderClient = new Order(client);
      const orderBody = {
        type: 'online',
        processing_mode: 'automatic',
        capture_mode: 'automatic',
        external_reference: String(mensalidade.id),
        total_amount: valorStr,
        description: descricao,
        payer,
        transactions: {
          payments: [
            {
              amount: valorStr,
              payment_method: {
                id: metodoId,
                type: tipoCartao,
                token: tokenLimpo,
                installments: parcelas
              }
            }
          ]
        }
      };

      const orderRes = await orderClient.create({
        body: orderBody,
        requestOptions: { idempotencyKey: `ord-${idempotencyKey}` }
      });
      const normalizado = normalizarOrdemComoPagamento(orderRes);

      return {
        sucesso: true,
        gateway: 'mercadopago_orders',
        tipoApi: 'order',
        paymentId: String(orderRes.id),
        status: normalizado.status,
        rawStatus: normalizado.raw_status,
        statusDetail: normalizado.status_detail,
        mensagem: traduzirStatusCartao(normalizado.status_detail),
        mpPayment: normalizado
      };
    } catch (ordErr) {
      const detalheOrd = extrairErroMP(ordErr);
      console.warn('⚠️ [Mercado Pago Orders API] Erro ao processar cartão:', detalheOrd);
      if (!erroPermiteFallbackPayments(ordErr)) {
        return { sucesso: false, erro: detalheOrd };
      }
    }

    // 2) Fallback legado: Payments API (/v1/payments)
    try {
      const payment = new Payment(client);
      const body = {
        transaction_amount: valorCobrar,
        token: tokenLimpo,
        description: descricao,
        installments: parcelas,
        payment_method_id: metodoId,
        payer,
        external_reference: String(mensalidade.id)
      };
      if (issuerId) body.issuer_id = Number(issuerId) || issuerId;
      if (!isUrlLocal(baseUrl)) {
        body.notification_url = `${baseUrl}/webhook/mercadopago`;
      }

      const mpRes = await payment.create({
        body,
        requestOptions: { idempotencyKey: `pay-${idempotencyKey}` }
      });

      return {
        sucesso: true,
        gateway: 'mercadopago_api',
        tipoApi: 'payment',
        paymentId: String(mpRes.id),
        status: mpRes.status,
        rawStatus: mpRes.status,
        statusDetail: mpRes.status_detail || null,
        mensagem: traduzirStatusCartao(mpRes.status_detail),
        mpPayment: mpRes
      };
    } catch (err) {
      const detalhe = extrairErroMP(err);
      console.warn('⚠️ [Mercado Pago API] Erro ao processar cartão:', detalhe);
      return { sucesso: false, erro: detalhe };
    }
  },

  /**
   * Cancela uma ordem (ORD...) ou pagamento numérico pendente no Mercado Pago
   * (usado quando o valor muda por juros/multa ou a mensalidade é cancelada).
   */
  async cancelarTransacao(transactionId) {
    const client = getClient();
    const idLimpo = String(transactionId || '').trim();
    if (!client || !idLimpo) return { cancelada: false };

    try {
      if (isOrderId(idLimpo)) {
        const orderClient = new Order(client);
        await orderClient.cancel({
          id: idLimpo,
          requestOptions: { idempotencyKey: crypto.randomUUID() }
        });
        return { cancelada: true };
      }
      if (isPaymentId(idLimpo)) {
        const payment = new Payment(client);
        await payment.cancel({ id: idLimpo });
        return { cancelada: true };
      }
      return { cancelada: false };
    } catch (err) {
      const detalhe = extrairErroMP(err);
      console.info(`ℹ️ [Mercado Pago] Não foi possível cancelar #${idLimpo}: ${detalhe}`);
      return { cancelada: false, erro: detalhe };
    }
  },

  /**
   * Cria preferência do Checkout Pro do Mercado Pago (filtrada e pré-selecionada pelo método).
   * Usada como fallback para Pix/Boleto (quando faltam dados) ou Cartão (se sem MP_PUBLIC_KEY).
   */
  async criarPreferenciaCheckoutPro({ mensalidade, aluno, baseUrl, metodo }) {
    const client = getClient();
    if (!client) {
      return {
        sucesso: false,
        mensagem: 'Mercado Pago não configurado. Defina MP_ACCESS_TOKEN no arquivo .env.'
      };
    }

    try {
      const preference = new Preference(client);
      const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const desc = `Mensalidade ${meses[(mensalidade.mes_referencia || 1) - 1]}/${mensalidade.ano_referencia} — Escola Musical SEM`;

      const pagador = resolverDadosPagador(aluno, mensalidade.id);
      const cepLimpo = String(aluno.cep || '').replace(/\D/g, '');

      const payer = {
        name: pagador.firstName,
        surname: pagador.lastName
      };
      const emailReal = emailValido(aluno.email) || emailValido(aluno.email_responsavel);
      if (emailReal) payer.email = emailReal;
      if (pagador.cpf) {
        payer.identification = { type: 'CPF', number: pagador.cpf };
      }
      if (cepLimpo.length === 8 || aluno.endereco) {
        payer.address = {};
        if (cepLimpo.length === 8) payer.address.zip_code = cepLimpo;
        if (aluno.endereco) payer.address.street_name = String(aluno.endereco).trim();
        if (aluno.numero) payer.address.street_number = String(aluno.numero).trim();
      }

      const valorCobrar = Number(parseFloat(mensalidade.valorTotal || mensalidade.valor).toFixed(2));
      const body = {
        items: [
          {
            id: String(mensalidade.id),
            title: desc + (mensalidade.estaVencido ? ' (com juros e multa por atraso)' : ''),
            quantity: 1,
            unit_price: valorCobrar,
            currency_id: 'BRL'
          }
        ],
        payer,
        back_urls: {
          success: `${baseUrl}/mensalidades/${mensalidade.id}/retorno-mp?status=success`,
          failure: `${baseUrl}/mensalidades/${mensalidade.id}/retorno-mp?status=failure`,
          pending: `${baseUrl}/mensalidades/${mensalidade.id}/retorno-mp?status=pending`
        },
        external_reference: String(mensalidade.id)
      };

      if (baseUrl && baseUrl.startsWith('https://')) {
        body.auto_return = 'approved';
      }

      if (metodo === 'pix') {
        body.payment_methods = {
          default_payment_method_id: 'pix',
          excluded_payment_types: [
            { id: 'credit_card' },
            { id: 'debit_card' },
            { id: 'prepaid_card' },
            { id: 'ticket' },
            { id: 'atm' },
            { id: 'digital_currency' }
          ],
          installments: 1
        };
      } else if (metodo === 'boleto') {
        body.payment_methods = {
          default_payment_method_id: 'bolbradesco',
          excluded_payment_types: [
            { id: 'credit_card' },
            { id: 'debit_card' },
            { id: 'prepaid_card' },
            { id: 'bank_transfer' },
            { id: 'atm' },
            { id: 'digital_currency' }
          ],
          installments: 1
        };
      } else if (metodo === 'cartao') {
        body.payment_methods = {
          excluded_payment_types: [
            { id: 'ticket' },
            { id: 'bank_transfer' },
            { id: 'atm' },
            { id: 'digital_currency' }
          ],
          installments: 12
        };
      }

      if (!isUrlLocal(baseUrl)) {
        body.notification_url = `${baseUrl}/webhook/mercadopago`;
      }

      let prefRes;
      try {
        prefRes = await preference.create({ body });
      } catch (prefErr) {
        if (body.payment_methods?.default_payment_method_id) {
          delete body.payment_methods.default_payment_method_id;
          prefRes = await preference.create({ body });
        } else {
          throw prefErr;
        }
      }

      return {
        sucesso: true,
        preferenceId: prefRes.id,
        initPoint: prefRes.init_point,
        sandboxInitPoint: prefRes.sandbox_init_point
      };
    } catch (err) {
      const detalhe = extrairErroMP(err);
      console.error('❌ [Mercado Pago] Erro ao criar Checkout Pro:', detalhe);
      return {
        sucesso: false,
        mensagem: 'Erro ao conectar ao Mercado Pago: ' + detalhe
      };
    }
  },

  /**
   * Consulta uma ordem na Orders API (/v1/orders/{id}) e retorna no formato normalizado.
   */
  async consultarOrdem(orderId) {
    const client = getClient();
    const idLimpo = String(orderId || '').trim();
    if (!client || !isOrderId(idLimpo)) return null;

    try {
      const orderClient = new Order(client);
      const orderRes = await orderClient.get({ id: idLimpo });
      return normalizarOrdemComoPagamento(orderRes);
    } catch (err) {
      console.error('❌ [Mercado Pago] Erro ao consultar ordem #' + idLimpo, extrairErroMP(err));
      return null;
    }
  },

  /**
   * Consulta o status de uma transação na API do Mercado Pago.
   * Suporta tanto Order IDs (ORD...) quanto Payment IDs numéricos.
   */
  async consultarPagamento(paymentId) {
    const client = getClient();
    const idLimpo = String(paymentId || '').trim();
    if (!client || !idLimpo) return null;

    if (isOrderId(idLimpo)) {
      return this.consultarOrdem(idLimpo);
    }
    if (!isPaymentId(idLimpo)) {
      return null;
    }

    try {
      const payment = new Payment(client);
      return await payment.get({ id: idLimpo });
    } catch (err) {
      console.error('❌ [Mercado Pago] Erro ao consultar pagamento #' + idLimpo, extrairErroMP(err));
      return null;
    }
  },

  /**
   * Lista ordens recentes associadas a uma mensalidade via external_reference (últimos 29 dias).
   */
  async buscarOrdensPorReferencia(mensalidadeId) {
    const client = getClient();
    const ref = String(mensalidadeId || '').trim();
    if (!client || !ref) return [];

    try {
      const orderClient = new Order(client);
      const end = new Date();
      const begin = new Date(end.getTime() - 29 * 24 * 60 * 60 * 1000);
      const res = await orderClient.search({
        options: {
          begin_date: begin.toISOString(),
          end_date: end.toISOString(),
          external_reference: ref,
          page_size: 20,
          sort_by: 'created_date',
          sort_order: 'desc'
        }
      });
      const lista = Array.isArray(res?.data) ? res.data : [];
      return lista.map(normalizarOrdemComoPagamento).filter(Boolean);
    } catch {
      return [];
    }
  },

  /**
   * Busca pagamentos/ordens associados a uma mensalidade via external_reference.
   * Prioriza qualquer registro aprovado; se não houver, retorna o último encontrado.
   */
  async buscarPagamentoPorReferencia(mensalidadeId) {
    const client = getClient();
    const ref = String(mensalidadeId || '').trim();
    if (!client || !ref) return null;

    const ordens = await this.buscarOrdensPorReferencia(ref);
    const ordemAprovada = ordens.find((o) => o.status === 'approved');
    if (ordemAprovada) return ordemAprovada;

    try {
      const payment = new Payment(client);
      const res = await payment.search({
        options: {
          external_reference: ref,
          sort: 'date_created',
          criteria: 'desc'
        }
      });
      const lista = Array.isArray(res?.results) ? res.results : [];
      const pagAprovado = lista.find((p) => p.status === 'approved');
      if (pagAprovado) return pagAprovado;
      return ordens[0] || lista[0] || null;
    } catch (err) {
      if (ordens.length) return ordens[0];
      console.error('❌ [Mercado Pago] Erro ao buscar pagamento da mensalidade #' + ref, extrairErroMP(err));
      return null;
    }
  },

  /**
   * Busca uma cobrança pendente ainda válida (não expirada e com mesmo valor)
   * usando lista de IDs conhecidos (pagamentos_mp + gateway_ref) e buscas por referência.
   * Também retorna `desatualizadas` (pendentes do mesmo método com valor antigo, ex.: juros diários)
   * para cancelamento automático antes de gerar a nova cobrança.
   */
  async buscarCobrancaAtiva(mensalidadeId, metodo, valorEsperado, gatewayRefs = null) {
    const client = getClient();
    const ref = String(mensalidadeId || '').trim();
    if (!client || !ref) return { aprovado: null, pendente: null, desatualizadas: [] };

    const agoraMs = Date.now();
    const valorAlvo = Number(parseFloat(valorEsperado || 0).toFixed(2));
    const desatualizadasSet = new Set();
    let pendenteEncontrado = null;

    const avaliar = (reg) => {
      if (!reg || String(reg.external_reference || '') !== ref) return null;
      if (reg.status === 'approved') return 'approved';
      if (!pendenteEncontrado) {
        const reap = extrairPendenteReaproveitavel(reg, metodo, valorAlvo, agoraMs);
        if (reap) {
          pendenteEncontrado = reap;
          return 'pending_ok';
        }
      }
      if (ehPendenteValorDivergente(reg, metodo, valorAlvo, agoraMs)) {
        desatualizadasSet.add(String(reg.id));
      }
      return null;
    };

    // 1) Checa diretamente os IDs salvos (pagamentos_mp + mensalidades.gateway_ref)
    const listaIds = Array.isArray(gatewayRefs) ? gatewayRefs : (gatewayRefs ? [gatewayRefs] : []);
    const idsUnicos = [...new Set(listaIds.map((x) => String(x || '').trim()).filter((x) => this.isValidTransactionId(x)))];
    for (const id of idsUnicos) {
      const atual = await this.consultarPagamento(id);
      if (avaliar(atual) === 'approved') {
        return { aprovado: atual, pendente: null, desatualizadas: [] };
      }
    }
    if (pendenteEncontrado) {
      return { aprovado: null, pendente: pendenteEncontrado, desatualizadas: [...desatualizadasSet] };
    }

    // 2) Busca em Orders API (últimos 29 dias)
    const ordens = await this.buscarOrdensPorReferencia(ref);
    for (const ord of ordens) {
      if (idsUnicos.includes(String(ord.id))) continue;
      if (avaliar(ord) === 'approved') {
        return { aprovado: ord, pendente: null, desatualizadas: [] };
      }
    }
    if (pendenteEncontrado) {
      return { aprovado: null, pendente: pendenteEncontrado, desatualizadas: [...desatualizadasSet] };
    }

    // 3) Busca em Payments API (Checkout Pro / cobranças legadas)
    try {
      const payment = new Payment(client);
      const res = await payment.search({
        options: {
          external_reference: ref,
          sort: 'date_created',
          criteria: 'desc'
        }
      });
      const lista = Array.isArray(res?.results) ? res.results : [];
      for (const p of lista) {
        if (idsUnicos.includes(String(p.id))) continue;
        if (avaliar(p) === 'approved') {
          return { aprovado: p, pendente: null, desatualizadas: [] };
        }
      }
    } catch (err) {
      console.warn('⚠️ [Mercado Pago] Erro ao checar cobrança ativa #' + ref + ':', extrairErroMP(err));
    }

    return {
      aprovado: null,
      pendente: pendenteEncontrado,
      desatualizadas: [...desatualizadasSet]
    };
  },

  cpfValido,
  formatarExpiracaoBoleto,
  isOrderId,
  isPaymentId,
  normalizarOrdemComoPagamento,
  resolverDadosPagador,
  traduzirStatusCartao
};

module.exports = mercadoPagoService;
