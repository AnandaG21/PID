const db = require('../utils/db');
const Usuario = require('../models/usuario');
const Aluno = require('../models/aluno');

const responsavelController = {
  listar: async (req, res) => {
    try {
      const responsaveis = await Usuario.findAll({ where: { perfil: 'responsavel' } });
      const alunos = await Aluno.findAll({ where: { status: 'ativo' } });
      const [vinculos] = await db.query(`
        SELECT ra.responsavel_id, ra.aluno_id, u.nome AS responsavel_nome, u.email AS responsavel_email,
               a.nome AS aluno_nome, a.ra AS aluno_ra
        FROM responsavel_alunos ra
        JOIN usuarios u ON u.id = ra.responsavel_id
        JOIN alunos a ON a.id = ra.aluno_id
        ORDER BY u.nome, a.nome
      `);
      res.render('responsaveis/index', { title: 'Responsáveis', responsaveis, alunos, vinculos });
    } catch (err) {
      req.session.error = 'Erro ao carregar responsáveis.';
      res.redirect('/dashboard');
    }
  },

  vincular: async (req, res) => {
    try {
      const { responsavel_id, aluno_id } = req.body;
      const responsavel = await Usuario.findByPk(responsavel_id);
      if (!responsavel || responsavel.perfil !== 'responsavel') {
        req.session.error = 'Selecione uma conta com perfil Responsável.';
        return res.redirect('/responsaveis');
      }
      await db.query(
        'INSERT INTO responsavel_alunos (responsavel_id, aluno_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [responsavel_id, aluno_id]
      );
      req.session.success = 'Aluno vinculado ao responsável.';
      res.redirect('/responsaveis');
    } catch (err) {
      req.session.error = 'Erro ao criar vínculo.';
      res.redirect('/responsaveis');
    }
  },

  desvincular: async (req, res) => {
    try {
      await db.query('DELETE FROM responsavel_alunos WHERE responsavel_id = $1 AND aluno_id = $2', [req.params.responsavelId, req.params.alunoId]);
      req.session.success = 'Vínculo removido.';
    } catch (err) {
      req.session.error = 'Erro ao remover vínculo.';
    }
    res.redirect('/responsaveis');
  }
};

module.exports = responsavelController;
