/**
 * Middlewares de Segurança (Zero dependências externas — compatível com Vercel Serverless)
 * - Security Headers (equivalente ao Helmet básico)
 * - Proteção CSRF (Fetch Metadata + Same-Origin + Token sincronizado na sessão)
 * - Rate Limiting em memória com limpeza automática
 */
const crypto = require('crypto');

const IS_PROD = process.env.NODE_ENV === 'production';

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // SAMEORIGIN mantém a prévia em <iframe> do editor "Personalizar Site" (/dashboard/site)
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function extrairHostDeUrl(urlStr) {
  try {
    return new URL(urlStr).host.toLowerCase();
  } catch (_) {
    return null;
  }
}

function csrfProtection(req, res, next) {
  // Garante token CSRF por sessão e expõe para as views
  if (req.session) {
    if (!req.session.csrfToken) {
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    }
    res.locals.csrfToken = req.session.csrfToken;
  } else {
    res.locals.csrfToken = '';
  }

  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  // Webhook público do Mercado Pago usa assinatura HMAC própria (x-signature)
  if (req.path === '/webhook/mercadopago') {
    return next();
  }

  // 1) Fetch Metadata (bloqueia submissões cross-site de navegadores modernos)
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site' && secFetchSite !== 'none') {
    return responderCsrfInvalido(req, res);
  }

  // 2) Validação de Origin / Referer contra o Host da requisição
  const hostEsperado = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const origin = req.headers.origin;
  const referer = req.headers.referer;

  if (origin && hostEsperado) {
    const hostOrigin = extrairHostDeUrl(origin);
    if (!hostOrigin || hostOrigin !== hostEsperado) {
      return responderCsrfInvalido(req, res);
    }
  } else if (referer && hostEsperado) {
    const hostReferer = extrairHostDeUrl(referer);
    if (!hostReferer || hostReferer !== hostEsperado) {
      return responderCsrfInvalido(req, res);
    }
  }

  // 3) Se um token explícito foi enviado (header ou campo _csrf), exige correspondência em tempo constante
  const tokenRecebido = req.headers['x-csrf-token'] || (req.body && req.body._csrf) || null;
  const tokenSessao = req.session?.csrfToken || null;
  if (tokenRecebido && tokenSessao) {
    const a = Buffer.from(String(tokenRecebido), 'utf8');
    const b = Buffer.from(String(tokenSessao), 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return responderCsrfInvalido(req, res);
    }
  }

  return next();
}

function responderCsrfInvalido(req, res) {
  const aceitaJson = (req.headers.accept || '').includes('application/json') || req.xhr;
  if (aceitaJson) {
    return res.status(403).json({ erro: 'Requisição bloqueada por proteção CSRF.' });
  }
  if (req.session) {
    req.session.error = 'Requisição inválida ou sessão expirada. Recarregue a página e tente novamente.';
  }
  return res.status(403).render('error', {
    title: 'Requisição bloqueada',
    message: 'Ação bloqueada por segurança (CSRF). Recarregue a página e tente novamente.',
    error: { status: 403, stack: '' }
  });
}

function criarRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, mensagem = 'Muitas tentativas. Aguarde alguns minutos.', redirectPara = null, responderJson = false } = {}) {
  const registros = new Map();
  let ultimaLimpeza = Date.now();

  return (req, res, next) => {
    const agora = Date.now();
    if (agora - ultimaLimpeza > windowMs) {
      ultimaLimpeza = agora;
      for (const [chave, info] of registros.entries()) {
        if (info.resetEm <= agora) registros.delete(chave);
      }
    }

    const ip = String(req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const chave = `${ip}:${req.baseUrl || ''}${req.path || ''}`;
    let info = registros.get(chave);

    if (!info || info.resetEm <= agora) {
      info = { contagem: 1, resetEm: agora + windowMs };
      registros.set(chave, info);
      return next();
    }

    info.contagem += 1;
    if (info.contagem > max) {
      res.setHeader('Retry-After', String(Math.ceil((info.resetEm - agora) / 1000)));
      if (responderJson || (req.headers.accept || '').includes('application/json')) {
        return res.status(429).json({ erro: mensagem });
      }
      if (req.session) req.session.error = mensagem;
      if (redirectPara) return res.redirect(redirectPara);
      return res.status(429).send(mensagem);
    }

    return next();
  };
}

module.exports = {
  securityHeaders,
  csrfProtection,
  criarRateLimiter,
};
