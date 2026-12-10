const Curso = require('../models/curso');

const cursoController = {
  listar: async (req, res) => {
    try {
      const { status } = req.query;
      const options = status ? { where: { status } } : {};
      const cursos = await Curso.findAll(options);
      res.render('cursos/index', { title: 'Cursos e Modalidades', cursos, statusFiltro: status||'' });
    } catch (err) {
      req.session.error = 'Erro ao listar cursos.';
      res.redirect('/dashboard');
    }
  },
  novo: (req, res) => res.render('cursos/form', { title: 'Novo Curso', curso: null }),
  criar: async (req, res) => {
    try {
      await Curso.create(req.body);
      req.session.success = 'Curso cadastrado com sucesso!';
      res.redirect('/cursos');
    } catch (err) {
      req.session.error = 'Erro ao cadastrar curso: ' + err.message;
      res.redirect('/cursos/novo');
    }
  },
  editar: async (req, res) => {
    try {
      const curso = await Curso.findByPk(req.params.id);
      if (!curso) { req.session.error = 'Curso não encontrado.'; return res.redirect('/cursos'); }
      res.render('cursos/form', { title: 'Editar Curso', curso });
    } catch (err) { req.session.error = 'Erro.'; res.redirect('/cursos'); }
  },
  atualizar: async (req, res) => {
    try {
      await Curso.update(req.body, { where: { id: req.params.id } });
      req.session.success = 'Curso atualizado!';
      res.redirect('/cursos');
    } catch (err) {
      req.session.error = 'Erro ao atualizar: ' + err.message;
      res.redirect('/cursos/' + req.params.id + '/editar');
    }
  },
  toggleStatus: async (req, res) => {
    try {
      const curso = await Curso.findByPk(req.params.id);
      if (!curso) { req.session.error = 'Não encontrado.'; return res.redirect('/cursos'); }
      await Curso.update({ status: curso.status === 'ativo' ? 'inativo' : 'ativo' }, { where: { id: req.params.id } });
      req.session.success = 'Status alterado.';
      res.redirect('/cursos');
    } catch (err) { req.session.error = 'Erro.'; res.redirect('/cursos'); }
  },
  excluir: async (req, res) => {
    try {
      const cursoId = req.params.id;
      // Verificar se há turmas com este curso
      const Turma = require('../models/turma');
      const turmasComCurso = await Turma.count({ where: { curso_id: cursoId } });
      if (turmasComCurso > 0) {
        req.session.error = `Não é possível excluir este curso porque existem ${turmasComCurso} turma(s) vinculada(s) a ele. Exclua ou altere as turmas primeiro.`;
        return res.redirect('/cursos');
      }

      // Remover vínculos com professores
      const db = require('../utils/db');
      await db.query('DELETE FROM professor_cursos WHERE curso_id = $1', [cursoId]);

      // Excluir o curso
      await Curso.destroy({ where: { id: cursoId } });
      req.session.success = 'Curso excluído com sucesso!';
      res.redirect('/cursos');
    } catch (err) {
      console.error('Erro ao excluir curso:', err);
      req.session.error = 'Erro ao excluir curso: ' + err.message;
      res.redirect('/cursos');
    }
  }
};
module.exports = cursoController;
