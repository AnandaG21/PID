const Boleto = require('../models/boleto');
const Mensalidade = require('../models/mensalidade');
const db = require('../utils/db');
const Responsavel = require('../models/responsavel');

const STATUS_VALIDOS = new Set(['aberto', 'pago', 'vencido', 'cancelado']);

const boletoController = {

  listar: async (req, res) => {
    try {
      await db.ensureFinanceiroSchema();
      const statusRaw = String(req.query.status || '').trim().toLowerCase();
      const status = STATUS_VALIDOS.has(statusRaw) ? statusRaw : '';
      const alunoIdRaw = req.query.aluno_id;
      const alunoIdParsed = alunoIdRaw ? parseInt(alunoIdRaw, 10) : null;
      const perfil = req.session.usuario.perfil;
      const where = {};
      if (status) where['b.status'] = status;

      const ehAdmin = perfil === 'admin' || perfil === 'super_admin';
      if (perfil === 'aluno') {
        where['b.aluno_id'] = req.session.aluno_id;
      } else if (perfil === 'responsavel') {
        const [boletos] = await db.query(`
          SELECT b.*, a.nome as aluno_nome, a.ra as aluno_ra, ms.mes_referencia, ms.ano_referencia,
                 t.nome as turma_nome, c.nome as curso_nome
          FROM boletos b
          JOIN alunos a ON b.aluno_id = a.id
          JOIN mensalidades ms ON b.mensalidade_id = ms.id
          JOIN matriculas mt ON ms.matricula_id = mt.id
          JOIN turmas t ON mt.turma_id = t.id
          JOIN cursos c ON t.curso_id = c.id
          WHERE b.aluno_id IN (SELECT aluno_id FROM responsavel_alunos WHERE responsavel_id = $1)
          ${status ? 'AND b.status = $2' : ''}
          ORDER BY b.vencimento DESC
        `, status ? [req.session.usuario.id, status] : [req.session.usuario.id]);
        return res.render('boletos/index', { title: 'Boletos', boletos, filtros: { status, aluno_id: '' } });
      } else if (ehAdmin && Number.isInteger(alunoIdParsed) && alunoIdParsed > 0) {
        where['b.aluno_id'] = alunoIdParsed;
      }

      const boletos = await Boleto.findAll({ where });
      res.render('boletos/index', {
        title: 'Boletos',
        boletos,
        filtros: { status, aluno_id: ehAdmin && Number.isInteger(alunoIdParsed) ? String(alunoIdParsed) : '' }
      });
    } catch (err) {
      req.session.error = 'Erro ao listar boletos.';
      res.redirect('/dashboard');
    }
  },

  // POST /boletos/gerar/:mensalidadeId — Redireciona para geração de boleto via Mercado Pago
  gerar: async (req, res) => {
    const id = parseInt(req.params.mensalidadeId, 10);
    if (!Number.isInteger(id) || id <= 0) {
      req.session.error = 'Mensalidade inválida.';
      return res.redirect('/mensalidades');
    }
    return res.redirect('/mensalidades/' + id + '/checkout-pro?metodo=boleto');
  },

  // GET /boletos/:id — Visualiza/imprime boleto
  visualizar: async (req, res) => {
    try {
      await db.ensureFinanceiroSchema();
      const boleto = await Boleto.findByPk(req.params.id);
      if (!boleto) { req.session.error = 'Boleto não encontrado.'; return res.redirect('/boletos'); }
      const perfil = req.session.usuario.perfil;
      const semAcesso = (perfil === 'aluno' && Number(boleto.aluno_id) !== Number(req.session.aluno_id))
        || (perfil === 'responsavel' && !await Responsavel.podeAcessarAluno(req.session.usuario.id, boleto.aluno_id));
      if (semAcesso) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/boletos');
      }
      // Atualiza status se vencido (no fuso de Brasília)
      const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const vencISO = Mensalidade.extrairDataISO(boleto.vencimento);
      if (boleto.status === 'aberto' && vencISO && vencISO < hojeISO) {
        await Boleto.update({ status: 'vencido' }, { where: { id: boleto.id } });
        boleto.status = 'vencido';
      }
      res.render('boletos/show', { title: 'Boleto #' + boleto.codigo, boleto });
    } catch (err) {
      req.session.error = 'Erro ao carregar boleto.';
      res.redirect('/boletos');
    }
  }
};

module.exports = boletoController;
