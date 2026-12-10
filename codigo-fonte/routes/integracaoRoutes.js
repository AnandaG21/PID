const express = require('express');
const router = express.Router();
const integracaoController = require('../controllers/integracaoController');
const { apenasSuperAdmin, acessoIntegracoes } = require('../middleware/authMiddleware');

router.get('/', acessoIntegracoes, integracaoController.index);
router.post('/permissao', apenasSuperAdmin, integracaoController.alternarPermissaoAdmin);

router.post('/email', acessoIntegracoes, integracaoController.salvarEmail);
router.post('/email/restaurar', acessoIntegracoes, integracaoController.restaurarEmail);
router.post('/email/testar', acessoIntegracoes, integracaoController.testarEmail);

router.post('/mercadopago', acessoIntegracoes, integracaoController.salvarMercadoPago);
router.post('/mercadopago/restaurar', acessoIntegracoes, integracaoController.restaurarMercadoPago);
router.post('/mercadopago/testar', acessoIntegracoes, integracaoController.testarMercadoPago);

module.exports = router;
