const db = require('../utils/db');

function hojeISOBR() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

function normalizarOpcional(valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor === 'string') {
    const limpo = valor.trim();
    return limpo === '' ? null : limpo;
  }
  return valor;
}

class Avaliacao {
  static async create(data) {
    await db.ensureAvaliacaoSchema();
    const {
      aluno_id, turma_id, professor_id, data_avaliacao, conceito, nota,
      evolucao_tecnica, evolucao_musical, dificuldades, pontos_positivos,
      recomendacao, observacoes
    } = data;
    const sql = `
      INSERT INTO avaliacoes (aluno_id, turma_id, professor_id, data_avaliacao, conceito, nota,
        evolucao_tecnica, evolucao_musical, dificuldades, pontos_positivos, recomendacao, observacoes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id
    `;
    const [rows] = await db.query(sql, [
      aluno_id,
      turma_id,
      professor_id,
      normalizarOpcional(data_avaliacao) || hojeISOBR(),
      normalizarOpcional(conceito),
      normalizarOpcional(nota),
      normalizarOpcional(evolucao_tecnica),
      normalizarOpcional(evolucao_musical),
      normalizarOpcional(dificuldades),
      normalizarOpcional(pontos_positivos),
      normalizarOpcional(recomendacao),
      normalizarOpcional(observacoes)
    ]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT av.*, a.nome as aluno_nome, a.ra as aluno_ra,
             t.nome as turma_nome, p.nome as professor_nome, c.nome as curso_nome
      FROM avaliacoes av
      INNER JOIN alunos a ON av.aluno_id = a.id
      INNER JOIN turmas t ON av.turma_id = t.id
      INNER JOIN professores p ON av.professor_id = p.id
      INNER JOIN cursos c ON t.curso_id = c.id
    `;
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `av.${k}`;
        params.push(v);
        conds.push(`${col} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' ORDER BY av.data_avaliacao DESC, av.id DESC';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT av.*, a.nome as aluno_nome, a.ra as aluno_ra,
             t.nome as turma_nome, p.nome as professor_nome, c.nome as curso_nome
      FROM avaliacoes av
      INNER JOIN alunos a ON av.aluno_id = a.id
      INNER JOIN turmas t ON av.turma_id = t.id
      INNER JOIN professores p ON av.professor_id = p.id
      INNER JOIN cursos c ON t.curso_id = c.id
      WHERE av.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async update(data, options) {
    await db.ensureAvaliacaoSchema();
    const allowed = [
      'conceito', 'nota', 'evolucao_tecnica', 'evolucao_musical',
      'dificuldades', 'pontos_positivos', 'recomendacao', 'observacoes', 'data_avaliacao'
    ];
    const fields = [];
    const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) {
        const valor = k === 'data_avaliacao'
          ? (normalizarOpcional(data[k]) || hojeISOBR())
          : normalizarOpcional(data[k]);
        params.push(valor);
        fields.push(`${k} = $${params.length}`);
      }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(
      `UPDATE avaliacoes SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`,
      params
    );
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM avaliacoes WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }
}

Avaliacao.modelName = 'Avaliacao';
module.exports = Avaliacao;
