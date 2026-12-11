const DiarioClasse = require('../models/diarioClasse');
const Presenca = require('../models/presenca');
const Turma = require('../models/turma');
const db = require('../utils/db');

const diarioController = {

  listar: async (req, res) => {
    try {
      const perfil = req.session.usuario.perfil;
      const options = {};
      if (perfil === 'professor') {
        options.where = { 'professor_id': req.session.professor_id };
      }
      const turmaIdFiltro = req.query.turma_id ? parseInt(req.query.turma_id, 10) : null;
      if (Number.isInteger(turmaIdFiltro) && turmaIdFiltro > 0) {
        options.where = { ...(options.where || {}), turma_id: turmaIdFiltro };
      }

      let diarios = await DiarioClasse.findAll(options);
      // Filtra registros que são apenas chamadas (sem conteúdo pedagógico de aula)
      diarios = diarios.filter(d => d.conteudo && d.conteudo !== 'Chamada realizada');

      let turmas;
      if (perfil === 'professor') {
        const [t] = await db.query(`SELECT t.*, c.nome as curso_nome FROM turmas t JOIN cursos c ON t.curso_id = c.id WHERE t.professor_id = $1 AND t.status = 'ativa'`, [req.session.professor_id]);
        turmas = t;
      } else {
        turmas = await Turma.findAll({ where: { status: 'ativa' } });
      }

      res.render('diario/index', { title: 'Diário de Classe', diarios, turmas, turmaFiltro: req.query.turma_id||'' });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao listar diário.';
      res.redirect('/dashboard');
    }
  },

  novo: async (req, res) => {
    try {
      const perfil = req.session.usuario.perfil;
      let turmas;
      if (perfil === 'professor') {
        const [t] = await db.query(`SELECT t.*, c.nome as curso_nome FROM turmas t JOIN cursos c ON t.curso_id = c.id WHERE t.professor_id = $1 AND t.status = 'ativa'`, [req.session.professor_id]);
        turmas = t;
      } else {
        turmas = await Turma.findAll({ where: { status: 'ativa' } });
      }
      const turmaSelecionada = turmas.some(t => Number(t.id) === Number(req.query.turma_id))
        ? req.query.turma_id
        : '';
      const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      
      const viewToRender = req.query.tipo === 'presenca' ? 'diario/form_presenca' : 'diario/form';
      
      res.render(viewToRender, {
        title: req.query.tipo === 'presenca' ? 'Registrar Presença' : 'Novo Registro — Diário',
        diario: null,
        turmas,
        hoje,
        turmaSelecionada
      });
    } catch (err) {
      req.session.error = 'Erro.'; res.redirect('/diario');
    }
  },

  criar: async (req, res) => {
    try {
      const perfil = req.session.usuario.perfil;
      const turma = await Turma.findByPk(req.body.turma_id);
      if (!turma) throw new Error('Turma não encontrada.');

      // O responsável pelo diário é sempre o professor vinculado à turma.
      const professor_id = turma.professor_id;
      if (perfil === 'professor' && Number(professor_id) !== Number(req.session.professor_id)) {
        throw new Error('Turma sem permissão para este professor.');
      }

      const diario = await DiarioClasse.create({
        ...req.body,
        professor_id,
        horario_inicio: req.body.horario_inicio || turma.horario_inicio || null,
        horario_fim: req.body.horario_fim || turma.horario_fim || null
      });

      // Se for registro de presença (chamada), salva todos os alunos (presentes e ausentes)
      const ehApenasChamada = String(req.body.conteudo || '').trim() === 'Chamada realizada';
      const hasPresencaFields = Object.keys(req.body).some(k => k.startsWith('presenca_'));
      if (hasPresencaFields || ehApenasChamada) {
        const alunos = await Turma.getAlunos(req.body.turma_id);
        for (const aluno of alunos) {
          const checkPresenca = req.body[`presenca_${aluno.id}`];
          const situacao = checkPresenca === 'presente' ? 'presente' : 'ausente';
          await Presenca.create({
            diario_id: diario.id,
            aluno_id: aluno.id,
            turma_id: req.body.turma_id,
            data_aula: req.body.data_aula,
            situacao,
            justificativa: null
          });
        }
      }

      if (ehApenasChamada) {
        req.session.success = 'Presença registrada com sucesso!';
        return res.redirect(perfil === 'professor' ? '/dashboard' : '/turmas/' + req.body.turma_id);
      }

      req.session.success = 'Aula registrada com sucesso!';
      res.redirect('/diario/' + diario.id);
    } catch (err) {
      console.error(err);
      const ehApenasChamada = String(req.body?.conteudo || '').trim() === 'Chamada realizada';
      req.session.error = 'Erro ao registrar ' + (ehApenasChamada ? 'presença: ' : 'aula: ') + err.message;
      res.redirect(ehApenasChamada && req.body?.turma_id
        ? '/diario/novo?turma_id=' + encodeURIComponent(req.body.turma_id) + '&tipo=presenca'
        : '/diario/novo');
    }
  },

  visualizar: async (req, res) => {
    try {
      const diario = await DiarioClasse.findByPk(req.params.id);
      if (!diario) { req.session.error = 'Não encontrado.'; return res.redirect('/diario'); }
      if (req.session.usuario.perfil === 'professor' && Number(diario.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/diario');
      }
      const presencas = await Presenca.findByDiario(diario.id);
      res.render('diario/show', { title: 'Registro de Aula', diario, presencas });
    } catch (err) {
      req.session.error = 'Erro.'; res.redirect('/diario');
    }
  },

  editar: async (req, res) => {
    try {
      const diario = await DiarioClasse.findByPk(req.params.id);
      if (!diario) { req.session.error = 'Não encontrado.'; return res.redirect('/diario'); }
      if (req.session.usuario.perfil === 'professor' && Number(diario.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/diario');
      }
      const turmas = req.session.usuario.perfil === 'professor'
        ? await Turma.findAll({ where: { status: 'ativa', professor_id: req.session.professor_id } })
        : await Turma.findAll({ where: { status: 'ativa' } });
      res.render('diario/form', { title: 'Editar Registro', diario, turmas, hoje: diario.data_aula });
    } catch (err) { req.session.error = 'Erro.'; res.redirect('/diario'); }
  },

  atualizar: async (req, res) => {
    try {
      const diario = await DiarioClasse.findByPk(req.params.id);
      if (!diario) throw new Error('Registro nao encontrado.');
      if (req.session.usuario.perfil === 'professor' && Number(diario.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/diario');
      }
      await DiarioClasse.update(req.body, { where: { id: req.params.id } });
      req.session.success = 'Registro atualizado!';
      res.redirect('/diario/' + req.params.id);
    } catch (err) {
      req.session.error = 'Erro: ' + err.message;
      res.redirect('/diario/' + req.params.id + '/editar');
    }
  },

  // Redireciona para o formulário de aula, já com a turma selecionada.
  // Presenças precisam estar vinculadas a um registro do diário.
  formPresenca: async (req, res) => {
    const destinoFallback = req.session?.usuario?.perfil === 'professor' ? '/dashboard' : '/diario';
    try {
      const turma = await Turma.findByPk(req.params.turmaId);
      if (!turma) { req.session.error = 'Turma não encontrada.'; return res.redirect(destinoFallback); }
      if (req.session.usuario.perfil === 'professor' && Number(turma.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect(destinoFallback);
      }
      res.redirect('/diario/novo?turma_id=' + turma.id + '&tipo=presenca');
    } catch (err) {
      req.session.error = 'Erro.'; res.redirect(destinoFallback);
    }
  }
};

module.exports = diarioController;
