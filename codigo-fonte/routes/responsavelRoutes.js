const express = require('express');
const router = express.Router();
const controller = require('../controllers/responsavelController');
const { apenasAdmin } = require('../middleware/authMiddleware');

router.get('/', apenasAdmin, controller.listar);
router.post('/vinculos', apenasAdmin, controller.vincular);
router.post('/vinculos/:responsavelId/:alunoId/excluir', apenasAdmin, controller.desvincular);

module.exports = router;
