const db = require('../utils/db');

class Mensalidade {
  static async create(data) {
    const { matricula_id, aluno_id, mes_referencia, ano_referencia, valor,
            vencimento, status = 'pendente', observacoes } = data;
    const sql = `
      INSERT INTO mensalidades (matricula_id, aluno_id, mes_referencia, ano_referencia,
        valor, vencimento, status, observacoes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id
    `;
    const [rows] = await db.query(sql, [matricula_id, aluno_id, mes_referencia,
      ano_referencia, valor, vencimento, status, observacoes||null]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = `
      SELECT ms.*, a.nome as aluno_nome, a.ra as aluno_ra,
             mt.numero as matricula_numero, t.nome as turma_nome, c.nome as curso_nome
      FROM mensalidades ms
      INNER JOIN alunos a ON ms.aluno_id = a.id
      INNER JOIN matriculas mt ON ms.matricula_id = mt.id
      INNER JOIN turmas t ON mt.turma_id = t.id
      INNER JOIN cursos c ON t.curso_id = c.id
    `;
    const params = [];
    const conds = [];
    if (options.where) {
      for (const [k, v] of Object.entries(options.where)) {
        const col = k.includes('.') ? k : `ms.${k}`;
        params.push(v); conds.push(`${col} = $${params.length}`);
      }
      if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
    }
    sql += ' ORDER BY ms.vencimento DESC';
    if (options.limit) { params.push(options.limit); sql += ` LIMIT $${params.length}`; }
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query(`
      SELECT ms.*, a.nome as aluno_nome, a.ra as aluno_ra, a.email as aluno_email,
             a.cpf as aluno_cpf, a.endereco as aluno_endereco, a.numero as aluno_numero,
             a.bairro as aluno_bairro, a.cidade as aluno_cidade, a.estado as aluno_estado, a.cep as aluno_cep,
             a.responsavel as aluno_responsavel, a.cpf_responsavel as aluno_cpf_responsavel,
             a.email_responsavel as aluno_email_responsavel,
             mt.numero as matricula_numero, t.nome as turma_nome, c.nome as curso_nome
      FROM mensalidades ms
      INNER JOIN alunos a ON ms.aluno_id = a.id
      INNER JOIN matriculas mt ON ms.matricula_id = mt.id
      INNER JOIN turmas t ON mt.turma_id = t.id
      INNER JOIN cursos c ON t.curso_id = c.id
      WHERE ms.id = $1
    `, [id]);
    return rows[0] || null;
  }

  static async update(data, options) {
    const allowed = [
      'data_pagamento', 'valor_pago', 'metodo_pagamento', 'status',
      'observacoes', 'vencimento', 'valor', 'gateway_ref',
      'pix_copia_cola', 'pix_qrcode_base64', 'payment_url'
    ];
    const fields = []; const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) { params.push(data[k]); fields.push(`${k} = $${params.length}`); }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(
      `UPDATE mensalidades SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  // Atualiza status de vencidas automaticamente (no fuso de Brasília)
  static async atualizarVencidas() {
    const [, meta] = await db.query(`
      UPDATE mensalidades SET status = 'vencido', updated_at = NOW()
      WHERE status = 'pendente'
        AND vencimento < (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
    `);
    return meta.rowCount;
  }

  // Resumo financeiro
  static async resumo(filtros = {}) {
    let where = 'WHERE 1=1';
    const params = [];
    if (filtros.mes) { params.push(filtros.mes); where += ` AND ms.mes_referencia = $${params.length}`; }
    if (filtros.ano) { params.push(filtros.ano); where += ` AND ms.ano_referencia = $${params.length}`; }
    if (filtros.aluno_id) { params.push(filtros.aluno_id); where += ` AND ms.aluno_id = $${params.length}`; }
    const [rows] = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'pago')     as total_pagas,
        COUNT(*) FILTER (WHERE status = 'pendente') as total_pendentes,
        COUNT(*) FILTER (WHERE status = 'vencido')  as total_vencidas,
        COALESCE(SUM(COALESCE(valor_pago, valor)) FILTER (WHERE status = 'pago'), 0) as receita_recebida,
        COALESCE(SUM(valor)      FILTER (WHERE status IN ('pendente','vencido')), 0) as receita_pendente
      FROM mensalidades ms ${where}
    `, params);
    return rows[0];
  }

  static async count(options = {}) {
    let sql = 'SELECT COUNT(*) as total FROM mensalidades';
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

  // Extrai data de calendário YYYY-MM-DD sem deslocamento de fuso horário
  static extrairDataISO(valor) {
    if (!valor) return null;
    if (typeof valor === 'string') {
      const m = valor.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    }
    const d = valor instanceof Date ? valor : new Date(valor);
    if (Number.isNaN(d.getTime())) return null;
    if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  }

  // Calcula encargos por atraso (multa 2% + juros de 2% ao mês pro rata die, fuso America/Sao_Paulo)
  static calcularEncargos(mensalidade) {
    const valorOriginal = parseFloat(mensalidade.valor || 0);
    if (mensalidade.status === 'pago') {
      const pago = mensalidade.valor_pago !== null && mensalidade.valor_pago !== undefined
        ? parseFloat(mensalidade.valor_pago)
        : valorOriginal;
      return {
        estaVencido: false,
        diasAtraso: 0,
        valorOriginal,
        valorMulta: 0,
        valorJuros: 0,
        valorTotal: Number.isFinite(pago) ? pago : valorOriginal
      };
    }
    if (mensalidade.status === 'cancelado') {
      return {
        estaVencido: false,
        diasAtraso: 0,
        valorOriginal,
        valorMulta: 0,
        valorJuros: 0,
        valorTotal: valorOriginal
      };
    }

    const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const vencISO = Mensalidade.extrairDataISO(mensalidade.vencimento);

    if (!vencISO || vencISO >= hojeISO) {
      return {
        estaVencido: false,
        diasAtraso: 0,
        valorOriginal,
        valorMulta: 0,
        valorJuros: 0,
        valorTotal: valorOriginal
      };
    }

    const [hy, hm, hd] = hojeISO.split('-').map(Number);
    const [vy, vm, vd] = vencISO.split('-').map(Number);
    const diffMs = Date.UTC(hy, hm - 1, hd) - Date.UTC(vy, vm - 1, vd);
    const diasAtraso = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    const TAXA_MULTA = 0.02; // Multa única de 2%
    const TAXA_JUROS_MES = 0.02; // Juros de 2% ao mês (0,067% ao dia)

    const valorMulta = valorOriginal * TAXA_MULTA;
    const valorJuros = valorOriginal * (TAXA_JUROS_MES / 30) * diasAtraso;
    const valorTotal = Number((valorOriginal + valorMulta + valorJuros).toFixed(2));

    return {
      estaVencido: true,
      diasAtraso,
      valorOriginal,
      valorMulta: Number(valorMulta.toFixed(2)),
      valorJuros: Number(valorJuros.toFixed(2)),
      valorTotal
    };
  }
}

Mensalidade.modelName = 'Mensalidade';
module.exports = Mensalidade;
