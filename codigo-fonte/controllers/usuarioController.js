const bcrypt = require('bcryptjs');
const Usuario = require('../models/usuario');

const PERFIS_CRIACAO = new Set(['super_admin', 'admin', 'professor', 'responsavel']);
const PERFIS_EDICAO = new Set(['super_admin', 'admin', 'professor', 'aluno', 'responsavel']);

const usuarioController = {
  listar: async (req, res) => {
    try {
      const usuarios = await Usuario.findAll();
      res.render('usuarios/index', { title: 'Usuários do Sistema', usuarios });
    } catch (err) {
      req.session.error = 'Erro ao listar usuários.';
      res.redirect('/dashboard');
    }
  },

  novo: (req, res) => res.render('usuarios/form', { title: 'Novo Usuário', usuarioEditado: null }),

  criar: async (req, res) => {
    try {
      const nome = String(req.body.nome || '').trim();
      const email = String(req.body.email || '').trim().toLowerCase();
      const senha = String(req.body.senha || '');
      const perfil = String(req.body.perfil || '').trim();

      if (perfil === 'aluno') {
        req.session.error = 'A conta de aluno é criada automaticamente ao realizar a matrícula.';
        return res.redirect('/usuarios/novo');
      }
      if (!nome || !email || !PERFIS_CRIACAO.has(perfil)) {
        req.session.error = 'Informe nome, e-mail e um perfil válido.';
        return res.redirect('/usuarios/novo');
      }
      if (senha.length < 6) {
        req.session.error = 'A senha deve ter pelo menos 6 caracteres.';
        return res.redirect('/usuarios/novo');
      }

      const hash = await bcrypt.hash(senha, 10);
      await Usuario.create({ nome, email, senha: hash, perfil });
      req.session.success = 'Usuário criado com sucesso!';
      res.redirect('/usuarios');
    } catch (err) {
      console.error(err);
      if (err.code === '23505') req.session.error = 'E-mail já cadastrado.';
      else req.session.error = 'Não foi possível criar o usuário.';
      res.redirect('/usuarios/novo');
    }
  },

  editar: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Usuário inválido.';
        return res.redirect('/usuarios');
      }
      const usuarioEditado = await Usuario.findByPk(id);
      if (!usuarioEditado) {
        req.session.error = 'Usuário não encontrado.';
        return res.redirect('/usuarios');
      }
      res.render('usuarios/form', { title: 'Editar Usuário', usuarioEditado });
    } catch (err) {
      req.session.error = 'Erro ao carregar usuário.';
      res.redirect('/usuarios');
    }
  },

  atualizar: async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      req.session.error = 'Usuário inválido.';
      return res.redirect('/usuarios');
    }
    try {
      const nome = String(req.body.nome || '').trim();
      const email = String(req.body.email || '').trim().toLowerCase();
      const senha = String(req.body.senha || '');
      const perfil = String(req.body.perfil || '').trim();
      const ativo = req.body.ativo === 'true';

      if (!nome || !email || !PERFIS_EDICAO.has(perfil)) {
        req.session.error = 'Informe nome, e-mail e perfil válidos.';
        return res.redirect('/usuarios/' + id + '/editar');
      }

      const usuarioAlvo = await Usuario.findByPk(id);
      if (!usuarioAlvo) {
        req.session.error = 'Usuário não encontrado.';
        return res.redirect('/usuarios');
      }

      // Protege conta de Adm Superior contra edição por não-super_admin
      if (usuarioAlvo.perfil === 'super_admin' && req.session.usuario.perfil !== 'super_admin') {
        req.session.error = 'Apenas um Adm Superior pode alterar esta conta.';
        return res.redirect('/usuarios');
      }

      // Impede que o Adm Superior desative ou rebaixe a própria conta
      if (id === Number(req.session.usuario.id) && (!ativo || perfil !== 'super_admin')) {
        req.session.error = 'Não é possível desativar ou remover o perfil de Adm Superior da sua própria conta.';
        return res.redirect('/usuarios/' + id + '/editar');
      }

      const data = { nome, email, perfil, ativo };
      if (senha.trim()) {
        if (senha.length < 6) {
          req.session.error = 'A nova senha deve ter pelo menos 6 caracteres.';
          return res.redirect('/usuarios/' + id + '/editar');
        }
        data.senha = await bcrypt.hash(senha, 10);
      }

      await Usuario.update(data, { where: { id } });
      req.session.success = 'Usuário atualizado!';
      res.redirect('/usuarios');
    } catch (err) {
      console.error(err);
      if (err.code === '23505') req.session.error = 'Este e-mail já pertence a outro usuário.';
      else req.session.error = 'Não foi possível atualizar o usuário.';
      res.redirect('/usuarios/' + id + '/editar');
    }
  },

  excluir: async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        req.session.error = 'Usuário inválido.';
        return res.redirect('/usuarios');
      }
      if (id === Number(req.session.usuario.id)) {
        req.session.error = 'Não é possível excluir o próprio usuário.';
        return res.redirect('/usuarios');
      }
      const alvo = await Usuario.findByPk(id);
      if (!alvo) {
        req.session.error = 'Usuário não encontrado.';
        return res.redirect('/usuarios');
      }
      if (alvo.perfil === 'super_admin' && req.session.usuario.perfil !== 'super_admin') {
        req.session.error = 'Não é possível excluir uma conta de Adm Superior.';
        return res.redirect('/usuarios');
      }
      await Usuario.destroy({ where: { id } });
      req.session.success = 'Usuário removido.';
      res.redirect('/usuarios');
    } catch (err) {
      req.session.error = 'Erro ao remover usuário.';
      res.redirect('/usuarios');
    }
  }
};

module.exports = usuarioController;
