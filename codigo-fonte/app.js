require('dotenv').config();
const express = require('express');
const session = require('express-session');
const methodOverride = require('method-override');
const path = require('path');
const db = require('./utils/db');
const authMiddleware = require('./middleware/authMiddleware');
const { securityHeaders, csrfProtection, criarRateLimiter } = require('./middleware/securityMiddleware');
const PgSession = require('connect-pg-simple')(session);

// Importações de rotas
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const SiteConfig = require('./models/siteConfig');
const IntegracaoConfig = require('./models/integracaoConfig');
const usuarioRoutes = require('./routes/usuarioRoutes');
const integracaoRoutes = require('./routes/integracaoRoutes');
const alunoRoutes = require('./routes/alunoRoutes');
const professorRoutes = require('./routes/professorRoutes');
const cursoRoutes = require('./routes/cursoRoutes');
const turmaRoutes = require('./routes/turmaRoutes');
const matriculaRoutes = require('./routes/matriculaRoutes');
const horarioRoutes = require('./routes/horarioRoutes');
const diarioRoutes = require('./routes/diarioRoutes');
const avaliacaoRoutes = require('./routes/avaliacaoRoutes');
const mensalidadeRoutes = require('./routes/mensalidadeRoutes');
const boletoRoutes = require('./routes/boletoRoutes');
const relatorioRoutes = require('./routes/relatorioRoutes');
const responsavelRoutes = require('./routes/responsavelRoutes');
const siteRoutes = require('./routes/siteRoutes');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);
const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret) {
  throw new Error('SESSION_SECRET precisa ser definida no arquivo .env.');
}

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middleware essencial
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride('_method'));
app.use(express.static(path.join(__dirname, 'public')));

// Webhook oficial Mercado Pago (antes da sessão e de SiteConfig para evitar queries extras)
const webhookRateLimit = criarRateLimiter({ windowMs: 60 * 1000, max: 120, mensagem: 'Muitas notificações.', responderJson: true });
app.post('/webhook/mercadopago', webhookRateLimit, async (req, res, next) => {
  try { await IntegracaoConfig.carregar(); } catch (_) {}
  next();
}, require('./controllers/mensalidadeController').webhookMp);

// Sessão
app.use(session({
  store: new PgSession({ pool: db.pool, tableName: 'user_sessions', createTableIfMissing: true }),
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000 // 24h
  }
}));

// Proteção CSRF (Fetch Metadata + Same-Origin + Token sincronizado)
app.use(csrfProtection);

// Middleware de interface (flash + user locals)
app.use(authMiddleware.personalizarInterface);

// Helpers globais nas views
app.use((req, res, next) => {
  res.locals.formatarData = (data) => {
    if (!data) return '—';
    if (typeof data === 'string') {
      const m = data.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    }
    const d = data instanceof Date ? data : new Date(data);
    if (Number.isNaN(d.getTime())) return '—';
    if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0) {
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    }
    if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
      return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    }
    return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  };
  res.locals.hojeISOBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  res.locals.formatarDataISO = (data) => {
    if (!data) return '';
    if (typeof data === 'string') {
      const m = data.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    }
    const d = data instanceof Date ? data : new Date(data);
    if (Number.isNaN(d.getTime())) return '';
    if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  };
  res.locals.formatarMoeda = (valor) => {
    if (valor === null || valor === undefined) return 'R$ 0,00';
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor);
  };
  res.locals.mesesNomes = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

  // Nome curto (primeiro + último) e foto do usuário logado para o navbar
  if (req.session && req.session.usuario) {
    const partes = (req.session.usuario.nome || '').trim().split(' ').filter(Boolean);
    res.locals.usuarioNome = partes.length > 1
      ? partes[0] + ' ' + partes[partes.length - 1]
      : partes[0] || '';
    res.locals.usuarioPerfil = req.session.usuario.perfil || '';
    res.locals.usuarioFoto = req.session.usuarioFoto || null;
  } else {
    res.locals.usuarioNome = '';
    res.locals.usuarioPerfil = '';
    res.locals.usuarioFoto = null;
  }

  next();
});

// ============================================================
// ROTAS
// ============================================================
// Portal público da Escola de Música (injeta configurações do site)
app.use(async (req, res, next) => {
  try {
    res.locals.site = await SiteConfig.getAll();
  } catch (e) {
    res.locals.site = {};
  }
  next();
});
app.use('/', siteRoutes);

// Acesso ao sistema acadêmico
app.use('/', authRoutes);
app.use('/dashboard', authMiddleware.verificarAutenticacao, dashboardRoutes);
app.use('/usuarios', authMiddleware.verificarAutenticacao, usuarioRoutes);
app.use('/integracoes', authMiddleware.verificarAutenticacao, integracaoRoutes);
app.use('/alunos', authMiddleware.verificarAutenticacao, alunoRoutes);
app.use('/professores', authMiddleware.verificarAutenticacao, professorRoutes);
app.use('/cursos', authMiddleware.verificarAutenticacao, cursoRoutes);
app.use('/turmas', authMiddleware.verificarAutenticacao, turmaRoutes);
app.use('/matriculas', authMiddleware.verificarAutenticacao, matriculaRoutes);
app.use('/horarios', authMiddleware.verificarAutenticacao, horarioRoutes);
app.use('/diario', authMiddleware.verificarAutenticacao, diarioRoutes);
app.use('/desempenho', authMiddleware.verificarAutenticacao, avaliacaoRoutes);
app.use('/mensalidades', authMiddleware.verificarAutenticacao, mensalidadeRoutes);
app.use('/boletos', authMiddleware.verificarAutenticacao, boletoRoutes);
app.use('/relatorios', authMiddleware.verificarAutenticacao, relatorioRoutes);
app.use('/responsaveis', authMiddleware.verificarAutenticacao, responsavelRoutes);

// 404
app.use((req, res) => {
  res.status(404).render('error', {
    title: '404 — Página não encontrada',
    message: 'A página que você está procurando não existe.',
    error: { status: 404, stack: '' }
  });
});

// Erro interno
app.use((err, req, res, next) => {
  console.error('Erro interno:', err.stack);
  res.status(500).render('error', {
    title: 'Erro interno',
    message: 'Ocorreu um erro inesperado. Tente novamente.',
    error: { status: 500, stack: process.env.NODE_ENV === 'development' ? err.stack : '' }
  });
});

// ============================================================
// INICIALIZAÇÃO
// ============================================================
const PORT = process.env.PORT || 3005;

async function start() {
  const conectado = await db.testConnection();
  if (!conectado) {
    console.error('❌ Falha na conexão com o banco de dados. Verifique o .env e tente novamente.');
    if (require.main === module) process.exit(1);
  }

  // Garante tabela e valores padrão de configuração do site e integrações
  await SiteConfig.init();
  await IntegracaoConfig.carregar(true);
  
  if (require.main === module) {
    app.listen(PORT, () => {
      console.log(`\nSistema Escola Musical`);
      console.log(`   Servidor rodando em: http://localhost:${PORT}`);
      console.log(`   Ambiente: ${process.env.NODE_ENV || 'development'}\n`);
    });
  }
}

start().catch((err) => {
  console.error('Erro na inicialização (não-fatal):', err.message);
});

module.exports = app;
