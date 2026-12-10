const db = require('../utils/db');

class Usuario {
  static async create(data) {
    const { nome, email, senha, perfil, ativo = true, trocar_senha = false } = data;
    const sql = `
      INSERT INTO usuarios (nome, email, senha, perfil, ativo, trocar_senha)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id
    `;
    const [rows] = await db.query(sql, [nome, email, senha, perfil, ativo, trocar_senha]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = 'SELECT id, nome, email, perfil, ativo, trocar_senha, created_at FROM usuarios';
    const params = [];
    const conditions = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conditions.push(`${k} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY nome';
    if (options.limit) { params.push(options.limit); sql += ` LIMIT $${params.length}`; }
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query('SELECT * FROM usuarios WHERE id = $1', [id]);
    return rows[0] || null;
  }

  static async findOne(options = {}) {
    // Inclui senha para autenticação
    let sql = 'SELECT * FROM usuarios';
    const params = [];
    const conditions = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conditions.push(`${k} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' LIMIT 1';
    const [rows] = await db.query(sql, params);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = ['nome', 'email', 'senha', 'perfil', 'ativo', 'trocar_senha', 'reset_token', 'reset_token_expira'];
    const fields = [];
    const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) {
        params.push(data[k]);
        fields.push(`${k} = $${params.length}`);
      }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const sql = `UPDATE usuarios SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`;
    const [, meta] = await db.query(sql, params);
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM usuarios WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }
}

Usuario.modelName = 'Usuario';
module.exports = Usuario;
