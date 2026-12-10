const db = require('../utils/db');

class Boleto {
  static async create(data) {
    const {
      mensalidade_id, aluno_id, codigo, valor, vencimento, descricao,
      pdf_url, gateway_ref, codigo_barras, status = 'aberto'
    } = data;
    const sql = `
      INSERT INTO boletos (mensalidade_id, aluno_id, codigo, valor, vencimento, descricao, pdf_url, gateway_ref, codigo_barras, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id
    `;
    const [rows] = await db.query(sql, [
      mensalidade_id, aluno_id, codigo, valor, vencimento,
      descricao || null, pdf_url || null, gateway_ref || null, codigo_barras || null, status
    ]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT b.*, a.nome as aluno_nome, a.ra as aluno_ra,
             ms.mes_referencia, ms.ano_referencia, t.nome as turma_nome, c.nome as curso_nome
      FROM boletos b
      INNER JOIN alunos a ON b.aluno_id = a.id
      INNER JOIN mensalidades ms ON b.mensalidade_id = ms.id
      INNER JOIN matriculas mt ON ms.matricula_id = mt.id
      INNER JOIN turmas t ON mt.turma_id = t.id
      INNER JOIN cursos c ON t.curso_id = c.id
    `;
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `b.${k}`;
        params.push(v); conds.push(`${col} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' ORDER BY b.vencimento DESC';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT b.*, a.nome as aluno_nome, a.ra as aluno_ra, a.cpf as aluno_cpf,
             a.email as aluno_email, a.endereco as aluno_endereco, a.cidade as aluno_cidade,
             a.cep as aluno_cep, ms.mes_referencia, ms.ano_referencia,
             t.nome as turma_nome, c.nome as curso_nome
      FROM boletos b
      INNER JOIN alunos a ON b.aluno_id = a.id
      INNER JOIN mensalidades ms ON b.mensalidade_id = ms.id
      INNER JOIN matriculas mt ON ms.matricula_id = mt.id
      INNER JOIN turmas t ON mt.turma_id = t.id
      INNER JOIN cursos c ON t.curso_id = c.id
      WHERE b.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = ['status', 'pdf_url', 'gateway_ref', 'codigo_barras', 'valor', 'vencimento'];
    const fields = []; const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) { params.push(data[k]); fields.push(`${k} = $${params.length}`); }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(`UPDATE boletos SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  // Gera código único de boleto
  static gerarCodigo(mensalidadeId, alunoId) {
    const ts = Date.now().toString().slice(-8);
    return `SEM${String(alunoId).padStart(5,'0')}${String(mensalidadeId).padStart(6,'0')}${ts}`;
  }
}

Boleto.modelName = 'Boleto';
module.exports = Boleto;
