const express = require("express");
const router = express.Router();
const c = require("../controllers/mensalidadeController");
const { apenasAdmin, adminAlunoOuResponsavel } = require("../middleware/authMiddleware");

// Listagem e geração
router.get("/", adminAlunoOuResponsavel, c.listar);
router.post("/gerar", apenasAdmin, c.gerar);

// Visualizar detalhes, recibo PDF e edição
router.get("/:id", adminAlunoOuResponsavel, c.visualizar);
router.get("/:id/recibo", adminAlunoOuResponsavel, c.recibo);
router.get("/:id/editar", apenasAdmin, c.editar);
router.put("/:id", apenasAdmin, c.atualizar);

// ─── Fluxo Digital: Pix / Boleto / Cartão / Mercado Pago ───
router.get("/:id/pagar", adminAlunoOuResponsavel, c.formPagar);
router.get("/:id/pix", adminAlunoOuResponsavel, c.formPix);
router.post("/:id/pix", adminAlunoOuResponsavel, c.gerarPix);
router.get("/:id/checkout-pro", adminAlunoOuResponsavel, c.checkoutPro);
router.get("/:id/retorno-mp", adminAlunoOuResponsavel, c.retornoMp);
router.get("/:id/verificar-status", adminAlunoOuResponsavel, c.verificarStatus);
router.get("/:id/cartao", adminAlunoOuResponsavel, c.formCartao);
router.post("/:id/cartao", adminAlunoOuResponsavel, c.processarCartao);
router.post("/:id/confirmar", adminAlunoOuResponsavel, c.confirmarPagamento);

// ─── Fluxo Físico: Dinheiro → Baixa Manual (somente admin) ───────────────
router.get("/:id/baixa-manual", apenasAdmin, c.formBaixaManual);
router.post("/:id/baixa-manual", apenasAdmin, c.baixaManual);

module.exports = router;
