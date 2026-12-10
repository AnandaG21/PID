const db = require('../utils/db');

class Curso {
  static async create(data) {
    const { nome, descricao, nivel, duracao, carga_horaria, valor, faixa_etaria, status = 'ativo' } = data;
    const sql = `
      INSERT INTO cursos (nome, descricao, nivel, duracao, carga_horaria, valor, faixa_etaria, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id
    `;
    const [rows] = await db.query(sql, [nome, descricao||null, nivel||null, duracao||null,
      carga_horaria||null, valor||null, faixa_etaria||null, status]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = 'SELECT * FROM cursos';
    const params = [];
    const conditions = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conditions.push(`${k} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY nome';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query('SELECT * FROM cursos WHERE id = $1', [id]);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = ['nome','descricao','nivel','duracao','carga_horaria','valor','faixa_etaria','status'];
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
    const [, meta] = await db.query(`UPDATE cursos SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM cursos WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }

  static async count(options = {}) {
    let sql = 'SELECT COUNT(*) as total FROM cursos';
    const params = [];
    if (options.where) {
      const conditions = [];
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conditions.push(`${k} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    const [rows] = await db.query(sql, params);
    return parseInt(rows[0].total);
  }
}

Curso.modelName = 'Curso';
module.exports = Curso;
