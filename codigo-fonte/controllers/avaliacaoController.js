const Avaliacao = require('../models/avaliacao');
const Turma = require('../models/turma');
const Aluno = require('../models/aluno');
const db = require('../utils/db');

const CONCEITOS = ['Excelente', 'Bom', 'Regular', 'Em evolução'];

const CONCEITO_BADGE = {
  'Excelente': 'badge-success',
  'Bom': 'badge-info',
  'Regular': 'badge-warning',
  'Em evolução': 'badge-purple',
  'Insuficiente': 'badge-danger'
};

function hojeISOBR() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

function extrairDataISO(valor) {
  if (!valor) return hojeISOBR();
  if (typeof valor === 'string') {
    const m = valor.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return hojeISOBR();
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

function formatarDataExtensoBR(valor) {
  const iso = extrairDataISO(valor);
  const [ano, mes, dia] = iso.split('-').map(Number);
  const meses = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
  ];
  return `${String(dia).padStart(2, '0')} de ${meses[mes - 1] || ''} de ${ano}`;
}

function limparTexto(valor) {
  if (valor === undefined || valor === null) return '';
  return String(valor).trim();
}

function sanitizarReturnTo(url) {
  if (typeof url !== 'string') return null;
  const limpo = url.trim();
  if (!limpo.startsWith('/desempenho') || limpo.startsWith('//')) return null;
  return limpo;
}

function gerarResumoAvaliacao(av) {
  const texto = [
    av.observacoes,
    av.recomendacao,
    av.evolucao_tecnica,
    av.evolucao_musical,
    av.pontos_positivos,
    av.dificuldades
  ].find((t) => typeof t === 'string' && t.trim().length > 0);
  if (!texto) return '';
  const limpo = texto.trim().replace(/\s+/g, ' ');
  return limpo.length > 70 ? limpo.slice(0, 67) + '...' : limpo;
}

function possuiCamposLegados(av) {
  return Boolean(
    av && (av.evolucao_tecnica || av.evolucao_musical || av.pontos_positivos || av.dificuldades)
  );
}

async function professorResponsavelPelaTurma(turmaId, professorId) {
  const turma = await Turma.findByPk(turmaId);
  return turma && Number(turma.professor_id) === Number(professorId);
}

async function listarTurmasDoUsuario(req) {
  const perfil = req.session.usuario.perfil;
  if (perfil === 'professor') {
    const [t] = await db.query(
      `SELECT t.*, c.nome as curso_nome
       FROM turmas t
       JOIN cursos c ON t.curso_id = c.id
       WHERE t.professor_id = $1 AND t.status = 'ativa'
       ORDER BY t.nome ASC`,
      [req.session.professor_id]
    );
    return t;
  }
  return Turma.findAll({ where: { status: 'ativa' } });
}

async function alunoMatriculadoNaTurma(alunoId, turmaId) {
  const [rows] = await db.query(
    `SELECT 1 FROM matriculas WHERE aluno_id = $1 AND turma_id = $2 AND status = 'ativa' LIMIT 1`,
    [alunoId, turmaId]
  );
  return rows.length > 0;
}

const avaliacaoController = {

  listar: async (req, res) => {
    try {
      const perfil = req.session.usuario.perfil;
      const turmas = await listarTurmasDoUsuario(req);

      const turmaId = req.query.turma_id ? parseInt(req.query.turma_id, 10) : null;
      let turmaSelecionada = null;

      if (turmaId && !Number.isNaN(turmaId)) {
        if (perfil === 'professor' && !await professorResponsavelPelaTurma(turmaId, req.session.professor_id)) {
          req.session.error = 'Acesso negado à turma selecionada.';
          return res.redirect('/dashboard');
        }
        turmaSelecionada = turmas.find((t) => Number(t.id) === turmaId) || await Turma.findByPk(turmaId);
      }

      const params = [];
      let whereExtra = '';
      if (perfil === 'professor') {
        params.push(req.session.professor_id);
        whereExtra += ` AND t.professor_id = $${params.length}`;
      }
      if (turmaId && !Number.isNaN(turmaId)) {
        params.push(turmaId);
        whereExtra += ` AND t.id = $${params.length}`;
      }

      const [rows] = await db.query(
        `SELECT a.id, a.ra, a.nome,
                COALESCE(NULLIF(TRIM(a.nome_social), ''), a.nome) as nome_exibicao,
                t.id as turma_id, t.nome as turma_nome, c.nome as curso_nome,
                av.id as ultima_av_id, av.data_avaliacao as ultima_av_data, av.conceito as ultima_av_conceito
         FROM matriculas m
         JOIN alunos a ON m.aluno_id = a.id
         JOIN turmas t ON m.turma_id = t.id
         JOIN cursos c ON t.curso_id = c.id
         LEFT JOIN LATERAL (
           SELECT id, data_avaliacao, conceito
           FROM avaliacoes
           WHERE aluno_id = a.id AND turma_id = t.id
           ORDER BY data_avaliacao DESC, id DESC
           LIMIT 1
         ) av ON TRUE
         WHERE m.status = 'ativa' AND a.status = 'ativo' AND t.status = 'ativa'
         ${whereExtra}
         ORDER BY a.nome ASC, t.nome ASC`,
        params
      );

      const alunosComAvaliacoes = rows.map((r) => ({
        id: r.id,
        ra: r.ra,
        nome: r.nome,
        nome_exibicao: r.nome_exibicao,
        turma_id: r.turma_id,
        turma_nome: r.turma_nome,
        curso_nome: r.curso_nome,
        ultimaAvaliacao: r.ultima_av_id
          ? { id: r.ultima_av_id, data_avaliacao: r.ultima_av_data, conceito: r.ultima_av_conceito }
          : null
      }));

      const hoje = hojeISOBR();

      res.render('desempenho/index', {
        title: 'Desempenho dos Alunos',
        turmas,
        turmaSelecionada,
        alunos: alunosComAvaliacoes,
        turmaId: turmaId && !Number.isNaN(turmaId) ? turmaId : null,
        hoje,
        conceitos: CONCEITOS,
        conceitoBadge: CONCEITO_BADGE,
        filtros: { turma_id: req.query.turma_id || '' }
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar avaliações.';
      res.redirect('/dashboard');
    }
  },

  novo: async (req, res) => {
    try {
      const perfil = req.session.usuario.perfil;
      const turmas = await listarTurmasDoUsuario(req);

      const turmaIdReq = req.query.turma_id ? parseInt(req.query.turma_id, 10) : null;
      const alunoIdReq = req.query.aluno_id ? parseInt(req.query.aluno_id, 10) : null;
      let alunos = [];

      if (turmaIdReq && !Number.isNaN(turmaIdReq)) {
        if (perfil === 'professor' && !await professorResponsavelPelaTurma(turmaIdReq, req.session.professor_id)) {
          req.session.error = 'Acesso negado à turma selecionada.';
          return res.redirect('/dashboard');
        }
        alunos = await Turma.getAlunos(turmaIdReq);
      }

      const hoje = hojeISOBR();
      res.render('desempenho/form', {
        title: 'Nova Avaliação',
        avaliacao: turmaIdReq || alunoIdReq ? { turma_id: turmaIdReq, aluno_id: alunoIdReq } : null,
        turmas,
        alunos,
        hoje,
        dataIso: hoje,
        conceitos: CONCEITOS,
        returnTo: sanitizarReturnTo(req.query.return_to) || (turmaIdReq ? `/desempenho?turma_id=${turmaIdReq}` : '/desempenho')
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao abrir formulário de avaliação.';
      res.redirect('/desempenho');
    }
  },

  criar: async (req, res) => {
    const turmaIdRedirect = req.body.turma_id ? parseInt(req.body.turma_id, 10) : null;
    const destinoSucesso = sanitizarReturnTo(req.body.return_to)
      || (turmaIdRedirect && !Number.isNaN(turmaIdRedirect) ? `/desempenho?turma_id=${turmaIdRedirect}` : '/desempenho');

    try {
      const perfil = req.session.usuario.perfil;
      const turma = await Turma.findByPk(req.body.turma_id);
      if (!turma) throw new Error('Turma não encontrada.');

      // A avaliação pertence ao professor responsável pela turma, sem depender
      // de um campo enviado pelo navegador.
      const professor_id = turma.professor_id;
      if (perfil === 'professor' && Number(professor_id) !== Number(req.session.professor_id)) {
        throw new Error('A turma selecionada não pertence a este professor.');
      }
      if (!await alunoMatriculadoNaTurma(req.body.aluno_id, req.body.turma_id)) {
        throw new Error('O aluno selecionado não possui matrícula ativa nesta turma.');
      }

      const conceito = limparTexto(req.body.conceito);
      const observacoes = limparTexto(req.body.observacoes);
      const recomendacao = limparTexto(req.body.recomendacao);
      const data_avaliacao = limparTexto(req.body.data_avaliacao) || hojeISOBR();

      if (!conceito && !observacoes && !recomendacao) {
        throw new Error('Selecione um conceito ou escreva uma observação.');
      }

      await Avaliacao.create({
        aluno_id: req.body.aluno_id,
        turma_id: req.body.turma_id,
        professor_id,
        data_avaliacao,
        conceito: conceito || null,
        nota: null,
        observacoes: observacoes || null,
        recomendacao: recomendacao || null
      });

      req.session.success = 'Avaliação registrada!';
      res.redirect(destinoSucesso);
    } catch (err) {
      req.session.error = 'Erro: ' + err.message;
      res.redirect(turmaIdRedirect && !Number.isNaN(turmaIdRedirect) ? `/desempenho?turma_id=${turmaIdRedirect}` : '/desempenho/nova');
    }
  },

  visualizar: async (req, res) => {
    try {
      const avaliacao = await Avaliacao.findByPk(req.params.id);
      if (!avaliacao) {
        req.session.error = 'Avaliação não encontrada.';
        return res.redirect('/desempenho');
      }
      if (req.session.usuario.perfil === 'professor' && Number(avaliacao.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }
      res.render('desempenho/show', {
        title: 'Avaliação',
        avaliacao,
        conceitoBadge: CONCEITO_BADGE
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao visualizar avaliação.';
      res.redirect('/desempenho');
    }
  },

  editar: async (req, res) => {
    try {
      const avaliacao = await Avaliacao.findByPk(req.params.id);
      if (!avaliacao) {
        req.session.error = 'Avaliação não encontrada.';
        return res.redirect('/desempenho');
      }
      if (req.session.usuario.perfil === 'professor' && Number(avaliacao.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }
      const turmas = await listarTurmasDoUsuario(req);
      const [alunos] = await db.query(`
        SELECT a.* FROM alunos a JOIN matriculas m ON a.id = m.aluno_id
        WHERE m.turma_id = $1 AND m.status = 'ativa'
        ORDER BY a.nome ASC
      `, [avaliacao.turma_id]);

      const dataIso = extrairDataISO(avaliacao.data_avaliacao);
      res.render('desempenho/form', {
        title: 'Editar Avaliação',
        avaliacao,
        turmas,
        alunos,
        hoje: dataIso,
        dataIso,
        conceitos: CONCEITOS,
        returnTo: sanitizarReturnTo(req.query.return_to) || `/desempenho/${avaliacao.id}`
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar avaliação para edição.';
      res.redirect('/desempenho');
    }
  },

  atualizar: async (req, res) => {
    const destino = sanitizarReturnTo(req.body.return_to) || ('/desempenho/' + req.params.id);
    try {
      const avaliacao = await Avaliacao.findByPk(req.params.id);
      if (!avaliacao) throw new Error('Avaliação não encontrada.');
      if (req.session.usuario.perfil === 'professor' && Number(avaliacao.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }

      const conceito = limparTexto(req.body.conceito);
      const observacoes = limparTexto(req.body.observacoes);
      const recomendacao = limparTexto(req.body.recomendacao);
      const data_avaliacao = limparTexto(req.body.data_avaliacao) || extrairDataISO(avaliacao.data_avaliacao);

      if (!conceito && !observacoes && !recomendacao && !possuiCamposLegados(avaliacao)) {
        throw new Error('Selecione um conceito ou escreva uma observação.');
      }

      // Atualiza apenas os campos simplificados, preservando campos legados caso existam
      await Avaliacao.update({
        data_avaliacao,
        conceito: conceito || null,
        observacoes: observacoes || null,
        recomendacao: recomendacao || null
      }, { where: { id: req.params.id } });

      req.session.success = 'Avaliação atualizada!';
      res.redirect(destino);
    } catch (err) {
      req.session.error = 'Erro: ' + err.message;
      res.redirect(sanitizarReturnTo(req.body.return_to) || ('/desempenho/' + req.params.id + '/editar'));
    }
  },

  // API - alunos de uma turma (retorna apenas dados mínimos necessários — LGPD)
  alunosPorTurma: async (req, res) => {
    try {
      const turmaId = parseInt(req.params.turmaId, 10);
      if (!Number.isInteger(turmaId) || turmaId <= 0) {
        return res.status(400).json({ error: 'Turma inválida.' });
      }
      if (req.session.usuario.perfil === 'professor' &&
          !await professorResponsavelPelaTurma(turmaId, req.session.professor_id)) {
        return res.status(403).json({ error: 'Acesso negado.' });
      }
      const alunos = await Turma.getAlunos(turmaId);
      res.json(alunos.map(a => ({
        id: a.id,
        ra: a.ra,
        nome: a.nome,
        nome_exibicao: a.nome_exibicao || a.nome
      })));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erro ao listar alunos da turma.' });
    }
  },

  // Página de histórico de avaliações de um aluno em uma turma
  historicoAlunoPagina: async (req, res) => {
    try {
      const alunoId = parseInt(req.params.alunoId, 10);
      const turmaId = parseInt(req.params.turmaId, 10);
      if (!Number.isInteger(alunoId) || !Number.isInteger(turmaId)) {
        req.session.error = 'Parâmetros inválidos.';
        return res.redirect('/desempenho');
      }

      const turma = await Turma.findByPk(turmaId);
      if (!turma) {
        req.session.error = 'Turma não encontrada.';
        return res.redirect('/desempenho');
      }

      if (req.session.usuario.perfil === 'professor' &&
          Number(turma.professor_id) !== Number(req.session.professor_id)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }

      const [rows] = await db.query(
        `SELECT * FROM avaliacoes
         WHERE aluno_id = $1 AND turma_id = $2
         ORDER BY data_avaliacao DESC, id DESC`,
        [alunoId, turmaId]
      );

      // Impede enumeração de alunos não matriculados na turma pelo professor
      if (req.session.usuario.perfil === 'professor' && rows.length === 0 &&
          !await alunoMatriculadoNaTurma(alunoId, turmaId)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/desempenho?turma_id=' + turmaId);
      }

      const aluno = await Aluno.findByPk(alunoId);
      if (!aluno) {
        req.session.error = 'Aluno não encontrado.';
        return res.redirect('/desempenho');
      }

      const avaliacoes = rows.map((av) => ({
        ...av,
        data_iso: extrairDataISO(av.data_avaliacao),
        data_extenso: formatarDataExtensoBR(av.data_avaliacao)
      }));

      res.render('desempenho/historico_aluno', {
        title: 'Avaliações — ' + (aluno.nome_social || aluno.nome),
        aluno,
        turma,
        avaliacoes,
        conceitos: CONCEITOS,
        conceitoBadge: CONCEITO_BADGE
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar histórico.';
      res.redirect('/desempenho');
    }
  },

  // API - todas as avaliações de um aluno em uma turma (para o histórico no modal)
  historicoAluno: async (req, res) => {
    try {
      const alunoId = parseInt(req.params.alunoId, 10);
      const turmaId = parseInt(req.params.turmaId, 10);
      if (!Number.isInteger(alunoId) || !Number.isInteger(turmaId)) {
        return res.status(400).json({ error: 'Parâmetros inválidos.' });
      }
      if (req.session.usuario.perfil === 'professor' &&
          !await professorResponsavelPelaTurma(turmaId, req.session.professor_id)) {
        return res.status(403).json({ error: 'Acesso negado.' });
      }
      const [rows] = await db.query(
        `SELECT av.id, av.data_avaliacao, av.conceito, av.observacoes, av.recomendacao,
                av.evolucao_tecnica, av.evolucao_musical, av.pontos_positivos, av.dificuldades
         FROM avaliacoes av
         WHERE av.aluno_id = $1 AND av.turma_id = $2
         ORDER BY av.data_avaliacao DESC, av.id DESC`,
        [alunoId, turmaId]
      );
      if (req.session.usuario.perfil === 'professor' && rows.length === 0 &&
          !await alunoMatriculadoNaTurma(alunoId, turmaId)) {
        return res.status(403).json({ error: 'Acesso negado.' });
      }
      res.json(rows.map((av) => ({
        id: av.id,
        data_iso: extrairDataISO(av.data_avaliacao),
        conceito: av.conceito || null,
        resumo: gerarResumoAvaliacao(av)
      })));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erro ao carregar histórico.' });
    }
  }
};

module.exports = avaliacaoController;
