const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middleware/authMiddleware');
const { criarRateLimiter } = require('../middleware/securityMiddleware');

const rateLimitLogin = criarRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  mensagem: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.',
  redirectPara: '/login'
});

const rateLimitRecuperacao = criarRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  mensagem: 'Muitas solicitações de recuperação. Aguarde alguns minutos e tente novamente.',
  redirectPara: '/esqueci-senha'
});

router.get('/login', authController.showLogin);
router.post('/login', rateLimitLogin, (req, res) => authController.login(req, res));

router.get('/administrador', authController.showLoginPorPerfil('administrador'));
router.post('/administrador', rateLimitLogin, authController.loginPorPerfil(['super_admin', 'admin'], '/administrador'));
router.get('/professor', authController.showLoginPorPerfil('professor'));
router.post('/professor', rateLimitLogin, authController.loginPorPerfil('professor', '/professor'));
router.get('/aluno', authController.showLoginPorPerfil('aluno'));
router.post('/aluno', rateLimitLogin, authController.loginPorPerfil(['aluno', 'responsavel'], '/aluno'));

// Primeiro acesso / senha provisória
router.get('/alterar-senha', authController.showAlterarSenha);
router.post('/alterar-senha', rateLimitLogin, authController.alterarSenha);

// Troca voluntária de senha (usuário logado)
router.get('/trocar-senha', authMiddleware.verificarAutenticacao, authController.showTrocarSenha);
router.post('/trocar-senha', authMiddleware.verificarAutenticacao, rateLimitLogin, authController.trocarSenha);

// Recuperação de senha (esqueci minha senha com código por e-mail)
router.get('/esqueci-senha', authController.showEsqueciSenha);
router.post('/esqueci-senha', rateLimitRecuperacao, authController.processarEsqueciSenha);
router.get('/verificar-codigo', authController.showVerificarCodigo);
router.post('/verificar-codigo', rateLimitRecuperacao, authController.processarVerificarCodigo);
router.post('/reenviar-codigo', rateLimitRecuperacao, authController.reenviarCodigo);
router.get('/redefinir-senha', authController.showRedefinirSenha);
router.post('/redefinir-senha', rateLimitRecuperacao, authController.processarRedefinirSenha);

// Compatibilidade com endereços antigos
router.get(['/diretor', '/sec'], (req, res) => res.redirect('/administrador'));
router.post('/logout', authController.logout);

module.exports = router;
