const express = require("express");
const router = express.Router();
const c = require("../controllers/matriculaController");
const uploadAlunoFoto = require('../middleware/uploadAlunoFoto');
const { apenasAdmin } = require("../middleware/authMiddleware");
router.use(apenasAdmin);
router.get("/", apenasAdmin, c.listar);
router.get("/nova", apenasAdmin, c.novo);
router.post("/", apenasAdmin, uploadAlunoFoto.uploadFotoMiddleware(() => '/matriculas/nova'), c.criar);
// Busca aluno por CPF (AJAX)
router.get("/buscar-cpf", apenasAdmin, c.buscarPorCpf);
// Adicionar novo curso a aluno já cadastrado
router.get("/adicionar-curso", apenasAdmin, c.novaParaAlunoExistente);
router.post("/adicionar-curso", apenasAdmin, c.criarParaAlunoExistente);
// API de turmas por curso
router.get("/turmas/:cursoId", c.turmasPorCurso);
router.get("/:id", apenasAdmin, c.visualizar);
router.put("/:id/cancelar", apenasAdmin, c.cancelar);
module.exports = router;
