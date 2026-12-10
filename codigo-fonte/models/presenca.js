const db = require('../utils/db');

class Presenca {
  static async create(data) {
    const { diario_id, aluno_id, turma_id, data_aula, situacao = 'presente', justificativa } = data;
    const sql = `
      INSERT INTO presencas (diario_id, aluno_id, turma_id, data_aula, situacao, justificativa)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (diario_id, aluno_id) DO UPDATE
        SET situacao = EXCLUDED.situacao, justificativa = EXCLUDED.justificativa
      RETURNING id
    `;
    const [rows] = await db.query(sql, [diario_id, aluno_id, turma_id, data_aula, situacao, justificativa||null]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT pr.*, a.nome as aluno_nome, a.ra as aluno_ra,
             t.nome as turma_nome, d.data_aula as diario_data
      FROM presencas pr
      INNER JOIN alunos a ON pr.aluno_id = a.id
      INNER JOIN turmas t ON pr.turma_id = t.id
      INNER JOIN diario_classe d ON pr.diario_id = d.id
    `;
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `pr.${k}`;
        params.push(v); conds.push(`${col} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' ORDER BY pr.data_aula DESC, a.nome';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByDiario(diarioId) {
    const [rows] = await db.query(`
      SELECT pr.*, a.nome as aluno_nome, a.ra as aluno_ra
      FROM presencas pr
      INNER JOIN alunos a ON pr.aluno_id = a.id
      WHERE pr.diario_id = $1
      ORDER BY a.nome
    `, [diarioId]);
    return rows;
  }

  // Resumo de frequência de um aluno em uma turma
  static async resumoAluno(alunoId, turmaId) {
    const [rows] = await db.query(`
      SELECT
        COUNT(*) as total_aulas,
        COUNT(*) FILTER (WHERE situacao = 'presente')   as presencas,
        COUNT(*) FILTER (WHERE situacao = 'ausente')    as faltas,
        COUNT(*) FILTER (WHERE situacao = 'justificado') as justificados
      FROM presencas
      WHERE aluno_id = $1 AND turma_id = $2
    `, [alunoId, turmaId]);
    const r = rows[0];
    const total = parseInt(r.total_aulas) || 0;
    const presencas = parseInt(r.presencas) || 0;
    return {
      total_aulas: total,
      presencas,
      faltas: parseInt(r.faltas) || 0,
      justificados: parseInt(r.justificados) || 0,
      percentual: total > 0 ? ((presencas / total) * 100).toFixed(1) : '0.0'
    };
  }
}

Presenca.modelName = 'Presenca';
module.exports = Presenca;
