const Matricula = require('../models/matricula');
const Aluno = require('../models/aluno');
const Turma = require('../models/turma');
const Curso = require('../models/curso');
const Mensalidade = require('../models/mensalidade');
const Usuario = require('../models/usuario');
const uploadAlunoFoto = require('../middleware/uploadAlunoFoto');
const bcrypt = require('bcryptjs');
const db = require('../utils/db');

async function listarTurmasAtivasComVagas() {
  const [rows] = await db.query(`
    SELECT t.*, c.nome as curso_nome, c.valor as curso_valor, p.nome as professor_nome,
           GREATEST(0, t.capacidade_maxima - COUNT(m.id) FILTER (WHERE m.status = 'ativa'))::int as vagas
    FROM turmas t
    LEFT JOIN cursos c ON t.curso_id = c.id
    LEFT JOIN professores p ON t.professor_id = p.id
    LEFT JOIN matriculas m ON m.turma_id = t.id
    WHERE t.status = 'ativa'
    GROUP BY t.id, c.nome, c.valor, p.nome
    ORDER BY t.nome
  `);
  return rows;
}

const matriculaController = {

  listar: async (req, res) => {
    try {
      const { status, search } = req.query;
      let sql = `
        SELECT m.*, a.nome as aluno_nome, a.ra as aluno_ra,
               t.nome as turma_nome, c.nome as curso_nome, p.nome as professor_nome
        FROM matriculas m
        JOIN alunos a ON m.aluno_id = a.id
        JOIN turmas t ON m.turma_id = t.id
        JOIN cursos c ON t.curso_id = c.id
        JOIN professores p ON t.professor_id = p.id
        WHERE 1=1
      `;
      const params = [];
      if (status) { params.push(status); sql += ` AND m.status = $${params.length}`; }
      if (search) { params.push(`%${search}%`); sql += ` AND (a.nome ILIKE $${params.length} OR m.numero ILIKE $${params.length} OR a.ra ILIKE $${params.length})`; }
      sql += ' ORDER BY m.created_at DESC';
      const [matriculas] = await db.query(sql, params);
      res.render('matriculas/index', { title: 'Matrículas', matriculas, statusFiltro: status||'', search: search||'' });
    } catch (err) {
      req.session.error = 'Erro ao listar matrículas.';
      res.redirect('/dashboard');
    }
  },

  novo: async (req, res) => {
    try {
      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      const turmas = await listarTurmasAtivasComVagas();
      res.render('matriculas/form', { title: 'Nova Matrícula', cursos, turmas });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar formulário de matrícula.';
      res.redirect('/matriculas');
    }
  },

  criar: async (req, res) => {
    let alunoCriado = null;
    let usuarioCriado = null;
    let responsavelCriado = null;
    let responsavel2Criado = null;
    try {
      const { turma_id, valor_mensalidade, dia_vencimento, data_matricula,
              gerar_mensalidades, qtd_parcelas, nome, cpf, rg, data_nascimento,
              nome_social, genero, nacionalidade, cidade_nascimento, estado_nascimento,
              email, telefone, endereco, numero: numeroEndereco, bairro, cidade,
              estado, cep, ponto_referencia, responsavel, parentesco_responsavel,
              cpf_responsavel, rg_responsavel, telefone_responsavel, email_responsavel,
              contato_recado_responsavel, responsavel_2, parentesco_responsavel_2,
              cpf_responsavel_2, rg_responsavel_2, telefone_responsavel_2,
              email_responsavel_2, contato_recado_responsavel_2, escola_atual,
              escolaridade, serie_escolar, turno_escolar, situacao_escolar,
              criar_acesso_responsavel, criar_acesso_responsavel_2, autorizacao_medica,
              autorizacao_saida, autorizacao_imagem_voz, autorizacao_whatsapp_email,
              observacoes, status } = req.body;

      const emailNormalizado = email?.toLowerCase().trim();
      const senhaInicial = cpf?.replace(/\D/g, '');
      const responsaveisParaAcesso = [
        { criar: criar_acesso_responsavel === '1', nome: responsavel,
          email: email_responsavel?.toLowerCase().trim(), cpf: cpf_responsavel?.replace(/\D/g, '') },
        { criar: criar_acesso_responsavel_2 === '1', nome: responsavel_2,
          email: email_responsavel_2?.toLowerCase().trim(), cpf: cpf_responsavel_2?.replace(/\D/g, '') }
      ];
      const criarAcessoResponsavel = responsaveisParaAcesso[0].criar;
      const emailResponsavel = responsaveisParaAcesso[0].email;
      const senhaInicialResponsavel = responsaveisParaAcesso[0].cpf;

      if (!nome?.trim() || !emailNormalizado || !senhaInicial) {
        req.session.error = 'Informe nome, e-mail e CPF do aluno. O e-mail será o acesso e o CPF será a senha inicial.';
        return res.redirect('/matriculas/nova');
      }

      if (senhaInicial.length !== 11) {
        req.session.error = 'Informe um CPF válido com 11 dígitos.';
        return res.redirect('/matriculas/nova');
      }

      const contaExistente = await Usuario.findOne({ where: { email: emailNormalizado } });
      if (contaExistente) {
        req.session.error = 'Já existe uma conta de acesso com este e-mail.';
        return res.redirect('/matriculas/nova');
      }

      let contaResponsavelExistente = null;
      if (criarAcessoResponsavel) {
        if (!responsavel?.trim() || !emailResponsavel || !senhaInicialResponsavel) {
          req.session.error = 'Para criar o acesso do responsável, informe nome, e-mail e CPF dele.';
          return res.redirect('/matriculas/nova');
        }
        if (senhaInicialResponsavel.length !== 11) {
          req.session.error = 'Informe um CPF válido com 11 dígitos para o responsável.';
          return res.redirect('/matriculas/nova');
        }
        if (emailResponsavel === emailNormalizado) {
          req.session.error = 'O responsável precisa usar um e-mail diferente do e-mail do aluno.';
          return res.redirect('/matriculas/nova');
        }

        contaResponsavelExistente = await Usuario.findOne({ where: { email: emailResponsavel } });
        if (contaResponsavelExistente && contaResponsavelExistente.perfil !== 'responsavel') {
          req.session.error = 'Este e-mail já está em uso por outra conta do sistema.';
          return res.redirect('/matriculas/nova');
        }
      }

      let contaResponsavel2Existente = null;
      if (responsaveisParaAcesso[1].criar) {
        const responsavel2 = responsaveisParaAcesso[1];
        if (!responsavel2.nome?.trim() || !responsavel2.email || !responsavel2.cpf) {
          req.session.error = 'Para criar o acesso do segundo responsável, informe nome, e-mail e CPF.';
          return res.redirect('/matriculas/nova');
        }
        if (responsavel2.cpf.length !== 11) {
          req.session.error = 'Informe um CPF válido com 11 dígitos para o segundo responsável.';
          return res.redirect('/matriculas/nova');
        }
        if (responsavel2.email === emailNormalizado || responsavel2.email === emailResponsavel) {
          req.session.error = 'Cada pessoa precisa usar um e-mail diferente para acessar o sistema.';
          return res.redirect('/matriculas/nova');
        }
        contaResponsavel2Existente = await Usuario.findOne({ where: { email: responsavel2.email } });
        if (contaResponsavel2Existente && contaResponsavel2Existente.perfil !== 'responsavel') {
          req.session.error = 'O e-mail do segundo responsável já está em uso por outra conta.';
          return res.redirect('/matriculas/nova');
        }
      }

      // Verifica se turma tem vagas
      const temVagas = await Turma.temVagas(turma_id);
      if (!temVagas) {
        req.session.error = 'Esta turma não possui mais vagas disponíveis.';
        return res.redirect('/matriculas/nova');
      }

      // O aluno nasce no processo de matrícula; o RA é gerado automaticamente.
      const ra = await Aluno.gerarRA();
      const aluno = await Aluno.create({
        ra, nome: nome.trim(), nome_social, cpf, rg, data_nascimento, genero, nacionalidade,
        cidade_nascimento, estado_nascimento, email: emailNormalizado, telefone,
        endereco, numero: numeroEndereco, bairro, cidade, estado, cep, ponto_referencia,
        responsavel, parentesco_responsavel, cpf_responsavel, rg_responsavel,
        telefone_responsavel, email_responsavel, contato_recado_responsavel,
        responsavel_2, parentesco_responsavel_2, cpf_responsavel_2, rg_responsavel_2,
        telefone_responsavel_2, email_responsavel_2, contato_recado_responsavel_2,
        escola_atual, escolaridade, serie_escolar, turno_escolar, situacao_escolar,
        foto_url: req.file ? uploadAlunoFoto.arquivoParaDataUrl(req.file) : null,
        autoriza_acompanhamento_medico: autorizacao_medica === 'sim',
        autoriza_saida_desacompanhada: autorizacao_saida === 'sim',
        autoriza_uso_imagem_voz: autorizacao_imagem_voz === 'sim',
        autoriza_whatsapp_email: autorizacao_whatsapp_email === 'sim',
        observacoes, status: status || 'ativo'
      });
      alunoCriado = aluno;

      // O acesso do aluno é criado junto com a matrícula.
      const senhaHash = await bcrypt.hash(senhaInicial, 10);
      const usuario = await Usuario.create({
        nome: nome.trim(), email: emailNormalizado, senha: senhaHash,
        perfil: 'aluno', trocar_senha: true
      });
      usuarioCriado = usuario;
      await Aluno.update({ usuario_id: usuario.id }, { where: { id: aluno.id } });

      // Um responsável já cadastrado pode ser vinculado a mais de um aluno.
      let contaResponsavel = contaResponsavelExistente;
      if (criarAcessoResponsavel && !contaResponsavel) {
        const senhaHashResponsavel = await bcrypt.hash(senhaInicialResponsavel, 10);
        contaResponsavel = await Usuario.create({
          nome: responsavel.trim(), email: emailResponsavel, senha: senhaHashResponsavel,
          perfil: 'responsavel', trocar_senha: true
        });
        responsavelCriado = contaResponsavel;
      }
      if (contaResponsavel) {
        await db.query(
          'INSERT INTO responsavel_alunos (responsavel_id, aluno_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [contaResponsavel.id, aluno.id]
        );
      }

      let contaResponsavel2 = contaResponsavel2Existente;
      if (responsaveisParaAcesso[1].criar && !contaResponsavel2) {
        const responsavel2 = responsaveisParaAcesso[1];
        contaResponsavel2 = await Usuario.create({
          nome: responsavel2.nome.trim(), email: responsavel2.email,
          senha: await bcrypt.hash(responsavel2.cpf, 10), perfil: 'responsavel', trocar_senha: true
        });
        responsavel2Criado = contaResponsavel2;
      }
      if (contaResponsavel2) {
        await db.query(
          'INSERT INTO responsavel_alunos (responsavel_id, aluno_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [contaResponsavel2.id, aluno.id]
        );
      }

      const numero = await Matricula.gerarNumero();
      const matricula = await Matricula.create({
        numero, aluno_id: aluno.id, turma_id, data_matricula,
        valor_mensalidade: valor_mensalidade || null,
        dia_vencimento: dia_vencimento || 10
      });

      // Gera mensalidades se solicitado
      if (gerar_mensalidades && valor_mensalidade && qtd_parcelas) {
        const parcelas = Math.max(1, parseInt(qtd_parcelas, 10) || 1);
        const dia = Math.min(28, Math.max(1, parseInt(dia_vencimento, 10) || 10));
        const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
        const [anoBase, mesBase] = hojeISO.split('-').map(Number);
        for (let i = 0; i < parcelas; i++) {
          const d = new Date(Date.UTC(anoBase, (mesBase - 1) + i, dia));
          const mesRef = d.getUTCMonth() + 1;
          const anoRef = d.getUTCFullYear();
          const vencISO = `${anoRef}-${String(mesRef).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
          try {
            await Mensalidade.create({
              matricula_id: matricula.id,
              aluno_id: aluno.id,
              mes_referencia: mesRef,
              ano_referencia: anoRef,
              valor: Number(parseFloat(valor_mensalidade).toFixed(2)),
              vencimento: vencISO
            });
          } catch (e) {
            // Ignora duplicatas (mesmo mês/ano)
          }
        }
      }

      const totalAcessosResponsaveis = Number(Boolean(contaResponsavel)) + Number(Boolean(contaResponsavel2));
      req.session.success = `Matrícula ${numero} realizada! O aluno acessa com o e-mail cadastrado e CPF como senha inicial.${totalAcessosResponsaveis ? ` ${totalAcessosResponsaveis === 1 ? 'Um responsável também recebeu acesso.' : 'Os dois responsáveis também receberam acesso.'}` : ''}`;
      res.redirect('/matriculas/' + matricula.id);
    } catch (err) {
      console.error(err);
      // Limpa registros recém-criados para não deixar aluno/usuário órfão em caso de falha parcial
      try { if (alunoCriado?.id) await db.query('DELETE FROM alunos WHERE id = $1', [alunoCriado.id]); } catch (_) {}
      try { if (usuarioCriado?.id) await db.query('DELETE FROM usuarios WHERE id = $1', [usuarioCriado.id]); } catch (_) {}
      try { if (responsavelCriado?.id) await db.query('DELETE FROM usuarios WHERE id = $1', [responsavelCriado.id]); } catch (_) {}
      try { if (responsavel2Criado?.id) await db.query('DELETE FROM usuarios WHERE id = $1', [responsavel2Criado.id]); } catch (_) {}
      req.session.error = 'Erro ao realizar matrícula. Verifique os dados informados e tente novamente.';
      res.redirect('/matriculas/nova');
    }
  },

  visualizar: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const matricula = await Matricula.findByPk(req.params.id);
      if (!matricula) { req.session.error = 'Matrícula não encontrada.'; return res.redirect('/matriculas'); }
      const [mensalidades] = await db.query(`
        SELECT * FROM mensalidades WHERE matricula_id = $1 ORDER BY ano_referencia, mes_referencia
      `, [matricula.id]);
      mensalidades.forEach(m => Object.assign(m, Mensalidade.calcularEncargos(m)));
      const totalEmAberto = mensalidades.filter(m => m.status === 'pendente' || m.status === 'vencido').length;
      res.render('matriculas/show', { title: 'Matrícula ' + matricula.numero, matricula, mensalidades, totalEmAberto });
    } catch (err) {
      req.session.error = 'Erro ao carregar matrícula.';
      res.redirect('/matriculas');
    }
  },

  cancelar: async (req, res) => {
    try {
      await Matricula.update({ status: 'cancelada' }, { where: { id: req.params.id } });
      let qtdCanceladas = 0;
      if (req.body && (req.body.cancelar_mensalidades === '1' || req.body.cancelar_mensalidades === 'on')) {
        const [, meta] = await db.query(
          `UPDATE mensalidades
              SET status = 'cancelado', updated_at = NOW()
            WHERE matricula_id = $1 AND status IN ('pendente', 'vencido')`,
          [req.params.id]
        );
        qtdCanceladas = meta.rowCount || 0;
        await db.query(
          `UPDATE boletos
              SET status = 'cancelado'
            WHERE status <> 'pago'
              AND mensalidade_id IN (SELECT id FROM mensalidades WHERE matricula_id = $1 AND status = 'cancelado')`,
          [req.params.id]
        );
      }
      req.session.success = qtdCanceladas > 0
        ? `Matrícula cancelada junto com ${qtdCanceladas} mensalidade(s) em aberto.`
        : 'Matrícula cancelada.';
      res.redirect('/matriculas/' + req.params.id);
    } catch (err) {
      req.session.error = 'Erro ao cancelar.';
      res.redirect('/matriculas');
    }
  },

  // API - retorna turmas de um curso (AJAX)
  turmasPorCurso: async (req, res) => {
    try {
      const turmas = await Turma.findAll({ where: { curso_id: req.params.cursoId, status: 'ativa' } });
      for (const t of turmas) {
        const matriculados = await Turma.contarAlunos(t.id);
        t.vagas = t.capacidade_maxima - matriculados;
      }
      res.json(turmas);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  // API GET /matriculas/buscar-cpf?cpf=... — Busca aluno pelo CPF e retorna matrículas ativas
  buscarPorCpf: async (req, res) => {
    try {
      const cpf = (req.query.cpf || '').replace(/\D/g, '');
      if (cpf.length !== 11) return res.status(400).json({ erro: 'CPF inválido' });

      // Busca o aluno
      const [alunoRows] = await db.query(
        `SELECT id, nome, ra, cpf, email, telefone, foto_url FROM alunos WHERE cpf = $1 OR cpf = $2 LIMIT 1`,
        [cpf, cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')]
      );
      if (!alunoRows.length) return res.json({ encontrado: false });

      const aluno = alunoRows[0];

      // Busca matrículas ativas (com horários) para verificar conflito
      const [matriculas] = await db.query(`
        SELECT mt.id, mt.numero, t.nome as turma_nome, c.nome as curso_nome,
               t.dia_semana, t.horario_inicio, t.horario_fim, t.id as turma_id
        FROM matriculas mt
        JOIN turmas t ON mt.turma_id = t.id
        JOIN cursos c ON t.curso_id = c.id
        WHERE mt.aluno_id = $1 AND mt.status = 'ativa'
      `, [aluno.id]);

      return res.json({ encontrado: true, aluno, matriculas });
    } catch (err) {
      console.error(err);
      res.status(500).json({ erro: 'Erro ao buscar aluno por CPF.' });
    }
  },

  // GET /matriculas/adicionar-curso — Tela de rematrícula (adicionar curso a aluno existente)
  novaParaAlunoExistente: async (req, res) => {
    try {
      const cursos = await Curso.findAll({ where: { status: 'ativo' } });
      const turmas = await listarTurmasAtivasComVagas();
      // Sanitiza CPF para apenas dígitos (previne XSS na pré-carga da tela)
      const cpf = String(req.query.cpf || '').replace(/\D/g, '').slice(0, 11);
      res.render('matriculas/adicionar-curso', { title: 'Adicionar Curso ao Aluno', cursos, turmas, cpf });
    } catch (err) {
      req.session.error = 'Erro ao carregar formulário.';
      res.redirect('/matriculas');
    }
  },

  // POST /matriculas/adicionar-curso — Cria nova matrícula para aluno existente com verificação de horário
  criarParaAlunoExistente: async (req, res) => {
    try {
      const { aluno_id, turma_id, valor_mensalidade, dia_vencimento, data_matricula,
              gerar_mensalidades, qtd_parcelas } = req.body;

      if (!aluno_id || !turma_id) {
        req.session.error = 'Selecione o aluno e a turma.';
        return res.redirect('/matriculas/adicionar-curso');
      }

      // Busca turma nova com horário
      const [novaTurmaRows] = await db.query(`
        SELECT t.*, c.nome as curso_nome, c.valor as curso_valor
        FROM turmas t JOIN cursos c ON t.curso_id = c.id
        WHERE t.id = $1
      `, [turma_id]);
      if (!novaTurmaRows.length) {
        req.session.error = 'Turma não encontrada.';
        return res.redirect('/matriculas/adicionar-curso');
      }
      const novaTurma = novaTurmaRows[0];

      // Verifica se já está matriculado nesta turma
      const matriculaExistente = await Matricula.findOne({ where: { aluno_id, turma_id, status: 'ativa' } });
      if (matriculaExistente) {
        req.session.error = 'O aluno já está matriculado nesta turma.';
        return res.redirect('/matriculas/adicionar-curso');
      }

      // Verifica conflito de horário com matrículas ativas
      if (novaTurma.dia_semana && novaTurma.horario_inicio && novaTurma.horario_fim) {
        const [conflitos] = await db.query(`
          SELECT t.nome as turma_nome, t.dia_semana, t.horario_inicio, t.horario_fim
          FROM matriculas mt
          JOIN turmas t ON mt.turma_id = t.id
          WHERE mt.aluno_id = $1
            AND mt.status = 'ativa'
            AND t.dia_semana = $2
            AND t.horario_inicio < $4
            AND t.horario_fim   > $3
        `, [aluno_id, novaTurma.dia_semana, novaTurma.horario_inicio, novaTurma.horario_fim]);

        if (conflitos.length > 0) {
          const c = conflitos[0];
          const hi = c.horario_inicio?.slice(0,5);
          const hf = c.horario_fim?.slice(0,5);
          req.session.error = `⚠️ Conflito de horário! O aluno já tem aula de "${c.turma_nome}" na ${c.dia_semana} das ${hi} às ${hf}. Por favor, escolha outra turma.`;
          return res.redirect('/matriculas/adicionar-curso');
        }
      }

      // Verifica vagas na turma
      const temVagas = await Turma.temVagas(turma_id);
      if (!temVagas) {
        req.session.error = 'Esta turma não possui mais vagas disponíveis.';
        return res.redirect('/matriculas/adicionar-curso');
      }

      // Cria a matrícula
      const numero = await Matricula.gerarNumero();
      const matricula = await Matricula.create({
        numero, aluno_id: parseInt(aluno_id), turma_id: parseInt(turma_id), data_matricula,
        valor_mensalidade: valor_mensalidade || null,
        dia_vencimento: dia_vencimento || 10
      });

      // Gera mensalidades se solicitado
      if (gerar_mensalidades && valor_mensalidade && qtd_parcelas) {
        const parcelas = Math.max(1, parseInt(qtd_parcelas, 10) || 1);
        const dia = Math.min(28, Math.max(1, parseInt(dia_vencimento, 10) || 10));
        const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
        const [anoBase, mesBase] = hojeISO.split('-').map(Number);
        for (let i = 0; i < parcelas; i++) {
          const d = new Date(Date.UTC(anoBase, (mesBase - 1) + i, dia));
          const mesRef = d.getUTCMonth() + 1;
          const anoRef = d.getUTCFullYear();
          const vencISO = `${anoRef}-${String(mesRef).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
          try {
            await Mensalidade.create({
              matricula_id: matricula.id,
              aluno_id: parseInt(aluno_id, 10),
              mes_referencia: mesRef,
              ano_referencia: anoRef,
              valor: Number(parseFloat(valor_mensalidade).toFixed(2)),
              vencimento: vencISO
            });
          } catch (e) { /* ignora duplicatas */ }
        }
      }

      req.session.success = `✅ Matrícula ${numero} criada no curso "${novaTurma.curso_nome}" com sucesso!`;
      res.redirect('/matriculas/' + matricula.id);
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao criar matrícula: ' + err.message;
      res.redirect('/matriculas/adicionar-curso');
    }
  }
};

module.exports = matriculaController;
