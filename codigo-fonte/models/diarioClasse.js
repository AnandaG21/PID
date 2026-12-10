const db = require('../utils/db');

class DiarioClasse {
  static async create(data) {
    const { turma_id, professor_id, data_aula, horario_inicio, horario_fim,
            conteudo, atividades, observacoes } = data;
    const sql = `
      INSERT INTO diario_classe (turma_id, professor_id, data_aula, horario_inicio,
        horario_fim, conteudo, atividades, observacoes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id
    `;
    const [rows] = await db.query(sql, [turma_id, professor_id, data_aula,
      horario_inicio||null, horario_fim||null, conteudo, atividades||null, observacoes||null]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT d.*, t.nome as turma_nome, p.nome as professor_nome, c.nome as curso_nome
      FROM diario_classe d
      INNER JOIN turmas t ON d.turma_id = t.id
      INNER JOIN professores p ON d.professor_id = p.id
      INNER JOIN cursos c ON t.curso_id = c.id
    `;
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `d.${k}`;
        params.push(v); conds.push(`${col} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' ORDER BY d.data_aula DESC';
    if (options.limit) { params.push(options.limit); sql += ` LIMIT $${params.length}`; }
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT d.*,
             COALESCE(d.horario_inicio, t.horario_inicio) as horario_inicio,
             COALESCE(d.horario_fim, t.horario_fim) as horario_fim,
             t.nome as turma_nome, p.nome as professor_nome, c.nome as curso_nome
      FROM diario_classe d
      INNER JOIN turmas t ON d.turma_id = t.id
      INNER JOIN professores p ON d.professor_id = p.id
      INNER JOIN cursos c ON t.curso_id = c.id
      WHERE d.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = ['data_aula','conteudo','atividades','observacoes','horario_inicio','horario_fim'];
    const fields = []; const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) {
        const val = (k === 'horario_inicio' || k === 'horario_fim' || k === 'data_aula') ? (data[k] || null) : data[k];
        if (k === 'data_aula' && !val) continue;
        params.push(val);
        fields.push(`${k} = $${params.length}`);
      }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(
      `UPDATE diario_classe SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM diario_classe WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }
}

DiarioClasse.modelName = 'DiarioClasse';
module.exports = DiarioClasse;
