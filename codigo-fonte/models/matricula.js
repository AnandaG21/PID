const db = require('../utils/db');

class Matricula {
  static async create(data) {
    const { numero, aluno_id, turma_id, data_matricula, valor_mensalidade,
            dia_vencimento = 10, status = 'ativa', observacoes } = data;
    const sql = `
      INSERT INTO matriculas (numero, aluno_id, turma_id, data_matricula,
        valor_mensalidade, dia_vencimento, status, observacoes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id
    `;
    const hojeBR = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const [rows] = await db.query(sql, [numero, aluno_id, turma_id,
      data_matricula || hojeBR,
      valor_mensalidade||null, dia_vencimento, status, observacoes||null]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT m.*, a.nome as aluno_nome, a.ra as aluno_ra,
             t.nome as turma_nome, c.nome as curso_nome, p.nome as professor_nome
      FROM matriculas m
      INNER JOIN alunos a ON m.aluno_id = a.id
      INNER JOIN turmas t ON m.turma_id = t.id
      INNER JOIN cursos c ON t.curso_id = c.id
      INNER JOIN professores p ON t.professor_id = p.id
    `;
    const params = [];
    const conditions = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `m.${k}`;
        params.push(v); conditions.push(`${col} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY m.created_at DESC';
    if (options.limit) { params.push(options.limit); sql += ` LIMIT $${params.length}`; }
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT m.*, a.nome as aluno_nome, a.ra as aluno_ra, a.email as aluno_email,
             a.telefone as aluno_telefone, a.data_nascimento as aluno_nascimento,
             t.nome as turma_nome, t.dia_semana, t.horario_inicio, t.horario_fim,
             c.nome as curso_nome, c.valor as curso_valor,
             p.nome as professor_nome, p.email as professor_email,
             t.periodo
      FROM matriculas m
      INNER JOIN alunos a ON m.aluno_id = a.id
      INNER JOIN turmas t ON m.turma_id = t.id
      INNER JOIN cursos c ON t.curso_id = c.id
      INNER JOIN professores p ON t.professor_id = p.id
      WHERE m.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async findOne(options = {}) {
    let sql = 'SELECT * FROM matriculas';
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conds.push(`${k} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' LIMIT 1';
    const [rows] = await db.query(sql, params);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = ['valor_mensalidade','dia_vencimento','status','observacoes'];
    const fields = []; const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) { params.push(data[k]); fields.push(`${k} = $${params.length}`); }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(
      `UPDATE matriculas SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  // Gera próximo número de matrícula (ordenação numérica segura após 9999)
  static async gerarNumero() {
    const ano = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 4));
    const [rows] = await db.query(
      `SELECT numero FROM matriculas WHERE numero LIKE $1 ORDER BY LENGTH(numero) DESC, numero DESC LIMIT 1`,
      [`MAT${ano}%`]);
    if (rows.length === 0) return `MAT${ano}0001`;
    const num = parseInt(rows[0].numero.replace(`MAT${ano}`, ''), 10) || 0;
    return `MAT${ano}${String(num + 1).padStart(4, '0')}`;
  }

  static async count(options = {}) {
    let sql = 'SELECT COUNT(*) as total FROM matriculas';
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
}

Matricula.modelName = 'Matricula';
module.exports = Matricula;
