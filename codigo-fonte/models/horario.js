const db = require('../utils/db');

class Horario {
  static async create(data) {
    const { turma_id, professor_id, dia_semana, horario_inicio, horario_fim } = data;
    const sql = `
      INSERT INTO horarios (turma_id, professor_id, dia_semana, horario_inicio, horario_fim)
      VALUES ($1,$2,$3,$4,$5) RETURNING id
    `;
    const [rows] = await db.query(sql, [turma_id, professor_id, dia_semana, horario_inicio, horario_fim]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT h.*, t.nome as turma_nome, p.nome as professor_nome, c.nome as curso_nome
      FROM horarios h
      INNER JOIN turmas t ON h.turma_id = t.id
      INNER JOIN professores p ON h.professor_id = p.id
      INNER JOIN cursos c ON t.curso_id = c.id
    `;
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `h.${k}`;
        params.push(v); conds.push(`${col} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' ORDER BY h.dia_semana, h.horario_inicio';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT h.*, t.nome as turma_nome, p.nome as professor_nome, c.nome as curso_nome
      FROM horarios h
      INNER JOIN turmas t ON h.turma_id = t.id
      INNER JOIN professores p ON h.professor_id = p.id
      INNER JOIN cursos c ON t.curso_id = c.id
      WHERE h.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM horarios WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }

  // Verifica conflito de professor no mesmo horário
  static async verificarConflitoProfessor(professor_id, dia_semana, horario_inicio, horario_fim, excludeId = null) {
    let sql = `
      SELECT id FROM horarios
      WHERE professor_id = $1 AND dia_semana = $2
        AND NOT (horario_fim <= $3 OR horario_inicio >= $4)
    `;
    const params = [professor_id, dia_semana, horario_inicio, horario_fim];
    if (excludeId) { params.push(excludeId); sql += ` AND id != $${params.length}`; }
    const [rows] = await db.query(sql, params);
    return rows.length > 0;
  }

}

Horario.modelName = 'Horario';
module.exports = Horario;
