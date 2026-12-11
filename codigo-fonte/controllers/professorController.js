const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const Professor = require('../models/professor');
const Curso = require('../models/curso');
const Usuario = require('../models/usuario');
const db = require('../utils/db');

const professorController = {

  listar: async (req, res) => {
    try {
      const { search, status } = req.query;
      const options = {};
      if (status === 'ativo' || status === 'inativo') options.where = { status };
      if (search) options.search = String(search).trim();
      const professores = await Professor.findAll(options);
      res.render('professores/index', { title: 'Professores', professores, search: search || '', statusFiltro: status || '' });
    } catch (err) {
      req.session.error = 'Erro ao listar professores.';
      res.redirect('/dashboard');
    }
  },

  novo: async (req, res) => {
    try {
      const codigo = await Professor.gerarCodigo();
      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      res.render('professores/form', { title: 'Novo Professor', professor: null, codigo, cursos, cursosSelecionados: [] });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar formulário de professor.';
      res.redirect('/professores');
    }
  },

  criar: async (req, res) => {
    try {
      const codigo = await Professor.gerarCodigo();
      const { nome, email, cpf } = req.body;
      if (!nome || !nome.trim()) {
        req.session.error = 'Informe o nome do professor.';
        return res.redirect('/professores/novo');
      }

      let usuarioId = null;
      let avisoAcesso = '';

      if (email && email.trim()) {
        const emailNormalizado = email.toLowerCase().trim();
        const usuarioExistente = await Usuario.findOne({ where: { email: emailNormalizado } });

        if (usuarioExistente) {
          if (usuarioExistente.perfil !== 'professor') {
            req.session.error = 'Este e-mail já está em uso por outra conta com perfil diferente de professor.';
            return res.redirect('/professores/novo');
          }
          usuarioId = usuarioExistente.id;
          avisoAcesso = ' Vinculado à conta de professor já existente.';
        } else {
          const cpfDigitos = (cpf || '').replace(/\D/g, '');
          const usouCpf = cpfDigitos.length >= 6;
          const senhaInicial = usouCpf ? cpfDigitos : crypto.randomBytes(4).toString('hex');
          const senhaHash = await bcrypt.hash(senhaInicial, 10);

          const novoUsuario = await Usuario.create({
            nome: nome.trim(),
            email: emailNormalizado,
            senha: senhaHash,
            perfil: 'professor',
            ativo: true,
            trocar_senha: true
          });
          usuarioId = novoUsuario.id;
          avisoAcesso = usouCpf
            ? ' Acesso criado automaticamente (senha inicial: CPF).'
            : ` Acesso criado automaticamente (senha temporária: ${senhaInicial} — trocar no 1º acesso).`;
        }
      }

      const prof = await Professor.create({ ...req.body, nome: nome.trim(), codigo, usuario_id: usuarioId });

      const cursoIds = [].concat(req.body.curso_ids || []).filter(Boolean).map(Number).filter(n => Number.isInteger(n) && n > 0);
      if (cursoIds.length) await Professor.setCursos(prof.id, cursoIds);

      req.session.success = 'Professor cadastrado com sucesso!' + avisoAcesso;
      res.redirect('/professores');
    } catch (err) {
      console.error(err);
      if (err.code === '23505') {
        req.session.error = 'CPF ou e-mail já cadastrado.';
      } else {
        req.session.error = 'Não foi possível cadastrar o professor. Verifique os dados informados.';
      }
      res.redirect('/professores/novo');
    }
  },

  visualizar: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Professor inválido.';
        return res.redirect('/professores');
      }
      const professor = await Professor.findByPk(id);
      if (!professor) { req.session.error = 'Professor não encontrado.'; return res.redirect('/professores'); }
      const cursosProf = await Professor.getCursos(professor.id);
      const [turmas] = await db.query(`
        SELECT t.*, c.nome as curso_nome,
               COUNT(m.id) as total_alunos
        FROM turmas t
        JOIN cursos c ON t.curso_id = c.id
        LEFT JOIN matriculas m ON t.id = m.turma_id AND m.status = 'ativa'
        WHERE t.professor_id = $1
        GROUP BY t.id, c.nome
        ORDER BY t.status DESC, t.nome
      `, [professor.id]);
      res.render('professores/show', { title: professor.nome, professor, cursosProf, turmas });
    } catch (err) {
      req.session.error = 'Erro ao carregar professor.';
      res.redirect('/professores');
    }
  },

  editar: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Professor inválido.';
        return res.redirect('/professores');
      }
      const professor = await Professor.findByPk(id);
      if (!professor) { req.session.error = 'Professor não encontrado.'; return res.redirect('/professores'); }
      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      const cursosProf = await Professor.getCursos(professor.id);
      const cursosSelecionados = cursosProf.map(c => c.id);
      res.render('professores/form', { title: 'Editar Professor', professor, codigo: professor.codigo, cursos, cursosSelecionados });
    } catch (err) {
      req.session.error = 'Erro ao carregar formulário.';
      res.redirect('/professores');
    }
  },

  atualizar: async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      req.session.error = 'Professor inválido.';
      return res.redirect('/professores');
    }
    try {
      await Professor.update(req.body, { where: { id } });
      const cursoIds = [].concat(req.body.curso_ids || []).filter(Boolean).map(Number).filter(n => Number.isInteger(n) && n > 0);
      await Professor.setCursos(id, cursoIds);
      req.session.success = 'Professor atualizado com sucesso!';
      res.redirect('/professores/' + id);
    } catch (err) {
      console.error(err);
      if (err.code === '23505') {
        req.session.error = 'CPF já cadastrado em outro professor.';
      } else {
        req.session.error = 'Não foi possível atualizar o professor.';
      }
      res.redirect('/professores/' + id + '/editar');
    }
  },

  toggleStatus: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Professor inválido.';
        return res.redirect('/professores');
      }
      const prof = await Professor.findByPk(id);
      if (!prof) { req.session.error = 'Professor não encontrado.'; return res.redirect('/professores'); }
      const novoStatus = prof.status === 'ativo' ? 'inativo' : 'ativo';
      await Professor.update({ status: novoStatus }, { where: { id } });
      if (prof.usuario_id) {
        await Usuario.update({ ativo: novoStatus === 'ativo' }, { where: { id: prof.usuario_id } });
      }
      req.session.success = `Professor ${novoStatus === 'ativo' ? 'ativado' : 'desativado'}.`;
      res.redirect('/professores/' + id);
    } catch (err) {
      req.session.error = 'Erro ao alterar status.';
      res.redirect('/professores');
    }
  }
};

module.exports = professorController;
