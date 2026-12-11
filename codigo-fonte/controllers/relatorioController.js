const db = require('../utils/db');
const Mensalidade = require('../models/mensalidade');
const { gerarComprovanteMatriculaPDF } = require('../services/comprovantePdfService');

function parseIntPositivo(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = parseInt(valor, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const STATUS_MENSALIDADE = new Set(['pago', 'pendente', 'vencido', 'cancelado']);

const relatorioController = {

  index: (req, res) => res.render('relatorios/index', { title: 'Relatórios' }),

  // RF_S1 — Lista de alunos por turma
  alunosPorTurma: async (req, res) => {
    try {
      const turmaIdNum = parseIntPositivo(req.query.turma_id);
      let alunos = [];
      let turmaSelecionada = null;

      const [turmas] = await db.query(`
        SELECT t.*, c.nome as curso_nome, p.nome as professor_nome
        FROM turmas t JOIN cursos c ON t.curso_id = c.id
        JOIN professores p ON t.professor_id = p.id
        ORDER BY t.nome
      `);

      if (turmaIdNum) {
        turmaSelecionada = turmas.find(t => Number(t.id) === turmaIdNum) || null;
        const [a] = await db.query(`
          SELECT a.*, m.numero as matricula_numero, m.data_matricula, m.status as matricula_status
          FROM alunos a
          JOIN matriculas m ON a.id = m.aluno_id
          WHERE m.turma_id = $1 AND m.status = 'ativa'
          ORDER BY a.nome
        `, [turmaIdNum]);
        alunos = a;
      }

      res.render('relatorios/alunos_turma', {
        title: 'Alunos por Turma',
        turmas,
        alunos,
        turmaSelecionada,
        turmaId: turmaIdNum ? String(turmaIdNum) : ''
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao gerar relatório.';
      res.redirect('/relatorios');
    }
  },

  // RF_S2 — Frequência (conta apenas aulas com chamada registrada e preserva alunos no LEFT JOIN)
  frequencia: async (req, res) => {
    try {
      const turmaIdNum = parseIntPositivo(req.query.turma_id);
      const alunoIdNum = parseIntPositivo(req.query.aluno_id);
      const data_inicio = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.data_inicio || '')) ? req.query.data_inicio : '';
      const data_fim = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.data_fim || '')) ? req.query.data_fim : '';

      const [turmas] = await db.query(`SELECT t.*, c.nome as curso_nome FROM turmas t JOIN cursos c ON t.curso_id = c.id ORDER BY t.nome`);
      let dados = [];

      if (turmaIdNum) {
        const params = [turmaIdNum];
        let joinDataConds = '';
        if (data_inicio) {
          params.push(data_inicio);
          joinDataConds += ` AND d.data_aula >= $${params.length}`;
        }
        if (data_fim) {
          params.push(data_fim);
          joinDataConds += ` AND d.data_aula <= $${params.length}`;
        }
        let whereExtra = '';
        if (alunoIdNum) {
          params.push(alunoIdNum);
          whereExtra += ` AND a.id = $${params.length}`;
        }

        const sql = `
          SELECT a.nome as aluno_nome, a.ra,
            COUNT(DISTINCT d.id) as total_aulas,
            COUNT(pr.id) FILTER (WHERE pr.situacao = 'presente') as presencas,
            COUNT(pr.id) FILTER (WHERE pr.situacao = 'ausente') as faltas,
            COUNT(pr.id) FILTER (WHERE pr.situacao = 'justificado') as justificados
          FROM alunos a
          JOIN matriculas m ON a.id = m.aluno_id
          LEFT JOIN diario_classe d
            ON d.turma_id = m.turma_id
            AND EXISTS (SELECT 1 FROM presencas p2 WHERE p2.diario_id = d.id)
            ${joinDataConds}
          LEFT JOIN presencas pr ON pr.aluno_id = a.id AND pr.diario_id = d.id
          WHERE m.turma_id = $1 AND m.status = 'ativa' ${whereExtra}
          GROUP BY a.id, a.nome, a.ra
          ORDER BY a.nome
        `;
        const [r] = await db.query(sql, params);
        dados = r.map(row => {
          const total = parseInt(row.total_aulas, 10) || 0;
          const presencas = parseInt(row.presencas, 10) || 0;
          const faltas = parseInt(row.faltas, 10) || 0;
          const justificados = parseInt(row.justificados, 10) || 0;
          return {
            ...row,
            total_aulas: total,
            presencas,
            faltas,
            justificados,
            percentual: total > 0 ? ((presencas / total) * 100).toFixed(1) : '0.0'
          };
        });
      }

      res.render('relatorios/frequencia', {
        title: 'Relatório de Frequência',
        turmas,
        dados,
        filtros: {
          turma_id: turmaIdNum ? String(turmaIdNum) : '',
          aluno_id: alunoIdNum ? String(alunoIdNum) : '',
          data_inicio,
          data_fim
        }
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao gerar relatório.';
      res.redirect('/relatorios');
    }
  },

  // RF_S3 — Situação de mensalidades
  mensalidades: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const statusRaw = String(req.query.status || '').trim().toLowerCase();
      const status = STATUS_MENSALIDADE.has(statusRaw) ? statusRaw : '';
      const turmaIdNum = parseIntPositivo(req.query.turma_id);
      const mesNum = parseIntPositivo(req.query.mes);
      const anoNum = parseIntPositivo(req.query.ano);

      let sql = `
        SELECT ms.*, a.nome as aluno_nome, a.ra as aluno_ra,
               mt.numero as matricula_numero, t.nome as turma_nome, c.nome as curso_nome
        FROM mensalidades ms
        JOIN alunos a ON ms.aluno_id = a.id
        JOIN matriculas mt ON ms.matricula_id = mt.id
        JOIN turmas t ON mt.turma_id = t.id
        JOIN cursos c ON t.curso_id = c.id
        WHERE 1=1
      `;
      const params = [];
      if (status) { params.push(status); sql += ` AND ms.status = $${params.length}`; }
      if (turmaIdNum) { params.push(turmaIdNum); sql += ` AND mt.turma_id = $${params.length}`; }
      if (mesNum && mesNum >= 1 && mesNum <= 12) { params.push(mesNum); sql += ` AND ms.mes_referencia = $${params.length}`; }
      if (anoNum && anoNum >= 2020 && anoNum <= 2100) { params.push(anoNum); sql += ` AND ms.ano_referencia = $${params.length}`; }
      sql += ' ORDER BY ms.vencimento, a.nome';
      const [dados] = await db.query(sql, params);

      dados.forEach((r) => Object.assign(r, Mensalidade.calcularEncargos(r)));

      const [turmas] = await db.query(`SELECT t.*, c.nome as curso_nome FROM turmas t JOIN cursos c ON t.curso_id = c.id ORDER BY t.nome`);
      const ativos = dados.filter((r) => r.status !== 'cancelado');
      const totalPago = ativos
        .filter((r) => r.status === 'pago')
        .reduce((s, r) => s + parseFloat(r.valor_pago != null ? r.valor_pago : (r.valor || 0)), 0);
      const totalAReceber = ativos
        .filter((r) => r.status === 'pendente' || r.status === 'vencido')
        .reduce((s, r) => s + parseFloat(r.valorTotal || r.valor || 0), 0);
      const totalValor = Number((totalPago + totalAReceber).toFixed(2));
      const totalOriginal = ativos.reduce((s, r) => s + parseFloat(r.valor || 0), 0);

      res.render('relatorios/mensalidades', {
        title: 'Situação de Mensalidades',
        dados,
        turmas,
        totalValor,
        totalOriginal,
        totalPago: Number(totalPago.toFixed(2)),
        totalAReceber: Number(totalAReceber.toFixed(2)),
        filtros: {
          status,
          turma_id: turmaIdNum ? String(turmaIdNum) : '',
          mes: mesNum ? String(mesNum) : '',
          ano: anoNum ? String(anoNum) : ''
        }
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao gerar relatório de mensalidades.';
      res.redirect('/relatorios');
    }
  },

  // RF_S4 — Comprovante de matrícula (PDF server-side)
  comprovante: async (req, res) => {
    try {
      const id = parseIntPositivo(req.params.id);
      if (!id) { req.session.error = 'Matrícula inválida.'; return res.redirect('/matriculas'); }
      const [rows] = await db.query(`
        SELECT m.*, a.nome as aluno_nome, a.ra as aluno_ra, a.cpf as aluno_cpf,
               a.email as aluno_email, a.telefone as aluno_telefone,
               a.cidade as aluno_cidade, a.estado as aluno_estado,
               a.responsavel, a.telefone_responsavel,
               t.nome as turma_nome, t.periodo, t.dia_semana, t.horario_inicio, t.horario_fim,
               c.nome as curso_nome, c.nivel as curso_nivel,
               p.nome as professor_nome
        FROM matriculas m
        JOIN alunos a ON m.aluno_id = a.id
        JOIN turmas t ON m.turma_id = t.id
        JOIN cursos c ON t.curso_id = c.id
        JOIN professores p ON t.professor_id = p.id
        WHERE m.id = $1
      `, [id]);
      if (!rows.length) { req.session.error = 'Matrícula não encontrada.'; return res.redirect('/matriculas'); }
      const matricula = rows[0];
      const pdfBuffer = await gerarComprovanteMatriculaPDF(matricula, res.locals.site || {});
      const codigoLimpo = String(matricula.numero || matricula.id).replace(/[^a-zA-Z0-9_-]/g, '');
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="comprovante-matricula-${codigoLimpo}.pdf"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(pdfBuffer);
    } catch (err) {
      console.error('Erro ao gerar PDF do comprovante:', err);
      req.session.error = 'Erro ao gerar comprovante em PDF.';
      res.redirect('/relatorios');
    }
  }
};

module.exports = relatorioController;
