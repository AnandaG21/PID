const Horario = require('../models/horario');
const Turma = require('../models/turma');
const Professor = require('../models/professor');
const db = require('../utils/db');

const DIAS_ORDEM = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo'];

const horarioController = {

  listar: async (req, res) => {
    try {
      const perfil = req.session.usuario.perfil;
      const options = {};
      if (perfil === 'professor') options.where = { professor_id: req.session.professor_id };
      let horarios = await Horario.findAll(options);

      // Caso a tabela de horários esteja vazia, aproveita os horários fixos já cadastrados nas turmas ativas
      if (horarios.length === 0) {
        const params = [];
        let filtroProf = '';
        if (perfil === 'professor') {
          params.push(req.session.professor_id);
          filtroProf = ` AND t.professor_id = $${params.length}`;
        }
        const [turmasComHorario] = await db.query(`
          SELECT NULL as id, t.id as turma_id, t.nome as turma_nome, t.dia_semana,
                 t.horario_inicio, t.horario_fim,
                 c.nome as curso_nome, p.nome as professor_nome
          FROM turmas t
          JOIN cursos c ON t.curso_id = c.id
          JOIN professores p ON t.professor_id = p.id
          WHERE t.status = 'ativa' AND t.dia_semana IS NOT NULL AND t.horario_inicio IS NOT NULL
          ${filtroProf}
          ORDER BY t.horario_inicio
        `, params);
        horarios = turmasComHorario;
      }

      const grade = {};
      for (const d of DIAS_ORDEM) grade[d] = [];
      for (const h of horarios) {
        if (grade[h.dia_semana]) grade[h.dia_semana].push(h);
        else grade[h.dia_semana] = [h];
      }
      res.render('horarios/index', { title: 'Grade de Horários', grade, diasOrdem: DIAS_ORDEM, horarios });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar horários.';
      res.redirect('/dashboard');
    }
  },

  novo: async (req, res) => {
    try {
      const turmas = await Turma.findAll({ where: { status: 'ativa' } });
      const professores = await Professor.findAll({ where: { status: 'ativo' } });
      res.render('horarios/form', { title: 'Novo Horário', turmas, professores, dias: DIAS_ORDEM });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar formulário de horário.';
      res.redirect('/horarios');
    }
  },

  criar: async (req, res) => {
    try {
      const { professor_id, dia_semana, horario_inicio, horario_fim } = req.body;
      if (!horario_inicio || !horario_fim || horario_fim <= horario_inicio) {
        req.session.error = 'O horário de término deve ser posterior ao horário de início.';
        return res.redirect('/horarios/novo');
      }
      const conflitoProfessor = await Horario.verificarConflitoProfessor(professor_id, dia_semana, horario_inicio, horario_fim);
      if (conflitoProfessor) {
        req.session.error = 'Este professor já tem horário neste dia/horário.';
        return res.redirect('/horarios/novo');
      }
      await Horario.create(req.body);
      req.session.success = 'Horário cadastrado com sucesso!';
      res.redirect('/horarios');
    } catch (err) {
      console.error(err);
      req.session.error = 'Não foi possível cadastrar o horário.';
      res.redirect('/horarios/novo');
    }
  },

  excluir: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Horário inválido.';
        return res.redirect('/horarios');
      }
      await Horario.destroy({ where: { id } });
      req.session.success = 'Horário removido.';
      res.redirect('/horarios');
    } catch (err) {
      req.session.error = 'Erro ao remover horário.';
      res.redirect('/horarios');
    }
  }
};

module.exports = horarioController;
