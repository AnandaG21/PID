const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const Usuario = require('../models/usuario');
const Professor = require('../models/professor');
const Aluno = require('../models/aluno');
const db = require('../utils/db');
const { enviarCodigoRecuperacao } = require('../services/emailService');

const IS_PROD = process.env.NODE_ENV === 'production';

function hashCodigoReset(codigo) {
  return crypto.createHash('sha256').update(String(codigo)).digest('hex');
}

function sanitizarUrlRetorno(url) {
  if (typeof url !== 'string') return '/dashboard';
  const limpo = url.trim();
  if (!limpo.startsWith('/') || limpo.startsWith('//') || limpo.startsWith('/\\')) {
    return '/dashboard';
  }
  return limpo;
}

async function revogarOutrasSessoesDoUsuario(usuarioId, sidAtual = null) {
  try {
    if (sidAtual) {
      await db.query(
        `DELETE FROM user_sessions
         WHERE sid <> $1
           AND (sess::jsonb -> 'usuario' ->> 'id') = $2`,
        [sidAtual, String(usuarioId)]
      );
    } else {
      await db.query(
        `DELETE FROM user_sessions
         WHERE (sess::jsonb -> 'usuario' ->> 'id') = $1`,
        [String(usuarioId)]
      );
    }
  } catch (err) {
    console.warn('Aviso ao revogar sessões antigas:', err.message);
  }
}

