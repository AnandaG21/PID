const express = require("express");
const router = express.Router();
const c = require("../controllers/alunoController");
const uploadAlunoFoto = require('../middleware/uploadAlunoFoto');
const { apenasAdmin } = require("../middleware/authMiddleware");
router.use(apenasAdmin);
router.get("/", c.listar);
// O aluno é cadastrado durante a matrícula. Mantém URLs antigas sem abrir
// um segundo fluxo de cadastro.
router.get("/novo", apenasAdmin, (req, res) => res.redirect('/matriculas/nova'));
router.post("/", apenasAdmin, (req, res) => res.redirect('/matriculas/nova'));
router.get("/:id", c.visualizar);
router.get("/:id/editar", apenasAdmin, c.editar);
router.put("/:id", apenasAdmin, uploadAlunoFoto.uploadFotoMiddleware(req => `/alunos/${parseInt(req.params.id, 10) || ''}/editar`), c.atualizar);
router.put("/:id/status", apenasAdmin, c.toggleStatus);
module.exports = router;
