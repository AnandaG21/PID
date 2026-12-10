const db = require('../utils/db');

class Turma {
  static async create(data) {
    const { nome, curso_id, professor_id, capacidade_maxima = 10, periodo = 'manha', nivel,
            faixa_etaria, dia_semana, horario_inicio, horario_fim, status = 'ativa' } = data;
    const sql = `
      INSERT INTO turmas (nome, curso_id, professor_id, capacidade_maxima, periodo,
        nivel, faixa_etaria, dia_semana, horario_inicio, horario_fim, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id
    `;
    const [rows] = await db.query(sql, [nome, curso_id, professor_id, capacidade_maxima,
      periodo, nivel||null, faixa_etaria||null, dia_semana||null,
      horario_inicio||null, horario_fim||null, status]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT t.*, c.nome as curso_nome, c.valor as curso_valor, p.nome as professor_nome
      FROM turmas t
      LEFT JOIN cursos c ON t.curso_id = c.id
      LEFT JOIN professores p ON t.professor_id = p.id
    `;
    const params = [];
    const conditions = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `t.${k}`;
        params.push(v); conditions.push(`${col} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY t.nome';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT t.*, c.nome as curso_nome, c.valor as curso_valor,
             p.nome as professor_nome, p.email as professor_email
      FROM turmas t
      LEFT JOIN cursos c ON t.curso_id = c.id
      LEFT JOIN professores p ON t.professor_id = p.id
      WHERE t.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = ['nome','curso_id','professor_id','capacidade_maxima','periodo',
      'nivel','faixa_etaria','dia_semana','horario_inicio','horario_fim','status'];
    const fields = []; const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) {
        const val = typeof data[k] === 'string' ? (data[k].trim() === '' ? null : data[k].trim()) : data[k];
        params.push(val);
        fields.push(`${k} = $${params.length}`);
      }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(
      `UPDATE turmas SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM turmas WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }

  static async count(options = {}) {
    let sql = 'SELECT COUNT(*) as total FROM turmas';
    const params = [];
    if (options.where) {
      const conds = [];
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conds.push(`${k} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    const [rows] = await db.query(sql, params);
    return parseInt(rows[0].total);
  }

  // Conta alunos matriculados na turma
  static async contarAlunos(turmaId) {
    const [rows] = await db.query(
      `SELECT COUNT(*) as total FROM matriculas WHERE turma_id = $1 AND status = 'ativa'`, [turmaId]);
    return parseInt(rows[0].total);
  }

  // Verifica se tem vagas
  static async temVagas(turmaId) {
    const turma = await Turma.findByPk(turmaId);
    if (!turma) return false;
    const matriculados = await Turma.contarAlunos(turmaId);
    return matriculados < turma.capacidade_maxima;
  }

  // Lista alunos de uma turma
  static async getAlunos(turmaId) {
    const [rows] = await db.query(`
      SELECT a.*, COALESCE(NULLIF(a.nome_social, ''), a.nome) AS nome_exibicao,
             m.id as matricula_id, m.numero as matricula_numero,
             m.status as matricula_status, m.data_matricula
      FROM alunos a
      INNER JOIN matriculas m ON a.id = m.aluno_id
      WHERE m.turma_id = $1 AND m.status = 'ativa'
      ORDER BY COALESCE(NULLIF(a.nome_social, ''), a.nome)
    `, [turmaId]);
    return rows;
  }
}

Turma.modelName = 'Turma';
module.exports = Turma;
