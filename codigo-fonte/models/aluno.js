const db = require('../utils/db');

class Aluno {
  static async create(data) {
    await db.ensureAlunoFotoSchema();
    const { ra, nome, nome_social, cpf, rg, data_nascimento, genero, nacionalidade,
            cidade_nascimento, estado_nascimento, email, telefone, endereco, numero,
            bairro, cidade, estado, cep, ponto_referencia, responsavel, parentesco_responsavel,
            cpf_responsavel, rg_responsavel, telefone_responsavel, email_responsavel,
            contato_recado_responsavel, responsavel_2, parentesco_responsavel_2,
            cpf_responsavel_2, rg_responsavel_2, telefone_responsavel_2, email_responsavel_2,
            contato_recado_responsavel_2, escola_atual, escolaridade, serie_escolar,
            turno_escolar, situacao_escolar, foto_url,
            autoriza_acompanhamento_medico, autoriza_saida_desacompanhada,
            autoriza_uso_imagem_voz, autoriza_whatsapp_email, observacoes,
            status = 'ativo', usuario_id } = data;
    const autorizado = valor => ['sim', 'true', '1', true].includes(valor);
    const sql = `
      INSERT INTO alunos (ra, nome, nome_social, cpf, rg, data_nascimento, genero,
        nacionalidade, cidade_nascimento, estado_nascimento, email, telefone,
        endereco, numero, bairro, cidade, estado, cep, ponto_referencia, responsavel,
        parentesco_responsavel, cpf_responsavel, rg_responsavel, telefone_responsavel,
        email_responsavel, contato_recado_responsavel, responsavel_2,
        parentesco_responsavel_2, cpf_responsavel_2, rg_responsavel_2,
        telefone_responsavel_2, email_responsavel_2, contato_recado_responsavel_2,
        escola_atual, escolaridade, serie_escolar, turno_escolar, situacao_escolar,
        foto_url, autoriza_acompanhamento_medico,
        autoriza_saida_desacompanhada, autoriza_uso_imagem_voz,
        autoriza_whatsapp_email, observacoes, status, usuario_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46)
      RETURNING id
    `;
    const [rows] = await db.query(sql, [
      ra, nome, nome_social||null, cpf||null, rg||null, data_nascimento||null,
      genero||null, nacionalidade||null, cidade_nascimento||null, estado_nascimento||null,
      email||null, telefone||null, endereco||null, numero||null, bairro||null,
      cidade||null, estado||null, cep||null, ponto_referencia||null, responsavel||null,
      parentesco_responsavel||null, cpf_responsavel||null, rg_responsavel||null,
      telefone_responsavel||null, email_responsavel||null, contato_recado_responsavel||null,
      responsavel_2||null, parentesco_responsavel_2||null, cpf_responsavel_2||null,
      rg_responsavel_2||null, telefone_responsavel_2||null, email_responsavel_2||null,
      contato_recado_responsavel_2||null, escola_atual||null, escolaridade||null,
      serie_escolar||null, turno_escolar||null, situacao_escolar||null, foto_url||null,
      autorizado(autoriza_acompanhamento_medico), autorizado(autoriza_saida_desacompanhada),
      autorizado(autoriza_uso_imagem_voz), autorizado(autoriza_whatsapp_email),
      observacoes||null, status, usuario_id||null
    ]);
    return { ...data, id: rows[0].id };
  }

  static async findAll(options = {}) {
    let sql = 'SELECT * FROM alunos';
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
      const cond = `(nome ILIKE $${idx} OR ra ILIKE $${idx} OR cpf ILIKE $${idx} OR email ILIKE $${idx})`;
      sql += (conditions.length ? ' AND ' : ' WHERE ') + cond;
      params.push(`%${options.search}%`);
    }
    sql += ' ORDER BY nome';
    if (options.limit) { params.push(options.limit); sql += ` LIMIT $${params.length}`; }
    if (options.offset) { params.push(options.offset); sql += ` OFFSET $${params.length}`; }
    const [rows] = await db.query(sql, params);
    return rows;
  }

  static async findByPk(id) {
    const [rows] = await db.query('SELECT * FROM alunos WHERE id = $1', [id]);
    return rows[0] || null;
  }

  static async findOne(options = {}) {
    let sql = 'SELECT * FROM alunos';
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
    await db.ensureAlunoFotoSchema();
    const allowed = ['nome','nome_social','cpf','rg','data_nascimento','genero','nacionalidade',
      'cidade_nascimento','estado_nascimento','email','telefone','endereco','numero','bairro',
      'cidade','estado','cep','ponto_referencia','responsavel','parentesco_responsavel',
      'cpf_responsavel','rg_responsavel','telefone_responsavel','email_responsavel',
      'contato_recado_responsavel','responsavel_2','parentesco_responsavel_2',
      'cpf_responsavel_2','rg_responsavel_2','telefone_responsavel_2','email_responsavel_2',
      'contato_recado_responsavel_2','escola_atual','escolaridade','serie_escolar',
      'turno_escolar','situacao_escolar','foto_url',
      'autoriza_acompanhamento_medico','autoriza_saida_desacompanhada',
      'autoriza_uso_imagem_voz','autoriza_whatsapp_email','observacoes','status','usuario_id'];
    const fields = []; const params = [];
    for (const k of allowed) {
      if (data[k] !== undefined) {
        const isAutorizacao = k.startsWith('autoriza_');
        let value;
        if (isAutorizacao) {
          value = ['sim', 'true', '1', true].includes(data[k]);
        } else if (typeof data[k] === 'string') {
          const limpo = data[k].trim();
          value = limpo === '' ? null : limpo;
        } else {
          value = data[k];
        }
        params.push(value); fields.push(`${k} = $${params.length}`);
      }
    }
    if (!fields.length) return [0];
    params.push(options.where.id);
    const [, meta] = await db.query(
      `UPDATE alunos SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
    return [meta.rowCount];
  }

  static async destroy(options) {
    const [, meta] = await db.query('DELETE FROM alunos WHERE id = $1', [options.where.id]);
    return meta.rowCount > 0;
  }

  static async count(options = {}) {
    let sql = 'SELECT COUNT(*) as total FROM alunos';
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

  // Gera próximo RA automaticamente (ordenação numérica segura após 999)
  static async gerarRA() {
    const ano = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 4));
    const [rows] = await db.query(
      `SELECT ra FROM alunos WHERE ra LIKE $1 ORDER BY LENGTH(ra) DESC, ra DESC LIMIT 1`,
      [`RA${ano}%`]
    );
    if (rows.length === 0) return `RA${ano}001`;
    const ultimo = parseInt(rows[0].ra.replace(`RA${ano}`, ''), 10) || 0;
    return `RA${ano}${String(ultimo + 1).padStart(3, '0')}`;
  }
}

Aluno.modelName = 'Aluno';
module.exports = Aluno;
