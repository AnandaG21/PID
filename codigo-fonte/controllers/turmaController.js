const Turma = require('../models/turma');
const Curso = require('../models/curso');
const Professor = require('../models/professor');
const db = require('../utils/db');

const turmaController = {
  listar: async (req, res) => {
    try {
      const { status, curso_id } = req.query;
      const conds = [];
      const params = [];
      if (status === 'ativa' || status === 'inativa') {
        params.push(status);
        conds.push(`t.status = $${params.length}`);
      }
      const cursoIdNum = curso_id ? parseInt(curso_id, 10) : null;
      if (Number.isInteger(cursoIdNum) && cursoIdNum > 0) {
        params.push(cursoIdNum);
        conds.push(`t.curso_id = $${params.length}`);
      }
      const whereSql = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
      const [turmas] = await db.query(`
        SELECT t.*, c.nome as curso_nome, c.valor as curso_valor, p.nome as professor_nome,
               COUNT(m.id) FILTER (WHERE m.status = 'ativa')::int as total_alunos
        FROM turmas t
        LEFT JOIN cursos c ON t.curso_id = c.id
        LEFT JOIN professores p ON t.professor_id = p.id
        LEFT JOIN matriculas m ON m.turma_id = t.id
        ${whereSql}
        GROUP BY t.id, c.nome, c.valor, p.nome
        ORDER BY t.nome
      `, params);

      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      res.render('turmas/index', {
        title: 'Turmas',
        turmas,
        cursos,
        statusFiltro: status || '',
        cursoFiltro: Number.isInteger(cursoIdNum) ? String(cursoIdNum) : ''
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao listar turmas.';
      res.redirect('/dashboard');
    }
  },

  novo: async (req, res) => {
    try {
      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      const professores = await Professor.findAll({ where: { status: 'ativo' } });
      res.render('turmas/form', { title: 'Nova Turma', turma: null, cursos, professores });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar formulário de turma.';
      res.redirect('/turmas');
    }
  },

  criar: async (req, res) => {
    try {
      const dados = { ...req.body };
      const curso = await Curso.findByPk(dados.curso_id);
      const cursoNome = curso ? curso.nome : 'Turma';
      dados.nome = dados.nivel ? `${cursoNome} ${dados.nivel}` : cursoNome;

      await Turma.create(dados);

      if (dados.professor_id && dados.curso_id) {
        await db.query(
          'INSERT INTO professor_cursos (professor_id, curso_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [dados.professor_id, dados.curso_id]
        );
      }

      req.session.success = 'Turma criada com sucesso!';
      res.redirect('/turmas');
    } catch (err) {
      console.error(err);
      req.session.error = 'Não foi possível criar a turma. Verifique os dados informados.';
      res.redirect('/turmas/nova');
    }
  },

  visualizar: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Turma inválida.';
        return res.redirect('/turmas');
      }
      const turma = await Turma.findByPk(id);
      if (!turma) { req.session.error = 'Turma não encontrada.'; return res.redirect('/turmas'); }
      if (req.session.usuario.perfil === 'professor' && Number(turma.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }
      const alunos = await Turma.getAlunos(turma.id);
      const totalAlunos = alunos.length;
      const vagas = Math.max(0, (turma.capacidade_maxima || 0) - totalAlunos);
      res.render('turmas/show', { title: turma.nome, turma, alunos, totalAlunos, vagas });
    } catch (err) {
      req.session.error = 'Erro ao carregar turma.';
      res.redirect('/turmas');
    }
  },

  editar: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Turma inválida.';
        return res.redirect('/turmas');
      }
      const turma = await Turma.findByPk(id);
      if (!turma) { req.session.error = 'Turma não encontrada.'; return res.redirect('/turmas'); }
      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      const professores = await Professor.findAll({ where: { status: 'ativo' } });
      res.render('turmas/form', { title: 'Editar Turma', turma, cursos, professores });
    } catch (err) {
      req.session.error = 'Erro ao carregar turma.';
      res.redirect('/turmas');
    }
  },

  atualizar: async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      req.session.error = 'Turma inválida.';
      return res.redirect('/turmas');
    }
    try {
      const dados = { ...req.body };
      if (dados.curso_id) {
        const curso = await Curso.findByPk(dados.curso_id);
        const cursoNome = curso ? curso.nome : 'Turma';
        dados.nome = dados.nivel ? `${cursoNome} ${dados.nivel}` : cursoNome;
      }
      await Turma.update(dados, { where: { id } });

      const turmaAtualizada = await Turma.findByPk(id);
      if (turmaAtualizada && turmaAtualizada.professor_id && turmaAtualizada.curso_id) {
        await db.query(
          'INSERT INTO professor_cursos (professor_id, curso_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [turmaAtualizada.professor_id, turmaAtualizada.curso_id]
        );
      }

      req.session.success = 'Turma atualizada!';
      res.redirect('/turmas/' + id);
    } catch (err) {
      console.error(err);
      req.session.error = 'Não foi possível atualizar a turma.';
      res.redirect('/turmas/' + id + '/editar');
    }
  },

  toggleStatus: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Turma inválida.';
        return res.redirect('/turmas');
      }
      const turma = await Turma.findByPk(id);
      if (!turma) { req.session.error = 'Turma não encontrada.'; return res.redirect('/turmas'); }
      const novoStatus = turma.status === 'ativa' ? 'inativa' : 'ativa';
      await Turma.update({ status: novoStatus }, { where: { id } });
      req.session.success = `Turma ${novoStatus === 'ativa' ? 'ativada' : 'inativada'}.`;
      res.redirect('/turmas/' + id);
    } catch (err) {
      req.session.error = 'Erro ao alterar status da turma.';
      res.redirect('/turmas');
    }
  }
};

module.exports = turmaController;