const authController = {

  // GET /login — Exibe login
  showLogin: (req, res) => {
    if (req.session?.usuario) return res.redirect('/dashboard');
    res.render('auth/login', { title: 'Login — SEM' });
  },

  // Exibe uma entrada própria para cada área, mantendo a mesma autenticação.
  showLoginPorPerfil: (area) => (req, res) => {
    if (req.session?.usuario) return res.redirect('/dashboard');

    const areas = {
      administrador: {
        titulo: 'Área do Administrador',
        descricao: 'Acesse a gestão acadêmica e financeira da escola.',
        icone: 'bi-shield-lock-fill'
      },
      professor: {
        titulo: 'Área do Professor',
        descricao: 'Acesse suas turmas, diários e avaliações.',
        icone: 'bi-person-workspace'
      },
      aluno: {
        titulo: 'Área do Aluno / Responsável',
        descricao: 'Acesse cursos, horários e mensalidades.',
        icone: 'bi-mortarboard-fill'
      }
    };

    const dados = areas[area];
    if (!dados) return res.redirect('/login');
    return res.render('auth/role-login', { title: `${dados.titulo} — SEM`, area, ...dados });
  },

  // POST /login — Processa login
  login: async (req, res, perfilEsperado = null, redirectErro = '/login') => {
    try {
      const { email, senha } = req.body;
      if (!email || !senha || typeof email !== 'string' || typeof senha !== 'string') {
        req.session.error = 'Informe e-mail e senha.';
        return res.redirect(redirectErro);
      }

      // Busca usuário
      const usuario = await Usuario.findOne({ where: { email: email.toLowerCase().trim() } });
      if (!usuario || !usuario.ativo) {
        req.session.error = 'E-mail ou senha inválidos.';
        return res.redirect(redirectErro);
      }

      let senhaValida = await bcrypt.compare(senha, usuario.senha);
      // Na senha provisória, aceita o CPF digitado com ou sem pontuação.
      if (!senhaValida && usuario.trocar_senha) {
        senhaValida = await bcrypt.compare(senha.replace(/\D/g, ''), usuario.senha);
      }
      if (!senhaValida) {
        req.session.error = 'E-mail ou senha inválidos.';
        return res.redirect(redirectErro);
      }

      const perfilPermitido = Array.isArray(perfilEsperado)
        ? perfilEsperado.includes(usuario.perfil)
        : usuario.perfil === perfilEsperado;
      if (perfilEsperado && !perfilPermitido) {
        req.session.error = 'Esta conta não tem permissão para acessar esta área.';
        return res.redirect(redirectErro);
      }

      // Salva sessão com regeneração contra Session Fixation
      const urlOriginal = req.session.urlOriginal;
      await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));

      req.session.usuario = {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        perfil: usuario.perfil,
        trocar_senha: Boolean(usuario.trocar_senha),
      };

      // Se professor, busca dados do professor
      if (usuario.perfil === 'professor') {
        const prof = await Professor.findOne({ where: { usuario_id: usuario.id } });
        if (prof) req.session.professor_id = prof.id;
      }

      // Se aluno, busca dados do aluno
      if (usuario.perfil === 'aluno') {
        const aluno = await Aluno.findOne({ where: { usuario_id: usuario.id } });
        if (aluno) {
          req.session.aluno_id = aluno.id;
          req.session.usuarioFoto = aluno.foto_url || null;
          req.session.usuario.nome = aluno.nome || usuario.nome;
        }
      }

      if (usuario.trocar_senha) {
        req.session.warning = 'Para sua segurança, defina uma nova senha antes de continuar.';
        return res.redirect('/alterar-senha');
      }

      req.session.success = `Bem-vindo(a), ${usuario.nome}!`;
      return res.redirect(sanitizarUrlRetorno(urlOriginal));

    } catch (err) {
      console.error('Erro no login:', err);
      req.session.error = 'Erro interno. Tente novamente.';
      return res.redirect(redirectErro);
    }
  },

  loginPorPerfil: (perfilEsperado, redirectErro) => (req, res) =>
    authController.login(req, res, perfilEsperado, redirectErro),

  // Primeiro acesso: substitui a senha provisória (CPF) por uma senha pessoal.
  showAlterarSenha: (req, res) => {
    if (!req.session?.usuario) {
      req.session.error = 'Faça login para alterar sua senha.';
      return res.redirect('/aluno');
    }
    return res.render('auth/change-password', {
      title: 'Definir nova senha — SEM',
      error: res.locals.error || null,
      warning: res.locals.warning || null,
    });
  },

  alterarSenha: async (req, res) => {
    try {
      if (!req.session?.usuario) return res.redirect('/aluno');

      const { senha_atual, nova_senha, confirmar_senha } = req.body;
      if (!senha_atual || !nova_senha || !confirmar_senha || typeof nova_senha !== 'string') {
        req.session.error = 'Preencha todos os campos.';
        return res.redirect('/alterar-senha');
      }
      if (nova_senha.length < 6) {
        req.session.error = 'A nova senha deve ter pelo menos 6 caracteres.';
        return res.redirect('/alterar-senha');
      }
      if (nova_senha !== confirmar_senha) {
        req.session.error = 'A confirmação não corresponde à nova senha.';
        return res.redirect('/alterar-senha');
      }

      const usuario = await Usuario.findByPk(req.session.usuario.id);
      let senhaAtualValida = usuario && await bcrypt.compare(senha_atual, usuario.senha);
      if (!senhaAtualValida && usuario?.trocar_senha) {
        senhaAtualValida = await bcrypt.compare(String(senha_atual).replace(/\D/g, ''), usuario.senha);
      }
      if (!senhaAtualValida) {
        req.session.error = 'A senha atual está incorreta.';
        return res.redirect('/alterar-senha');
      }

      await Usuario.update({ senha: await bcrypt.hash(nova_senha, 10), trocar_senha: false }, { where: { id: usuario.id } });

      // Regenera sessão atual e revoga demais sessões do usuário
      const dadosSessao = {
        usuario: { ...req.session.usuario, trocar_senha: false },
        professor_id: req.session.professor_id,
        aluno_id: req.session.aluno_id,
        usuarioFoto: req.session.usuarioFoto,
      };
      await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
      Object.assign(req.session, dadosSessao);
      await revogarOutrasSessoesDoUsuario(usuario.id, req.sessionID);

      req.session.success = 'Senha alterada com sucesso. Seja bem-vindo(a)!';
      return res.redirect('/dashboard');
    } catch (err) {
      console.error('Erro ao alterar senha:', err);
      req.session.error = 'Não foi possível alterar a senha. Tente novamente.';
      return res.redirect('/alterar-senha');
    }
  },

  // ─── TROCAR SENHA (usuário já logado) ───────────────────────────────────────

  showTrocarSenha: (req, res) => {
    if (!req.session?.usuario) {
      req.session.error = 'Faça login para trocar sua senha.';
      return res.redirect('/login');
    }
    return res.render('auth/trocar-senha', {
      title: 'Trocar Senha — SEM',
      usuario: req.session.usuario,
      error: res.locals.error || null,
      success: res.locals.success || null,
    });
  },

  trocarSenha: async (req, res) => {
    try {
      if (!req.session?.usuario) {
        req.session.error = 'Sessão expirada. Faça login novamente.';
        return res.redirect('/login');
      }

      const { senha_atual, nova_senha, confirmar_senha } = req.body;

      if (!senha_atual || !nova_senha || !confirmar_senha || typeof nova_senha !== 'string') {
        req.session.error = 'Preencha todos os campos.';
        return res.redirect('/trocar-senha');
      }
      if (nova_senha.length < 6) {
        req.session.error = 'A nova senha deve ter pelo menos 6 caracteres.';
        return res.redirect('/trocar-senha');
      }
      if (nova_senha !== confirmar_senha) {
        req.session.error = 'A confirmação não corresponde à nova senha.';
        return res.redirect('/trocar-senha');
      }

      const usuario = await Usuario.findByPk(req.session.usuario.id);
      if (!usuario) {
        req.session.error = 'Usuário não encontrado.';
        return res.redirect('/trocar-senha');
      }

      const senhaAtualValida = await bcrypt.compare(senha_atual, usuario.senha);
      if (!senhaAtualValida) {
        req.session.error = 'A senha atual está incorreta.';
        return res.redirect('/trocar-senha');
      }

      await Usuario.update(
        { senha: await bcrypt.hash(nova_senha, 10), trocar_senha: false },
        { where: { id: usuario.id } }
      );

      const dadosSessao = {
        usuario: { ...req.session.usuario, trocar_senha: false },
        professor_id: req.session.professor_id,
        aluno_id: req.session.aluno_id,
        usuarioFoto: req.session.usuarioFoto,
      };
      await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
      Object.assign(req.session, dadosSessao);
      await revogarOutrasSessoesDoUsuario(usuario.id, req.sessionID);

      req.session.success = 'Senha alterada com sucesso!';
      return res.redirect('/trocar-senha');
    } catch (err) {
      console.error('Erro ao trocar senha:', err);
      req.session.error = 'Não foi possível alterar a senha. Tente novamente.';
      return res.redirect('/trocar-senha');
    }
  },

  // ─── RECUPERAÇÃO DE SENHA (código por e-mail) ──────────────────────────────

  showEsqueciSenha: (req, res) => {
    if (req.session?.usuario) return res.redirect('/dashboard');
    return res.render('auth/esqueci-senha', {
      title: 'Recuperar Senha — SEM',
      error: res.locals.error || null,
      success: res.locals.success || null,
    });
  },

  processarEsqueciSenha: async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      if (!email) {
        req.session.error = 'Informe seu e-mail.';
        return res.redirect('/esqueci-senha');
      }

      const usuario = await Usuario.findOne({ where: { email } });

      if (!usuario || !usuario.ativo) {
        req.session.success = 'Se este e-mail estiver cadastrado, o código de recuperação foi enviado.';
        return res.redirect(`/verificar-codigo?email=${encodeURIComponent(email)}`);
      }

      // Gera código seguro via CSPRNG e armazena apenas o hash SHA-256 no banco
      const codigo = crypto.randomInt(100000, 1000000).toString();
      const codigoHash = hashCodigoReset(codigo);
      const expira = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos

      await db.query(
        'UPDATE usuarios SET reset_token = $1, reset_token_expira = $2 WHERE id = $3',
        [codigoHash, expira, usuario.id]
      );

      // Zera contador de tentativas e autorização anterior da sessão
      req.session.reset_tentativas = 0;
      delete req.session.reset_autorizado;

      try {
        await enviarCodigoRecuperacao(usuario.email, usuario.nome, codigo);
        req.session.success = 'Se este e-mail estiver cadastrado, o código de recuperação foi enviado. Verifique sua caixa de entrada e spam.';
        return req.session.save(() => res.redirect(`/verificar-codigo?email=${encodeURIComponent(usuario.email)}`));
      } catch (emailErr) {
        console.error('Erro ao enviar e-mail com código:', emailErr.message);
        if (!IS_PROD) {
          // Apenas em ambiente local de desenvolvimento (nunca em produção e nunca na URL)
          req.session.codigoDev = codigo;
          req.session.success = 'Ambiente local sem SMTP: código exibido abaixo para teste.';
          return req.session.save(() => res.redirect(`/verificar-codigo?email=${encodeURIComponent(usuario.email)}`));
        }
        await db.query('UPDATE usuarios SET reset_token = NULL, reset_token_expira = NULL WHERE id = $1', [usuario.id]);
        req.session.error = 'Não foi possível enviar o e-mail de recuperação no momento. Tente novamente ou contate a secretaria.';
        return req.session.save(() => res.redirect('/esqueci-senha'));
      }
    } catch (err) {
      console.error('Erro ao processar esqueci-senha:', err);
      req.session.error = 'Erro interno. Tente novamente.';
      return res.redirect('/esqueci-senha');
    }
  },

  showVerificarCodigo: (req, res) => {
    if (req.session?.usuario) return res.redirect('/dashboard');
    const email = String(req.query.email || '').trim().toLowerCase();

    if (!email) {
      return res.redirect('/esqueci-senha');
    }

    // Nunca lê código da query string (previne XSS refletido e vazamento de OTP)
    const codigoDev = !IS_PROD && req.session.codigoDev ? String(req.session.codigoDev).replace(/\D/g, '').slice(0, 6) : null;
    delete req.session.codigoDev;

    return res.render('auth/verificar-codigo', {
      title: 'Verificar Código — SEM',
      email,
      codigoDev,
      error: res.locals.error || null,
      success: res.locals.success || null,
    });
  },

  processarVerificarCodigo: async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const codigo = String(req.body.codigo || '').trim().replace(/\D/g, '');

      if (!email) {
        req.session.error = 'E-mail não informado.';
        return res.redirect('/esqueci-senha');
      }

      if (!codigo || codigo.length !== 6) {
        req.session.error = 'Digite o código de 6 dígitos.';
        return res.redirect(`/verificar-codigo?email=${encodeURIComponent(email)}`);
      }

      const tentativas = Number(req.session.reset_tentativas || 0);
      if (tentativas >= 5) {
        await db.query(
          'UPDATE usuarios SET reset_token = NULL, reset_token_expira = NULL WHERE LOWER(email) = $1',
          [email]
        );
        req.session.reset_tentativas = 0;
        req.session.error = 'Limite de tentativas excedido. Solicite um novo código.';
        return res.redirect('/esqueci-senha');
      }

      const codigoHash = hashCodigoReset(codigo);
      const [rows] = await db.query(
        'SELECT id, nome, email FROM usuarios WHERE LOWER(email) = $1 AND reset_token = $2 AND reset_token_expira > NOW() AND ativo = true LIMIT 1',
        [email, codigoHash]
      );

      if (!rows.length) {
        // Se a própria sessão acabou de validar o código (ex.: duplo clique no botão), avança direto
        const autorizacaoAtual = req.session.reset_autorizado;
        if (autorizacaoAtual && String(autorizacaoAtual.email || '').toLowerCase() === email && autorizacaoAtual.expiraEm > Date.now()) {
          return req.session.save(() => res.redirect('/redefinir-senha'));
        }
        req.session.reset_tentativas = tentativas + 1;
        req.session.error = 'Código incorreto ou expirado. Confira se você usou o código do e-mail mais recente ou solicite um novo.';
        return req.session.save(() => res.redirect(`/verificar-codigo?email=${encodeURIComponent(email)}`));
      }

      const usuario = rows[0];
      req.session.reset_tentativas = 0;

      // Autoriza a redefinição de senha exclusivamente via sessão por 15 minutos
      req.session.reset_autorizado = {
        usuarioId: usuario.id,
        email: usuario.email,
        expiraEm: Date.now() + 15 * 60 * 1000,
      };

      // Invalida o código após uso único
      await db.query(
        'UPDATE usuarios SET reset_token = NULL, reset_token_expira = NULL WHERE id = $1',
        [usuario.id]
      );

      return req.session.save(() => res.redirect('/redefinir-senha'));
    } catch (err) {
      console.error('Erro ao verificar código:', err);
      req.session.error = 'Erro interno ao validar código. Tente novamente.';
      return res.redirect('/esqueci-senha');
    }
  },

  reenviarCodigo: async (req, res) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      if (!email) {
        req.session.error = 'Informe seu e-mail.';
        return res.redirect('/esqueci-senha');
      }

      const usuario = await Usuario.findOne({ where: { email } });

      if (usuario && usuario.ativo) {
        const codigo = crypto.randomInt(100000, 1000000).toString();
        const codigoHash = hashCodigoReset(codigo);
        const expira = new Date(Date.now() + 15 * 60 * 1000);

        await db.query(
          'UPDATE usuarios SET reset_token = $1, reset_token_expira = $2 WHERE id = $3',
          [codigoHash, expira, usuario.id]
        );
        req.session.reset_tentativas = 0;
        delete req.session.reset_autorizado;

        try {
          await enviarCodigoRecuperacao(usuario.email, usuario.nome, codigo);
          req.session.success = 'Um novo código foi enviado! Use apenas o código do e-mail mais recente.';
          return req.session.save(() => res.redirect(`/verificar-codigo?email=${encodeURIComponent(email)}`));
        } catch (emailErr) {
          console.error('Erro ao reenviar código:', emailErr.message);
          if (!IS_PROD) {
            req.session.codigoDev = codigo;
            req.session.success = 'Novo código gerado no ambiente local de teste.';
            return req.session.save(() => res.redirect(`/verificar-codigo?email=${encodeURIComponent(email)}`));
          }
          await db.query('UPDATE usuarios SET reset_token = NULL, reset_token_expira = NULL WHERE id = $1', [usuario.id]);
          req.session.error = 'Não foi possível reenviar o código no momento. Tente novamente mais tarde.';
          return req.session.save(() => res.redirect('/esqueci-senha'));
        }
      } else {
        req.session.success = 'Se o e-mail estiver cadastrado, um novo código foi enviado.';
        return res.redirect(`/verificar-codigo?email=${encodeURIComponent(email)}`);
      }
    } catch (err) {
      console.error('Erro ao reenviar código:', err);
      req.session.error = 'Não foi possível reenviar o código. Tente novamente.';
      return res.redirect('/esqueci-senha');
    }
  },

  showRedefinirSenha: async (req, res) => {
    const autorizacao = req.session.reset_autorizado;
    if (autorizacao && autorizacao.expiraEm > Date.now()) {
      return res.render('auth/redefinir-senha', {
        title: 'Redefinir Senha — SEM',
        token: null,
        email: autorizacao.email,
        error: res.locals.error || null,
      });
    }

    req.session.error = 'Sessão expirada ou acesso inválido. Solicite um novo código.';
    return res.redirect('/esqueci-senha');
  },

  processarRedefinirSenha: async (req, res) => {
    try {
      const { nova_senha, confirmar_senha } = req.body;
      const autorizacao = req.session.reset_autorizado;

      if (!autorizacao || autorizacao.expiraEm <= Date.now()) {
        req.session.error = 'Sessão de redefinição expirada. Por favor, solicite um novo código.';
        return res.redirect('/esqueci-senha');
      }

      if (!nova_senha || typeof nova_senha !== 'string' || nova_senha.length < 6) {
        req.session.error = 'A senha deve ter pelo menos 6 caracteres.';
        return res.redirect('/redefinir-senha');
      }

      if (nova_senha !== confirmar_senha) {
        req.session.error = 'A confirmação não corresponde à nova senha.';
        return res.redirect('/redefinir-senha');
      }

      const hash = await bcrypt.hash(nova_senha, 10);
      await db.query(
        'UPDATE usuarios SET senha = $1, reset_token = NULL, reset_token_expira = NULL, trocar_senha = false WHERE id = $2',
        [hash, autorizacao.usuarioId]
      );

      // Revoga todas as sessões antigas do usuário
      await revogarOutrasSessoesDoUsuario(autorizacao.usuarioId);
      delete req.session.reset_autorizado;

      req.session.success = 'Senha redefinida com sucesso! Faça login com sua nova senha.';
      return res.redirect('/login');
    } catch (err) {
      console.error('Erro ao redefinir senha:', err);
      req.session.error = 'Erro interno. Tente novamente.';
      return res.redirect('/redefinir-senha');
    }
  },

  // POST /logout — Encerra sessão e limpa cookie
  logout: (req, res) => {
    req.session.destroy(() => {
      res.clearCookie('connect.sid');
      res.redirect('/');
    });
  }
};

module.exports = authController;
