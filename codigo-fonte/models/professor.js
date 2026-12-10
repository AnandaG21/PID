const db = require('../utils/db');

class Professor {
  static async create(data) {
    const { codigo, nome, cpf, rg, data_nascimento, email, telefone, endereco, numero,
            bairro, cidade, estado, cep, especialidades, observacoes, status = 'ativo', usuario_id } = data;
    const sql = `
      INSERT INTO professores (codigo, nome, cpf, rg, data_nascimento, email, telefone,
        endereco, numero, bairro, cidade, estado, cep, especialidades, observacoes, status, usuario_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      RETURNING id
    `;
    const [rows] = await db.query(sql, [codigo, nome, cpf||null, rg||null, data_nascimento||null,
      email||null, telefone||null, endereco||null, numero||null, bairro||null,
      cidade||null, estado||null, cep||null, especialidades||null, observacoes||null, status, usuario_id||null]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = 'SELECT * FROM professores';
    const params = [];
    const conditions = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        params.push(v); conditions.push(`${k} = $${params.length}`);
      }
      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    }
    if (options.search) {
      const idx = params.length + 1;
      const cond = `(nome ILIKE $${idx} OR codigo ILIKE $${idx} OR email ILIKE $${idx})`;
      sql += (conditions.length ? ' AND ' : ' WHERE ') + cond;
      params.push(`%${options.search}%`);
    }
    sql += ' ORDER BY nome';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query('SELECT * FROM professores WHERE id = $1', [id]);
    return rows[0] || null;
  }

  static async findOne(options = {}) {
    let sql = 'SELECT * FROM professores';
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
    const allowed = ['nome','cpf','rg','data_nascimento','email','telefone','endereco',
      'numero','bairro','cidade','estado','cep','especialidades','observacoes','status','usuario_id'];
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
      `UPDATE professores SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM professores WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }

  static async count(options = {}) {
    let sql = 'SELECT COUNT(*) as total FROM professores';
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

  // Gera próximo código de professor
  static async gerarCodigo() {
    const [rows] = await db.query(`SELECT codigo FROM professores ORDER BY id DESC LIMIT 1`);
    if (rows.length === 0) return 'PROF001';
    const num = parseInt(rows[0].codigo.replace('PROF', '')) || 0;
    return `PROF${String(num + 1).padStart(3, '0')}`;
  }

  // Busca cursos vinculados ao professor (diretamente ou através das suas turmas)
  static async getCursos(professorId) {
    const [rows] = await db.query(`
      SELECT DISTINCT c.* FROM cursos c
      LEFT JOIN professor_cursos pc ON c.id = pc.curso_id AND pc.professor_id = $1
      LEFT JOIN turmas t ON c.id = t.curso_id AND t.professor_id = $1
      WHERE pc.professor_id IS NOT NULL OR t.professor_id IS NOT NULL
      ORDER BY c.nome
    `, [professorId]);
    return rows;
  }

  // Vincula cursos ao professor
  static async setCursos(professorId, cursoIds = []) {
    await db.query('DELETE FROM professor_cursos WHERE professor_id = $1', [professorId]);
    for (const cid of cursoIds) {
      await db.query('INSERT INTO professor_cursos (professor_id, curso_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [professorId, cid]);
    }
  }
}

Professor.modelName = 'Professor';
module.exports = Professor;
