const express = require("express");
const router = express.Router();
const c = require("../controllers/boletoController");
const { adminAlunoOuResponsavel } = require("../middleware/authMiddleware");
router.get("/", adminAlunoOuResponsavel, c.listar);
router.post("/gerar/:mensalidadeId", adminAlunoOuResponsavel, c.gerar);
router.get("/:id", adminAlunoOuResponsavel, c.visualizar);
module.exports = router;
