const express = require("express");
const router = express.Router();
const c = require("../controllers/horarioController");
const { apenasAdmin, adminOuProfessor } = require("../middleware/authMiddleware");
router.get("/", adminOuProfessor, c.listar);
router.get("/novo", apenasAdmin, c.novo);
router.post("/", apenasAdmin, c.criar);
router.delete("/:id", apenasAdmin, c.excluir);
module.exports = router;
