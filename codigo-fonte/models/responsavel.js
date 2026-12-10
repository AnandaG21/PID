const db = require('../utils/db');

class Responsavel {
  static async alunosDoUsuario(usuarioId) {
    const [rows] = await db.query(`
      SELECT a.*
      FROM responsavel_alunos ra
      JOIN alunos a ON a.id = ra.aluno_id
      WHERE ra.responsavel_id = $1
      ORDER BY a.nome
    `, [usuarioId]);
    return rows;
  }

  static async podeAcessarAluno(usuarioId, alunoId) {
    const [rows] = await db.query(
      'SELECT 1 FROM responsavel_alunos WHERE responsavel_id = $1 AND aluno_id = $2',
      [usuarioId, alunoId]
    );
    return rows.length > 0;
  }
}

module.exports = Responsavel;
