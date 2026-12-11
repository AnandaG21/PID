const Mensalidade = require('../models/mensalidade');
const Boleto = require('../models/boleto');
const Matricula = require('../models/matricula');
const Aluno = require('../models/aluno');
const Curso = require('../models/curso');
const db = require('../utils/db');
const Responsavel = require('../models/responsavel');
const mercadoPagoService = require('../services/mercadoPagoService');
const { gerarReciboPagamentoPDF, METODOS_LABEL } = require('../services/reciboPdfService');
const { enviarConfirmacaoPagamento } = require('../services/emailService');

const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const STATUS_PERMITIDOS = ['pendente', 'pago', 'vencido', 'cancelado'];

// ─── Helpers ────────────────────────────────────────────────────────────────

function ehPerfilAdmin(perfil) {
  return perfil === 'admin' || perfil === 'super_admin';
}

/** Verifica se o usuário atual pode acessar a mensalidade */
async function podAcessar(req, mens) {
  const { perfil, id: userId } = req.session.usuario;
  if (ehPerfilAdmin(perfil)) return true;
  if (perfil === 'aluno' && Number(mens.aluno_id) === Number(req.session.aluno_id)) return true;
  if (perfil === 'responsavel') return Responsavel.podeAcessarAluno(userId, mens.aluno_id);
  return false;
}

/** Gera data YYYY-MM-DD no fuso de São Paulo */
function formatarDataISOBR(valor) {
  const d = valor ? new Date(valor) : new Date();
  const base = Number.isNaN(d.getTime()) ? new Date() : d;
  return base.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

/** Resolve a URL base usada em back_urls, notification_url e link de recibo (prioriza BASE_URL em produção contra Host Header Injection) */
function resolverBaseUrl(req) {
  const envUrl = (process.env.BASE_URL || '').trim().replace(/\/+$/, '');
  if (process.env.NODE_ENV === 'production' && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  if (!req) return envUrl;
  const host = (req.get('host') || 'localhost:3000').trim();
  const hostLocal = host.includes('localhost') || host.includes('127.0.0.1');
  if (hostLocal && envUrl && /^https:\/\//i.test(envUrl) && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl;
  }
  const protocol = hostLocal ? 'http' : (req.get('x-forwarded-proto') || 'https').split(',')[0].trim();
  return `${protocol}://${host}`;
}

/** Garante que redirecionamentos via Referer apontem apenas para o próprio site */
function resolverRefererSeguro(req, fallback) {
  const ref = String(req.headers.referer || '').trim();
  if (!ref) return fallback;
  try {
    const parsed = new URL(ref);
    const expectedHost = (req.get('host') || '').trim().toLowerCase();
    if (parsed.host.toLowerCase() === expectedHost && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
      return parsed.pathname + parsed.search;
    }
  } catch {
    if (ref.startsWith('/') && !ref.startsWith('//')) return ref;
  }
  return fallback;
}

/** Monta objeto de dados do aluno (com fallback do responsável para menores) */
function montarDadosAluno(mens) {
  return {
    nome: mens.aluno_nome,
    email: mens.aluno_email || null,
    cpf: mens.aluno_cpf || null,
    responsavel: mens.aluno_responsavel || null,
    cpf_responsavel: mens.aluno_cpf_responsavel || null,
    email_responsavel: mens.aluno_email_responsavel || null,
    endereco: mens.aluno_endereco,
    numero: mens.aluno_numero,
    bairro: mens.aluno_bairro,
    cidade: mens.aluno_cidade,
    estado: mens.aluno_estado,
    cep: mens.aluno_cep
  };
}

/** Salva ou atualiza cobrança no histórico pagamentos_mp (best-effort) */
async function registrarPagamentoMP({
  mensalidadeId,
  gatewayId,
  tipoApi = 'order',
  metodo,
  valor,
  status = 'pending',
  ticketUrl = null,
  copiaCola = null,
  qrcodeBase64 = null,
  codigoBarras = null,
  expiraEm = null
}) {
  if (!mensalidadeId || !gatewayId) return;
  try {
    await db.ensureFinanceiroSchema();
    await db.query(
      `INSERT INTO pagamentos_mp
         (mensalidade_id, gateway_id, tipo_api, metodo, valor, status, ticket_url, copia_cola, qrcode_base64, codigo_barras, expira_em)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (gateway_id) DO UPDATE SET
         status = EXCLUDED.status,
         valor = EXCLUDED.valor,
         ticket_url = COALESCE(EXCLUDED.ticket_url, pagamentos_mp.ticket_url),
         copia_cola = COALESCE(EXCLUDED.copia_cola, pagamentos_mp.copia_cola),
         qrcode_base64 = COALESCE(EXCLUDED.qrcode_base64, pagamentos_mp.qrcode_base64),
         codigo_barras = COALESCE(EXCLUDED.codigo_barras, pagamentos_mp.codigo_barras),
         expira_em = COALESCE(EXCLUDED.expira_em, pagamentos_mp.expira_em),
         updated_at = NOW()`,
      [
        mensalidadeId,
        String(gatewayId),
        tipoApi,
        metodo || 'mercadopago',
        Number(parseFloat(valor || 0).toFixed(2)),
        status,
        ticketUrl,
        copiaCola,
        qrcodeBase64,
        codigoBarras,
        expiraEm || null
      ]
    );
  } catch (err) {
    console.warn('⚠️ [pagamentos_mp] Não foi possível registrar histórico:', err.message);
  }
}

/** Lista todos os IDs válidos do MP já gerados para uma mensalidade (mais recentes primeiro) */
async function listarGatewayIdsMensalidade(mensalidadeId, idExtra = null) {
  const ids = [];
  if (idExtra && mercadoPagoService.isValidTransactionId(idExtra)) {
    ids.push(String(idExtra).trim());
  }
  try {
    await db.ensureFinanceiroSchema();
    const [rows] = await db.query(
      `SELECT gateway_id FROM pagamentos_mp
        WHERE mensalidade_id = $1
          AND status IN ('pending', 'action_required', 'in_process', 'created', 'approved')
        ORDER BY updated_at DESC, id DESC
        LIMIT 10`,
      [mensalidadeId]
    );
    for (const r of rows) {
      if (r.gateway_id && mercadoPagoService.isValidTransactionId(r.gateway_id) && !ids.includes(r.gateway_id)) {
        ids.push(r.gateway_id);
      }
    }
  } catch {
    // Segue com idExtra se a tabela ainda não existir
  }
  return ids;
}

/** Cancela transações pendentes no Mercado Pago e atualiza histórico local */
async function cancelarTransacoesPendentes(ids = [], excetoId = null) {
  const lista = [...new Set(ids.filter((id) => id && String(id) !== String(excetoId || '')))];
  for (const id of lista) {
    const res = await mercadoPagoService.cancelarTransacao(id);
    if (res.cancelada) {
      try {
        await db.query(
          `UPDATE pagamentos_mp SET status = 'cancelled', updated_at = NOW() WHERE gateway_id = $1`,
          [String(id)]
        );
      } catch {}
    }
  }
}

/** Envia e-mail de confirmação aguardando com timeout curto (compatível com Vercel serverless) */
async function dispararEmailConfirmacao(mens, { valorPago, dataPagamento, metodo, baseUrl }) {
  try {
    const referencia = `${MESES_CURTOS[(Number(mens.mes_referencia) || 1) - 1] || mens.mes_referencia}/${mens.ano_referencia}`;
    const protocolo = `REC-${mens.ano_referencia || new Date().getFullYear()}-${String(mens.id).padStart(5, '0')}`;
    const metodoLabel = METODOS_LABEL[metodo] || metodo || 'Pagamento';
    const linkRecibo = baseUrl && /^https?:\/\//i.test(baseUrl)
      ? `${baseUrl}/mensalidades/${mens.id}/recibo`
      : '';

    const destinatarios = [];
    const seen = new Set();
    const addDest = (email, nome) => {
      const limpo = String(email || '').trim().toLowerCase();
      if (!limpo || seen.has(limpo) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo)) return;
      seen.add(limpo);
      destinatarios.push({ email: limpo, nome });
    };
    addDest(mens.aluno_email, mens.aluno_nome);
    addDest(mens.aluno_email_responsavel, mens.aluno_responsavel || mens.aluno_nome);

    const envios = destinatarios.map((d) =>
      enviarConfirmacaoPagamento({
        destino: d.email,
        nomeDestinatario: d.nome,
        alunoNome: mens.aluno_nome,
        referencia,
        cursoNome: mens.curso_nome,
        turmaNome: mens.turma_nome,
        valorPago,
        dataPagamento,
        metodoLabel,
        protocolo,
        linkRecibo
      }).catch((err) => {
        console.warn(`⚠️ [E-mail] Falha ao enviar confirmação para ${d.email}:`, err.message);
      })
    );
    if (envios.length) {
      await Promise.race([
        Promise.allSettled(envios),
        new Promise((resolve) => setTimeout(resolve, 3500))
      ]);
    }
  } catch (err) {
    console.warn('⚠️ [E-mail] Erro ao agendar confirmação:', err.message);
  }
}

/**
 * Busca um pagamento ou ordem real na API do Mercado Pago para uma mensalidade:
 * checa primeiro o ID candidato e o histórico pagamentos_mp, depois busca por external_reference.
 */
async function obterPagamentoRealMP(mensalidadeId, paymentIdCandidato) {
  const ids = await listarGatewayIdsMensalidade(mensalidadeId, paymentIdCandidato);
  let primeiroEncontrado = null;

  for (const id of ids) {
    const reg = await mercadoPagoService.consultarPagamento(id);
    if (!reg) continue;
    if (String(reg.external_reference || '') !== String(mensalidadeId)) {
      console.warn(`⚠️ [Mercado Pago] transação #${id} pertence à referência ${reg.external_reference}, não à mensalidade #${mensalidadeId}.`);
      continue;
    }
    if (reg.status === 'approved') return reg;
    if (!primeiroEncontrado) primeiroEncontrado = reg;
  }

  const porRef = await mercadoPagoService.buscarPagamentoPorReferencia(mensalidadeId);
  if (porRef && porRef.status === 'approved') return porRef;
  return primeiroEncontrado || porRef || null;
}

/**
 * Dá baixa idempotente na mensalidade e boleto vinculado usando dados validados
 * retornados diretamente pela API oficial do Mercado Pago.
 */
async function baixarMensalidadePorPagamentoMP(mens, mpPayment, origem = 'Mercado Pago', baseUrl = '') {
  if (!mens || !mpPayment || mpPayment.status !== 'approved') return { baixada: false, motivo: 'nao_aprovado' };
  if (mens.status === 'cancelado') return { baixada: false, motivo: 'cancelada' };
  if (String(mpPayment.external_reference || '') !== String(mens.id)) {
    return { baixada: false, motivo: 'referencia_divergente' };
  }

  const valorOriginal = Number(parseFloat(mens.valor || 0).toFixed(2));
  const encargos = Mensalidade.calcularEncargos(mens);
  const valorMP = Number(mpPayment.transaction_amount);
  const valorPago = Number.isFinite(valorMP) && valorMP > 0 ? Number(valorMP.toFixed(2)) : encargos.valorTotal;

  // Bloqueia pagamento com valor menor que o valor base da mensalidade (tolerância de R$ 0,01)
  if (valorOriginal > 0 && valorPago + 0.01 < valorOriginal) {
    console.warn(`⚠️ [Mercado Pago] Valor pago (${valorPago}) menor que o valor da mensalidade #${mens.id} (${valorOriginal}).`);
    return { baixada: false, motivo: 'valor_insuficiente' };
  }

  const dataPagamento = formatarDataISOBR(mpPayment.date_approved || mpPayment.date_last_updated);
  const metodo = mercadoPagoService.normalizarMetodoPagamento(mpPayment);
  const paymentIdStr = String(mpPayment.id);

  // Mantém observacoes intacta (reservada apenas para anotações manuais da secretaria)
  const [, meta] = await db.query(
    `UPDATE mensalidades
        SET status = 'pago',
            data_pagamento = $1,
            valor_pago = $2,
            metodo_pagamento = $3,
            gateway_ref = $4,
            updated_at = NOW()
      WHERE id = $5 AND status NOT IN ('pago', 'cancelado')`,
    [dataPagamento, valorPago, metodo, paymentIdStr, mens.id]
  );

  await registrarPagamentoMP({
    mensalidadeId: mens.id,
    gatewayId: paymentIdStr,
    tipoApi: mpPayment.source === 'order' || mercadoPagoService.isOrderId(paymentIdStr) ? 'order' : 'payment',
    metodo,
    valor: valorPago,
    status: 'approved'
  });

  if (meta.rowCount > 0) {
    await db.query(`UPDATE boletos SET status = 'pago' WHERE mensalidade_id = $1`, [mens.id]);
    // Aguarda tarefas pós-baixa com timeout curto para compatibilidade com Vercel Serverless
    await Promise.race([
      Promise.allSettled([
        listarGatewayIdsMensalidade(mens.id).then((outros) => cancelarTransacoesPendentes(outros, paymentIdStr)),
        dispararEmailConfirmacao(mens, { valorPago, dataPagamento, metodo, baseUrl })
      ]),
      new Promise((resolve) => setTimeout(resolve, 4000))
    ]);
    return { baixada: true, valorPago, metodo, paymentId: paymentIdStr };
  }
  return { baixada: false, motivo: 'ja_paga' };
}

/** Cria ou atualiza o registro em boletos garantindo as colunas extras */
async function salvarBoletoLocal(mens, { pdfUrl, paymentId, codigoBarras, valorCobrar, dataExpiracao }) {
  await db.ensureFinanceiroSchema();
  const [bolExistentes] = await db.query(
    `SELECT id FROM boletos WHERE mensalidade_id = $1 ORDER BY id DESC LIMIT 1`,
    [mens.id]
  );
  if (bolExistentes.length) {
    await Boleto.update({
      pdf_url: pdfUrl,
      gateway_ref: paymentId,
      codigo_barras: codigoBarras || null,
      valor: valorCobrar,
      vencimento: dataExpiracao || mens.vencimento,
      status: 'aberto'
    }, { where: { id: bolExistentes[0].id } });
  } else {
    await Boleto.create({
      mensalidade_id: mens.id,
      aluno_id: mens.aluno_id,
      codigo: Boleto.gerarCodigo(mens.id, mens.aluno_id),
      valor: valorCobrar,
      vencimento: dataExpiracao || mens.vencimento,
      descricao: `Mensalidade ${MESES_CURTOS[(mens.mes_referencia || 1) - 1]}/${mens.ano_referencia} — ${mens.turma_nome || ''}`.trim(),
      pdf_url: pdfUrl,
      gateway_ref: paymentId,
      codigo_barras: codigoBarras || null,
      status: 'aberto'
    });
  }
}

// ────────────────────────────────────────────────────────────────────────────

const mensalidadeController = {

  // GET /mensalidades
  listar: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const statusRaw = String(req.query.status || '').trim().toLowerCase();
      const status = STATUS_PERMITIDOS.includes(statusRaw) ? statusRaw : '';
      const alunoIdInt = req.query.aluno_id ? parseInt(req.query.aluno_id, 10) : null;
      const aluno_id = Number.isInteger(alunoIdInt) && alunoIdInt > 0 ? alunoIdInt : '';
      const cursoIdInt = req.query.curso_id ? parseInt(req.query.curso_id, 10) : null;
      const curso_id = Number.isInteger(cursoIdInt) && cursoIdInt > 0 ? cursoIdInt : '';
      const mesInt = req.query.mes ? parseInt(req.query.mes, 10) : null;
      const mes = Number.isInteger(mesInt) && mesInt >= 1 && mesInt <= 12 ? mesInt : '';
      const anoInt = req.query.ano ? parseInt(req.query.ano, 10) : null;
      const anoFiltro = Number.isInteger(anoInt) && anoInt >= 2020 && anoInt <= 2100 ? anoInt : '';
      const search = String(req.query.search || '').trim();
      const perfil = req.session.usuario.perfil;

      let sql = `
        SELECT ms.*, a.nome as aluno_nome, a.ra as aluno_ra, a.foto_url as aluno_foto,
               mt.numero as matricula_numero, t.nome as turma_nome, c.nome as curso_nome, c.id as curso_id
        FROM mensalidades ms
        JOIN alunos a ON ms.aluno_id = a.id
        JOIN matriculas mt ON ms.matricula_id = mt.id
        JOIN turmas t ON mt.turma_id = t.id
        JOIN cursos c ON t.curso_id = c.id
        WHERE 1=1
      `;
      const params = [];

      if (status) { params.push(status); sql += ` AND ms.status = $${params.length}`; }
      if (ehPerfilAdmin(perfil) && aluno_id) { params.push(aluno_id); sql += ` AND ms.aluno_id = $${params.length}`; }
      if (curso_id) { params.push(curso_id); sql += ` AND c.id = $${params.length}`; }
      if (perfil === 'aluno') { params.push(req.session.aluno_id); sql += ` AND ms.aluno_id = $${params.length}`; }
      if (perfil === 'responsavel') {
        params.push(req.session.usuario.id);
        sql += ` AND ms.aluno_id IN (SELECT aluno_id FROM responsavel_alunos WHERE responsavel_id = $${params.length})`;
        if (aluno_id) { params.push(aluno_id); sql += ` AND ms.aluno_id = $${params.length}`; }
      }
      if (mes) { params.push(mes); sql += ` AND ms.mes_referencia = $${params.length}`; }
      if (anoFiltro) { params.push(anoFiltro); sql += ` AND ms.ano_referencia = $${params.length}`; }
      if (ehPerfilAdmin(perfil) && search) { params.push(`%${search}%`); sql += ` AND a.nome ILIKE $${params.length}`; }

      const LIMITE_LISTA = 1000;
      sql += ` ORDER BY a.nome, ms.matricula_id, ms.vencimento ASC LIMIT ${LIMITE_LISTA}`;
      const [mensalidades] = await db.query(sql, params);

      mensalidades.forEach(m => {
        const encargos = Mensalidade.calcularEncargos(m);
        Object.assign(m, encargos);
      });

      let resumo;
      if (perfil === 'responsavel') {
        const rParams = [req.session.usuario.id];
        let rWhere = `WHERE ms.aluno_id IN (SELECT aluno_id FROM responsavel_alunos WHERE responsavel_id = $1)`;
        if (mes) { rParams.push(mes); rWhere += ` AND ms.mes_referencia = $${rParams.length}`; }
        if (anoFiltro) { rParams.push(anoFiltro); rWhere += ` AND ms.ano_referencia = $${rParams.length}`; }
        if (aluno_id) { rParams.push(aluno_id); rWhere += ` AND ms.aluno_id = $${rParams.length}`; }
        const [rows] = await db.query(`
          SELECT COUNT(*) FILTER (WHERE status = 'pago') as total_pagas,
                 COUNT(*) FILTER (WHERE status = 'pendente') as total_pendentes,
                 COUNT(*) FILTER (WHERE status = 'vencido') as total_vencidas,
                 COALESCE(SUM(COALESCE(valor_pago, valor)) FILTER (WHERE status = 'pago'), 0) as receita_recebida,
                 COALESCE(SUM(valor) FILTER (WHERE status IN ('pendente','vencido')), 0) as receita_pendente
          FROM mensalidades ms
          ${rWhere}
        `, rParams);
        resumo = rows[0];
      } else {
        resumo = await Mensalidade.resumo({
          mes,
          ano: anoFiltro || null,
          aluno_id: perfil === 'aluno' ? req.session.aluno_id : (aluno_id || null)
        });
      }

      const alunos = ehPerfilAdmin(perfil)
        ? await Aluno.findAll({ where: { status: 'ativo' } })
        : perfil === 'responsavel'
          ? await Responsavel.alunosDoUsuario(req.session.usuario.id)
          : [];

      const cursos = await Curso.findAll({ where: { status: 'ativo' } });

      let matriculas = [];
      if (ehPerfilAdmin(perfil)) {
        const [rows] = await db.query(`
          SELECT mt.id, mt.numero, a.nome as aluno_nome, a.id as aluno_id,
                 t.nome as turma_nome, COALESCE(mt.valor_mensalidade, c.valor) as valor_padrao
          FROM matriculas mt
          JOIN alunos a ON mt.aluno_id = a.id
          JOIN turmas t ON mt.turma_id = t.id
          JOIN cursos c ON t.curso_id = c.id
          WHERE mt.status = 'ativa'
          ORDER BY a.nome
        `);
        matriculas = rows;
      }

      res.render('mensalidades/index', {
        title: 'Mensalidades',
        mensalidades,
        resumo,
        alunos,
        matriculas,
        cursos,
        listaTruncada: mensalidades.length >= LIMITE_LISTA,
        filtros: {
          status: status || '',
          aluno_id: aluno_id || '',
          curso_id: curso_id || '',
          mes: mes || '',
          ano: anoFiltro,
          search: search || ''
        }
      });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao listar mensalidades.';
      res.redirect('/dashboard');
    }
  },

  // GET /mensalidades/:id
  visualizar: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Não encontrada.'; return res.redirect('/mensalidades'); }
      if (!await podAcessar(req, mens)) { req.session.error = 'Acesso negado.'; return res.redirect('/mensalidades'); }
      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      res.render('mensalidades/show', { title: 'Mensalidade', mens, encargos });
    } catch (err) { console.error(err); req.session.error = 'Erro.'; res.redirect('/mensalidades'); }
  },

  // GET /mensalidades/:id/recibo — Recibo oficial em PDF (somente mensalidade paga)
  recibo: async (req, res) => {
    try {
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Mensalidade não encontrada.'; return res.redirect('/mensalidades'); }
      if (!await podAcessar(req, mens)) { req.session.error = 'Acesso negado.'; return res.redirect('/dashboard'); }
      if (mens.status !== 'pago') {
        req.session.warning = 'O recibo em PDF fica disponível apenas após a confirmação do pagamento.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      let mpDetalhes = null;
      const ehPresencial = mens.metodo_pagamento === 'dinheiro' || mens.metodo_pagamento === 'transferencia';
      if (!ehPresencial && mens.gateway_ref && mercadoPagoService.isConfigured() && mercadoPagoService.isValidTransactionId(mens.gateway_ref)) {
        try {
          const consulta = await mercadoPagoService.consultarPagamento(mens.gateway_ref);
          if (consulta && consulta.status === 'approved') {
            mpDetalhes = consulta;
          }
        } catch {
          mpDetalhes = null;
        }
      }
      const pdfBuffer = await gerarReciboPagamentoPDF(mens, res.locals.site || {}, mpDetalhes);
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      const nomeArquivo = `recibo-mensalidade-${mens.ano_referencia}-${String(mens.mes_referencia).padStart(2, '0')}-${mens.id}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${nomeArquivo}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(pdfBuffer);
    } catch (err) {
      console.error('Erro ao gerar recibo PDF:', err);
      req.session.error = 'Erro ao gerar o recibo em PDF.';
      return res.redirect('/mensalidades/' + req.params.id);
    }
  },

  // GET /mensalidades/:id/editar
  editar: async (req, res) => {
    try {
      const [rows] = await db.query(`
        SELECT ms.*, a.nome as aluno_nome
        FROM mensalidades ms
        JOIN alunos a ON ms.aluno_id = a.id
        WHERE ms.id = $1
      `, [req.params.id]);
      if (rows.length === 0) {
        req.session.error = 'Mensalidade não encontrada.';
        return res.redirect('/mensalidades');
      }
      const mens = rows[0];
      mens.vencimento_iso = Mensalidade.extrairDataISO(mens.vencimento) || '';
      res.render('mensalidades/form', { title: 'Editar Mensalidade', mens });
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao carregar formulário de edição.';
      res.redirect('/mensalidades');
    }
  },

  // PUT /mensalidades/:id
  atualizar: async (req, res) => {
    try {
      const { valor, vencimento } = req.body;
      let status = String(req.body.status || '').trim().toLowerCase();
      if (status === 'cancelada') status = 'cancelado';

      const valorNum = parseFloat(valor);
      if (!Number.isFinite(valorNum) || valorNum < 0) {
        req.session.error = 'Informe um valor válido (maior ou igual a zero).';
        return res.redirect('/mensalidades/' + req.params.id + '/editar');
      }
      if (!STATUS_PERMITIDOS.includes(status)) {
        req.session.error = 'Status inválido.';
        return res.redirect('/mensalidades/' + req.params.id + '/editar');
      }
      if (!vencimento || !/^\d{4}-\d{2}-\d{2}$/.test(String(vencimento).trim())) {
        req.session.error = 'Informe uma data de vencimento válida.';
        return res.redirect('/mensalidades/' + req.params.id + '/editar');
      }

      const atual = await Mensalidade.findByPk(req.params.id);
      if (!atual) {
        req.session.error = 'Mensalidade não encontrada.';
        return res.redirect('/mensalidades');
      }

      const valorFixo = Number(valorNum.toFixed(2));
      const hojeISO = formatarDataISOBR();

      if (status === 'pago') {
        const valorPagoFinal = atual.valor_pago != null ? Number(parseFloat(atual.valor_pago).toFixed(2)) : valorFixo;
        const dataPagFinal = Mensalidade.extrairDataISO(atual.data_pagamento) || hojeISO;
        const metodoFinal = atual.metodo_pagamento || 'dinheiro';
        await db.query(
          `UPDATE mensalidades
              SET valor = $1, vencimento = $2, status = 'pago',
                  valor_pago = $3, data_pagamento = $4, metodo_pagamento = $5,
                  updated_at = NOW()
            WHERE id = $6`,
          [valorFixo, vencimento, valorPagoFinal, dataPagFinal, metodoFinal, req.params.id]
        );
        await db.query(`UPDATE boletos SET status = 'pago' WHERE mensalidade_id = $1`, [req.params.id]);
      } else if (status === 'cancelado') {
        await db.query(
          `UPDATE mensalidades
              SET valor = $1, vencimento = $2, status = 'cancelado', updated_at = NOW()
            WHERE id = $3`,
          [valorFixo, vencimento, req.params.id]
        );
        await db.query(
          `UPDATE boletos SET status = 'cancelado' WHERE mensalidade_id = $1 AND status <> 'pago'`,
          [req.params.id]
        );
        await Promise.race([
          listarGatewayIdsMensalidade(atual.id, atual.gateway_ref).then((ids) => cancelarTransacoesPendentes(ids)),
          new Promise((resolve) => setTimeout(resolve, 3500))
        ]).catch(() => {});
      } else {
        // pendente ou vencido
        if (atual.status === 'pago') {
          await db.query(
            `UPDATE mensalidades
                SET valor = $1, vencimento = $2, status = $3,
                    data_pagamento = NULL, valor_pago = NULL, metodo_pagamento = NULL,
                    updated_at = NOW()
              WHERE id = $4`,
            [valorFixo, vencimento, status, req.params.id]
          );
          await db.query(
            `UPDATE boletos SET status = $1 WHERE mensalidade_id = $2`,
            [status === 'vencido' ? 'vencido' : 'aberto', req.params.id]
          );
        } else {
          await db.query(
            `UPDATE mensalidades
                SET valor = $1, vencimento = $2, status = $3, updated_at = NOW()
              WHERE id = $4`,
            [valorFixo, vencimento, status, req.params.id]
          );
        }
      }

      req.session.success = 'Mensalidade atualizada com sucesso!';
      res.redirect('/mensalidades');
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao atualizar mensalidade.';
      res.redirect('/mensalidades/' + req.params.id + '/editar');
    }
  },

  // ─── FLUXO DIGITAL: Pix / Boleto / Cartão (Orders API + Card Brick) ─────

  // GET /mensalidades/:id/pagar — Tela de escolha de método (aluno/resp)
  formPagar: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Não encontrada.'; return res.redirect('/mensalidades'); }
      if (!await podAcessar(req, mens)) { req.session.error = 'Acesso negado.'; return res.redirect('/mensalidades'); }
      if (mens.status === 'pago') {
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada e não pode ser paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      if (req.session.usuario && ehPerfilAdmin(req.session.usuario.perfil)) {
        return res.redirect('/mensalidades/' + mens.id + '/baixa-manual');
      }
      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      const mpConfigured = mercadoPagoService.isConfigured();
      res.render('mensalidades/pagar', { title: 'Pagar Mensalidade', mens, encargos, mpConfigured });
    } catch (err) { console.error(err); req.session.error = 'Erro.'; res.redirect('/mensalidades'); }
  },

  // GET /mensalidades/:id/pix — Tela transparente de pagamento via Pix (QR Code + Copia e Cola oficiais)
  formPix: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Mensalidade não encontrada.'; return res.redirect('/mensalidades'); }
      if (!await podAcessar(req, mens)) { req.session.error = 'Acesso negado.'; return res.redirect('/dashboard'); }
      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';
      const voltarUrl = isAlunoOuResp ? '/dashboard' : '/mensalidades/' + mens.id;

      if (mens.status === 'pago') {
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect(voltarUrl);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada e não pode ser paga.';
        return res.redirect(voltarUrl);
      }
      if (!mercadoPagoService.isConfigured()) {
        req.session.warning = 'ℹ️ Para pagar via Pix defina MP_ACCESS_TOKEN no arquivo .env.';
        return res.redirect(voltarUrl);
      }

      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      const valorCobrar = Number(parseFloat(mens.valorTotal || mens.valor).toFixed(2));
      const baseUrl = resolverBaseUrl(req);
      const dadosAluno = montarDadosAluno(mens);

      const idsCandidatos = await listarGatewayIdsMensalidade(mens.id, mens.gateway_ref);
      const ativa = await mercadoPagoService.buscarCobrancaAtiva(mens.id, 'pix', valorCobrar, idsCandidatos);

      if (ativa.aprovado) {
        await baixarMensalidadePorPagamentoMP(mens, ativa.aprovado, 'Consulta API', baseUrl);
        req.session.success = '🎉 Esta mensalidade já foi paga no Mercado Pago!';
        return res.redirect(voltarUrl);
      }

      let pixDados = null;
      if (ativa.pendente) {
        let copiaECola = ativa.pendente.copiaECola || '';
        let qrCodeBase64 = ativa.pendente.qrCodeBase64 || '';
        let expiraEm = ativa.pendente.expiraEm || null;
        const ticketUrl = ativa.pendente.linkDireto || null;

        // Completa com os dados salvos localmente caso GET /v1/orders/{id} omita o base64
        if (!qrCodeBase64 || !copiaECola) {
          try {
            const [hist] = await db.query(
              `SELECT copia_cola, qrcode_base64, expira_em FROM pagamentos_mp WHERE gateway_id = $1 LIMIT 1`,
              [ativa.pendente.paymentId]
            );
            if (hist.length) {
              if (!copiaECola && hist[0].copia_cola) copiaECola = hist[0].copia_cola;
              if (!qrCodeBase64 && hist[0].qrcode_base64) qrCodeBase64 = hist[0].qrcode_base64;
              if (!expiraEm && hist[0].expira_em) expiraEm = hist[0].expira_em;
            }
          } catch {}
          if (String(mens.gateway_ref || '') === String(ativa.pendente.paymentId)) {
            if (!copiaECola && mens.pix_copia_cola) copiaECola = mens.pix_copia_cola;
            if (!qrCodeBase64 && mens.pix_qrcode_base64) qrCodeBase64 = mens.pix_qrcode_base64;
          }
        }

        if (qrCodeBase64 || copiaECola || ticketUrl) {
          pixDados = {
            paymentId: ativa.pendente.paymentId,
            copiaECola,
            qrCodeBase64,
            ticketUrl,
            expiraEm
          };
          await registrarPagamentoMP({
            mensalidadeId: mens.id,
            gatewayId: pixDados.paymentId,
            tipoApi: ativa.pendente.tipoApi || 'order',
            metodo: 'pix',
            valor: valorCobrar,
            status: 'pending',
            ticketUrl: pixDados.ticketUrl,
            copiaCola: pixDados.copiaECola || null,
            qrcodeBase64: pixDados.qrCodeBase64 || null,
            expiraEm: pixDados.expiraEm || null
          });
        }
      }

      if (!pixDados) {
        if (Array.isArray(ativa.desatualizadas) && ativa.desatualizadas.length) {
          await cancelarTransacoesPendentes(ativa.desatualizadas);
        }

        const pixRes = await mercadoPagoService.gerarPix({
          mensalidade: mens,
          aluno: dadosAluno,
          baseUrl
        });

        if (pixRes.sucesso && (pixRes.qrCodeBase64 || pixRes.copiaECola || pixRes.ticketUrl)) {
          pixDados = {
            paymentId: pixRes.paymentId,
            copiaECola: pixRes.copiaECola || '',
            qrCodeBase64: pixRes.qrCodeBase64 || '',
            ticketUrl: pixRes.ticketUrl || null,
            expiraEm: pixRes.expiraEm || null
          };
          await registrarPagamentoMP({
            mensalidadeId: mens.id,
            gatewayId: pixDados.paymentId,
            tipoApi: pixRes.tipoApi || 'order',
            metodo: 'pix',
            valor: valorCobrar,
            status: 'pending',
            ticketUrl: pixDados.ticketUrl,
            copiaCola: pixDados.copiaECola || null,
            qrcodeBase64: pixDados.qrCodeBase64 || null,
            expiraEm: pixDados.expiraEm || null
          });
          try {
            await Mensalidade.update({
              gateway_ref: pixDados.paymentId,
              payment_url: pixDados.ticketUrl,
              pix_copia_cola: pixDados.copiaECola || null,
              pix_qrcode_base64: pixDados.qrCodeBase64 || null
            }, { where: { id: mens.id } });
          } catch (dbErr) {
            console.warn('⚠️ Não foi possível salvar dados Pix:', dbErr.message);
          }
        } else {
          console.info(`ℹ️ [Mercado Pago] Fallback Checkout Pro (Pix) para mensalidade #${mens.id}: ${pixRes.erro || 'sem dados Pix'}`);
          return res.redirect('/mensalidades/' + mens.id + '/checkout-pro?metodo=pix');
        }
      }

      let expiraTexto = '';
      if (pixDados.expiraEm) {
        const dExp = new Date(pixDados.expiraEm);
        if (!Number.isNaN(dExp.getTime())) {
          const dataExp = dExp.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
          const horaExp = dExp.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
          expiraTexto = `${dataExp} às ${horaExp}`;
        }
      }

      return res.render('mensalidades/pix', {
        title: 'Pagar via Pix',
        mens,
        encargos,
        qrCodeBase64: pixDados.qrCodeBase64,
        codigoPix: pixDados.copiaECola,
        ticketUrl: pixDados.ticketUrl,
        expiraTexto,
        paymentId: pixDados.paymentId,
        voltarUrl
      });
    } catch (err) {
      console.error('Erro ao abrir tela de Pix:', err);
      req.session.error = 'Não foi possível gerar o QR Code Pix agora. Tente novamente.';
      return res.redirect('/mensalidades/' + req.params.id);
    }
  },

  // POST /mensalidades/:id/pix — Redireciona para tela transparente de Pix
  gerarPix: async (req, res) => {
    return res.redirect('/mensalidades/' + req.params.id + '/pix');
  },

  // GET /mensalidades/:id/cartao — Card Payment Brick transparente (fallback para Checkout Pro se sem MP_PUBLIC_KEY)
  formCartao: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Mensalidade não encontrada.'; return res.redirect('/mensalidades'); }
      if (!await podAcessar(req, mens)) { req.session.error = 'Acesso negado.'; return res.redirect('/dashboard'); }
      if (mens.status === 'pago') {
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada e não pode ser paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }

      const publicKey = mercadoPagoService.getPublicKey();
      if (!mercadoPagoService.isConfigured() || !publicKey) {
        return res.redirect('/mensalidades/' + mens.id + '/checkout-pro?metodo=cartao');
      }

      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      const pagador = mercadoPagoService.resolverDadosPagador(montarDadosAluno(mens), mens.id);
      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';

      return res.render('mensalidades/cartao', {
        title: 'Pagar com Cartão',
        mens,
        encargos,
        publicKey,
        payerEmail: pagador.email,
        payerCpf: pagador.cpf,
        voltarUrl: isAlunoOuResp ? '/dashboard' : '/mensalidades/' + mens.id
      });
    } catch (err) {
      console.error('Erro ao abrir tela de cartão:', err);
      return res.redirect('/mensalidades/' + req.params.id + '/checkout-pro?metodo=cartao');
    }
  },

  // POST /mensalidades/:id/cartao — Processa token seguro gerado pelo Card Payment Brick (sem dados crus)
  processarCartao: async (req, res) => {
    const querJson = req.is('application/json') || (req.headers.accept || '').includes('application/json');
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) {
        if (querJson) return res.status(404).json({ ok: false, erro: 'Mensalidade não encontrada.' });
        req.session.error = 'Mensalidade não encontrada.';
        return res.redirect('/mensalidades');
      }
      if (!await podAcessar(req, mens)) {
        if (querJson) return res.status(403).json({ ok: false, erro: 'Acesso negado.' });
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }
      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';
      const redirectDest = isAlunoOuResp ? '/dashboard' : '/mensalidades/' + mens.id;

      if (mens.status === 'pago') {
        if (querJson) return res.json({ ok: true, status: 'approved', mensagem: 'Esta mensalidade já está paga.', redirect: redirectDest });
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect(redirectDest);
      }
      if (mens.status === 'cancelado') {
        if (querJson) return res.status(400).json({ ok: false, erro: 'Esta mensalidade está cancelada e não pode ser paga.' });
        req.session.warning = 'Esta mensalidade está cancelada.';
        return res.redirect(redirectDest);
      }

      const {
        token,
        payment_method_id,
        payment_type_id,
        installments,
        issuer_id,
        payer,
        numero_cartao
      } = req.body || {};

      // Nunca aceita número de cartão cru no backend
      if (numero_cartao || !token || !payment_method_id) {
        if (querJson) {
          return res.status(400).json({
            ok: false,
            erro: 'Dados de cartão inválidos. Utilize o formulário oficial do Mercado Pago.'
          });
        }
        req.session.warning = 'Pagamentos com cartão devem ser concluídos diretamente pelo Mercado Pago.';
        return res.redirect('/mensalidades/' + mens.id + '/cartao');
      }

      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      const valorCobrar = Number(parseFloat(mens.valorTotal || mens.valor).toFixed(2));
      const baseUrl = resolverBaseUrl(req);

      const resultado = await mercadoPagoService.pagarCartao({
        mensalidade: mens,
        aluno: montarDadosAluno(mens),
        token,
        paymentMethodId: payment_method_id,
        paymentTypeId: payment_type_id,
        installments,
        issuerId: issuer_id,
        payerEmail: payer?.email,
        payerDocType: payer?.identification?.type,
        payerDocNumber: payer?.identification?.number,
        baseUrl
      });

      if (!resultado.sucesso) {
        return res.status(400).json({
          ok: false,
          erro: resultado.erro || 'Não foi possível processar o pagamento com cartão.'
        });
      }

      const metodoNorm = mercadoPagoService.normalizarMetodoPagamento(resultado.mpPayment);
      await registrarPagamentoMP({
        mensalidadeId: mens.id,
        gatewayId: resultado.paymentId,
        tipoApi: resultado.tipoApi || 'order',
        metodo: metodoNorm,
        valor: valorCobrar,
        status: resultado.status || 'pending'
      });

      if (resultado.status === 'approved') {
        const resBaixa = await baixarMensalidadePorPagamentoMP(mens, resultado.mpPayment, 'Cartão Transparente', baseUrl);
        if (resBaixa.baixada || resBaixa.motivo === 'ja_paga') {
          req.session.success = '🎉 Pagamento com cartão aprovado e confirmado pelo Mercado Pago!';
          return res.json({
            ok: true,
            status: 'approved',
            mensagem: 'Pagamento aprovado com sucesso!',
            redirect: redirectDest
          });
        }
      }

      if (['pending', 'in_process', 'authorized'].includes(resultado.status)) {
        try {
          await Mensalidade.update({ gateway_ref: resultado.paymentId }, { where: { id: mens.id } });
        } catch {}
        req.session.warning = '⏳ Pagamento em análise no Mercado Pago. A baixa será feita automaticamente assim que aprovar.';
        return res.json({
          ok: true,
          status: 'pending',
          status_detail: resultado.statusDetail,
          mensagem: resultado.mensagem,
          redirect: redirectDest
        });
      }

      return res.status(402).json({
        ok: false,
        status: resultado.status || 'rejected',
        status_detail: resultado.statusDetail,
        erro: resultado.mensagem
      });
    } catch (err) {
      console.error('Erro ao processar cartão:', err);
      if (querJson) return res.status(500).json({ ok: false, erro: 'Erro interno ao processar cartão.' });
      req.session.error = 'Erro ao processar pagamento com cartão.';
      return res.redirect('/mensalidades/' + req.params.id + '/cartao');
    }
  },

  // POST /mensalidades/:id/confirmar — Verifica pagamento real na API do Mercado Pago (sem baixa simulada)
  confirmarPagamento: async (req, res) => {
    try {
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Mensalidade não encontrada.'; return res.redirect('/mensalidades'); }
      if (!await podAcessar(req, mens)) { req.session.error = 'Acesso negado.'; return res.redirect('/mensalidades'); }
      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';
      const redirectDest = isAlunoOuResp ? '/dashboard' : '/mensalidades/' + mens.id;

      if (mens.status === 'pago') {
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect(redirectDest);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada.';
        return res.redirect(redirectDest);
      }
      if (!mercadoPagoService.isConfigured()) {
        req.session.error = 'Integração com Mercado Pago não configurada.';
        return res.redirect(redirectDest);
      }

      const mpPayment = await obterPagamentoRealMP(mens.id, mens.gateway_ref);
      if (mpPayment && mpPayment.status === 'approved') {
        const resBaixa = await baixarMensalidadePorPagamentoMP(mens, mpPayment, 'Consulta API', resolverBaseUrl(req));
        if (resBaixa.baixada || resBaixa.motivo === 'ja_paga') {
          req.session.success = '✅ Pagamento confirmado oficialmente pelo Mercado Pago!';
          return res.redirect(redirectDest);
        }
      }

      if (mpPayment && ['pending', 'in_process', 'authorized'].includes(mpPayment.status)) {
        req.session.warning = '⏳ O pagamento ainda está pendente de compensação no Mercado Pago. A baixa será feita automaticamente assim que aprovar.';
      } else if (!isAlunoOuResp) {
        req.session.warning = 'Nenhum pagamento aprovado foi encontrado no Mercado Pago. Para recebimentos presenciais, use a Baixa Manual.';
      } else {
        req.session.warning = 'Nenhum pagamento aprovado foi encontrado ainda no Mercado Pago. Aguarde a compensação ou conclua o pagamento.';
      }
      return res.redirect(redirectDest);
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao verificar pagamento: ' + err.message;
      res.redirect('/mensalidades');
    }
  },

  // GET /mensalidades/:id/checkout-pro — Emissão direta (Pix/Boleto Orders API) e Checkout Pro (fallback/Cartão)
  checkoutPro: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) {
        if (req.query.json) return res.status(404).json({ erro: 'Mensalidade não encontrada.' });
        req.session.error = 'Não encontrada.';
        return res.redirect('/mensalidades');
      }
      if (!await podAcessar(req, mens)) {
        if (req.query.json) return res.status(403).json({ erro: 'Acesso negado.' });
        req.session.error = 'Acesso negado.';
        return res.redirect('/mensalidades');
      }
      if (mens.status === 'pago') {
        if (req.query.json) return res.json({ erro: 'already_paid' });
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      if (mens.status === 'cancelado') {
        if (req.query.json) return res.json({ erro: 'cancelled' });
        req.session.warning = 'Esta mensalidade está cancelada e não pode ser paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }

      if (!mercadoPagoService.isConfigured()) {
        if (req.query.json) return res.json({ erro: 'not_configured' });
        req.session.warning = 'ℹ️ Para usar o Mercado Pago defina MP_ACCESS_TOKEN no arquivo .env.';
        return res.redirect('/mensalidades/' + mens.id + '/pagar');
      }

      const baseUrl = resolverBaseUrl(req);
      const metodo = ['pix', 'boleto', 'cartao'].includes(req.query.metodo) ? req.query.metodo : null;
      const isSandbox = mercadoPagoService.isSandbox();

      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      const valorCobrar = Number(parseFloat(mens.valorTotal || mens.valor).toFixed(2));
      const dadosAluno = montarDadosAluno(mens);

      const responderLink = (link, extras = {}) => {
        if (req.query.json) {
          return res.json({
            initPoint: link,
            sandboxInitPoint: link,
            sandboxMode: isSandbox,
            useModal: false,
            ...extras
          });
        }
        return res.redirect(link);
      };

      // ─── Abertura DIRETA no Mercado Pago para PIX (QR Code) e BOLETO (PDF) ───
      if (metodo === 'pix' || metodo === 'boleto') {
        const idsCandidatos = await listarGatewayIdsMensalidade(mens.id, mens.gateway_ref);
        const ativa = await mercadoPagoService.buscarCobrancaAtiva(mens.id, metodo, valorCobrar, idsCandidatos);

        if (ativa.aprovado) {
          await baixarMensalidadePorPagamentoMP(mens, ativa.aprovado, 'Consulta API', baseUrl);
          if (req.query.json) return res.json({ erro: 'already_paid' });
          req.session.success = '🎉 Esta mensalidade já foi paga no Mercado Pago!';
          return res.redirect('/mensalidades/' + mens.id);
        }

        if (ativa.pendente?.linkDireto) {
          await registrarPagamentoMP({
            mensalidadeId: mens.id,
            gatewayId: ativa.pendente.paymentId,
            tipoApi: ativa.pendente.tipoApi || 'order',
            metodo,
            valor: valorCobrar,
            status: 'pending',
            ticketUrl: ativa.pendente.linkDireto,
            copiaCola: ativa.pendente.copiaECola || null,
            qrcodeBase64: ativa.pendente.qrCodeBase64 || null,
            codigoBarras: ativa.pendente.codigoBarras || null,
            expiraEm: ativa.pendente.expiraEm || null
          });
          try {
            // Não define metodo_pagamento antes da confirmação real do pagamento
            await Mensalidade.update({
              gateway_ref: ativa.pendente.paymentId,
              payment_url: ativa.pendente.linkDireto,
              ...(metodo === 'pix' && ativa.pendente.copiaECola ? { pix_copia_cola: ativa.pendente.copiaECola } : {}),
              ...(metodo === 'pix' && ativa.pendente.qrCodeBase64 ? { pix_qrcode_base64: ativa.pendente.qrCodeBase64 } : {})
            }, { where: { id: mens.id } });

            if (metodo === 'boleto') {
              await salvarBoletoLocal(mens, {
                pdfUrl: ativa.pendente.linkDireto,
                paymentId: ativa.pendente.paymentId,
                codigoBarras: ativa.pendente.codigoBarras,
                valorCobrar,
                dataExpiracao: ativa.pendente.expiraEm ? formatarDataISOBR(ativa.pendente.expiraEm) : null
              });
            }
          } catch (dbErr) {
            console.warn('⚠️ Aviso ao atualizar cobrança reaproveitada:', dbErr.message);
          }

          return responderLink(ativa.pendente.linkDireto, {
            paymentId: ativa.pendente.paymentId,
            direto: true,
            reaproveitado: true,
            metodo
          });
        }

        // Cancela ordens pendentes antigas do mesmo método cujo valor ficou desatualizado (ex.: juros diários)
        if (Array.isArray(ativa.desatualizadas) && ativa.desatualizadas.length) {
          await cancelarTransacoesPendentes(ativa.desatualizadas);
        }

        if (metodo === 'pix') {
          const pixRes = await mercadoPagoService.gerarPix({
            mensalidade: mens,
            aluno: dadosAluno,
            baseUrl
          });
          if (pixRes.sucesso && pixRes.ticketUrl) {
            await registrarPagamentoMP({
              mensalidadeId: mens.id,
              gatewayId: pixRes.paymentId,
              tipoApi: pixRes.tipoApi || 'order',
              metodo: 'pix',
              valor: valorCobrar,
              status: 'pending',
              ticketUrl: pixRes.ticketUrl,
              copiaCola: pixRes.copiaECola || null,
              qrcodeBase64: pixRes.qrCodeBase64 || null,
              expiraEm: pixRes.expiraEm || null
            });
            try {
              await Mensalidade.update({
                gateway_ref: pixRes.paymentId,
                payment_url: pixRes.ticketUrl,
                pix_copia_cola: pixRes.copiaECola || null,
                pix_qrcode_base64: pixRes.qrCodeBase64 || null
              }, { where: { id: mens.id } });
            } catch (dbErr) {
              console.warn('⚠️ Não foi possível salvar dados Pix:', dbErr.message);
            }
            return responderLink(pixRes.ticketUrl, {
              paymentId: pixRes.paymentId,
              direto: true,
              metodo: 'pix'
            });
          }
          console.info(`ℹ️ [Mercado Pago] Fallback Checkout Pro (Pix) para mensalidade #${mens.id}: ${pixRes.erro || 'sem ticket_url'}`);
        } else if (metodo === 'boleto') {
          const bolRes = await mercadoPagoService.gerarBoleto({
            mensalidade: mens,
            aluno: dadosAluno,
            baseUrl
          });
          if (bolRes.sucesso && bolRes.pdfUrl) {
            await registrarPagamentoMP({
              mensalidadeId: mens.id,
              gatewayId: bolRes.paymentId,
              tipoApi: bolRes.tipoApi || 'order',
              metodo: 'boleto',
              valor: valorCobrar,
              status: 'pending',
              ticketUrl: bolRes.pdfUrl,
              codigoBarras: bolRes.codigoBarras || null,
              expiraEm: bolRes.expiraEm || null
            });
            try {
              await Mensalidade.update({
                gateway_ref: bolRes.paymentId,
                payment_url: bolRes.pdfUrl
              }, { where: { id: mens.id } });

              await salvarBoletoLocal(mens, {
                pdfUrl: bolRes.pdfUrl,
                paymentId: bolRes.paymentId,
                codigoBarras: bolRes.codigoBarras,
                valorCobrar,
                dataExpiracao: bolRes.dataExpiracao
              });
            } catch (dbErr) {
              console.warn('⚠️ Não foi possível salvar registro do boleto:', dbErr.message);
            }
            return responderLink(bolRes.pdfUrl, {
              paymentId: bolRes.paymentId,
              direto: true,
              metodo: 'boleto'
            });
          }
          console.info(`ℹ️ [Mercado Pago] Fallback Checkout Pro (Boleto) para mensalidade #${mens.id}: ${bolRes.erro || 'sem pdf_url'}`);
        }
      }

      // ─── Checkout Pro filtrado (fallback ou link alternativo de cartão) ───
      const prefRes = await mercadoPagoService.criarPreferenciaCheckoutPro({
        mensalidade: mens,
        aluno: dadosAluno,
        baseUrl,
        metodo
      });

      if (!prefRes.sucesso) {
        if (req.query.json) return res.json({ erro: prefRes.mensagem });
        req.session.error = prefRes.mensagem;
        return res.redirect('/mensalidades/' + mens.id + '/pagar');
      }

      const urlCheckout = (isSandbox && prefRes.sandboxInitPoint) ? prefRes.sandboxInitPoint : prefRes.initPoint;
      try {
        // Preserva gateway_ref se já houver um Order/Payment real (ORD... ou numérico) salvo
        const updateData = { payment_url: urlCheckout };
        if (!mercadoPagoService.isValidTransactionId(mens.gateway_ref)) {
          updateData.gateway_ref = prefRes.preferenceId;
        }
        await Mensalidade.update(updateData, { where: { id: mens.id } });
      } catch (dbErr) {
        console.warn('⚠️ Não foi possível salvar payment_url na mensalidade:', dbErr.message);
      }

      if (req.query.json) {
        return res.json({
          preferenceId: prefRes.preferenceId,
          publicKey: mercadoPagoService.getPublicKey(),
          initPoint: prefRes.initPoint,
          sandboxInitPoint: prefRes.sandboxInitPoint,
          sandboxMode: isSandbox,
          direto: false,
          metodo,
          useModal: false
        });
      }

      return res.redirect(urlCheckout);
    } catch (err) {
      console.error('Erro no Checkout MP:', err);
      if (req.query.json) return res.json({ erro: err.message });
      req.session.error = 'Erro ao conectar com Mercado Pago: ' + err.message;
      res.redirect('/mensalidades/' + req.params.id + '/pagar');
    }
  },

  // GET /mensalidades/:id/retorno-mp — Retorno após pagamento no Mercado Pago (sempre validado na API oficial)
  retornoMp: async (req, res) => {
    try {
      const { id } = req.params;
      const { status, payment_id, collection_id } = req.query;
      const mens = await Mensalidade.findByPk(id);
      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';
      const redirectDest = isAlunoOuResp ? '/dashboard' : '/mensalidades/' + (mens ? mens.id : id);

      if (!mens) {
        req.session.error = 'Mensalidade não encontrada.';
        return res.redirect(redirectDest);
      }
      if (!await podAcessar(req, mens)) {
        req.session.error = 'Acesso negado.';
        return res.redirect('/dashboard');
      }
      if (mens.status === 'pago') {
        req.session.success = '🎉 Pagamento já confirmado pelo Mercado Pago!';
        return res.redirect(redirectDest);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada.';
        return res.redirect(redirectDest);
      }

      if (status === 'failure') {
        req.session.warning = 'O pagamento não foi concluído ou foi cancelado no Mercado Pago.';
        return res.redirect(redirectDest);
      }

      const idPagamento = payment_id || collection_id || mens.gateway_ref;
      const mpPayment = await obterPagamentoRealMP(mens.id, idPagamento);

      if (mpPayment && mpPayment.status === 'approved') {
        const resBaixa = await baixarMensalidadePorPagamentoMP(mens, mpPayment, 'Retorno Checkout', resolverBaseUrl(req));
        if (resBaixa.baixada || resBaixa.motivo === 'ja_paga') {
          req.session.success = '🎉 Pagamento aprovado e confirmado pelo Mercado Pago!';
        } else {
          req.session.warning = 'Pagamento localizado, mas o valor ou a referência divergem da mensalidade. Verifique com a secretaria.';
        }
      } else if (
        (mpPayment && ['pending', 'in_process', 'authorized'].includes(mpPayment.status)) ||
        status === 'pending'
      ) {
        req.session.warning = '⏳ Seu pagamento está em processamento no Mercado Pago. A baixa será feita automaticamente assim que for aprovado.';
      } else {
        req.session.warning = 'Ainda não foi possível confirmar a aprovação do pagamento no Mercado Pago.';
      }

      return res.redirect(redirectDest);
    } catch (err) {
      console.error('Erro no retorno do Mercado Pago:', err);
      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';
      return res.redirect(isAlunoOuResp ? '/dashboard' : '/mensalidades/' + req.params.id);
    }
  },

  // GET /mensalidades/:id/verificar-status — API para checagem em tempo real (Order + Payment + histórico)
  verificarStatus: async (req, res) => {
    try {
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) return res.status(404).json({ error: 'Mensalidade não encontrada' });
      if (!await podAcessar(req, mens)) return res.status(403).json({ error: 'Acesso negado' });

      const isAlunoOuResp = req.session?.usuario?.perfil === 'aluno' || req.session?.usuario?.perfil === 'responsavel';
      const redirectDest = isAlunoOuResp ? '/dashboard' : '/mensalidades/' + mens.id;

      if (mens.status === 'pago') {
        return res.json({ pago: true, status: 'pago', redirect: redirectDest });
      }
      if (mens.status === 'cancelado') {
        return res.json({ pago: false, status: 'cancelado' });
      }

      const mpData = await obterPagamentoRealMP(mens.id, mens.gateway_ref);
      if (mpData && mpData.status === 'approved') {
        const resBaixa = await baixarMensalidadePorPagamentoMP(mens, mpData, 'API', resolverBaseUrl(req));
        if (resBaixa.baixada || resBaixa.motivo === 'ja_paga') {
          return res.json({ pago: true, status: 'pago', redirect: redirectDest });
        }
      }

      return res.json({ pago: false, status: mens.status, status_mp: mpData?.status || null });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  },

  // POST /webhook/mercadopago — Webhook oficial / IPN (suporta order e payment, roda antes da sessão)
  webhookMp: async (req, res) => {
    try {
      const { type, data, action } = req.body || {};
      const topic = req.query.topic || req.query.type;
      const resourceId = data?.id || req.query['data.id'] || req.query.id;
      const signatureDataId = req.query['data.id'] || req.query.id || data?.id;
      const ehOrdem =
        type === 'order' ||
        topic === 'order' ||
        (typeof action === 'string' && action.startsWith('order.'));
      const ehPagamento =
        type === 'payment' ||
        topic === 'payment' ||
        (typeof action === 'string' && action.includes('payment'));

      if ((ehOrdem || ehPagamento) && resourceId) {
        const assinaturaValida = mercadoPagoService.validarAssinaturaWebhook({
          headers: req.headers,
          dataId: signatureDataId
        });
        if (!assinaturaValida) {
          console.warn(`⚠️ [Webhook MP] Assinatura inválida recebida para transação #${resourceId}.`);
          return res.status(401).send('Invalid signature');
        }

        const mpPayment = ehOrdem
          ? await mercadoPagoService.consultarOrdem(resourceId)
          : await mercadoPagoService.consultarPagamento(resourceId);

        if (mpPayment) {
          const mensId = mpPayment.external_reference;
          if (mensId) {
            await registrarPagamentoMP({
              mensalidadeId: Number(mensId),
              gatewayId: mpPayment.id,
              tipoApi: ehOrdem || mpPayment.source === 'order' ? 'order' : 'payment',
              metodo: mercadoPagoService.normalizarMetodoPagamento(mpPayment),
              valor: mpPayment.transaction_amount || 0,
              status: mpPayment.status || 'pending'
            });

            if (mpPayment.status === 'approved') {
              const mens = await Mensalidade.findByPk(mensId);
              if (mens) {
                const resBaixa = await baixarMensalidadePorPagamentoMP(mens, mpPayment, 'Webhook', resolverBaseUrl(req));
                if (resBaixa.baixada) {
                  console.log(`✅ [Webhook MP] Mensalidade #${mensId} marcada como paga (R$${resBaixa.valorPago.toFixed(2)}, ${resBaixa.metodo})!`);
                }
              }
            }
          }
        }
      }
      return res.status(200).send('OK');
    } catch (err) {
      console.error('❌ [Webhook MP] Erro:', err.message);
      return res.status(200).send('OK');
    }
  },

  // ─── FLUXO FÍSICO: Baixa Manual (admin) — todos os métodos ─────────────

  // GET /mensalidades/:id/baixa-manual
  formBaixaManual: async (req, res) => {
    try {
      await Mensalidade.atualizarVencidas();
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Não encontrada.'; return res.redirect('/mensalidades'); }
      if (mens.status === 'pago') {
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada e não pode receber baixa.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      const encargos = Mensalidade.calcularEncargos(mens);
      Object.assign(mens, encargos);
      const returnTo = String(req.query.return_to || '').trim();
      let voltarUrl = '/mensalidades/' + mens.id;
      if (returnTo.startsWith('/') && !returnTo.startsWith('//') && !returnTo.includes('/baixa-manual')) {
        voltarUrl = returnTo;
      } else {
        const refSeguro = resolverRefererSeguro(req, '');
        if (refSeguro && !refSeguro.includes('/baixa-manual')) voltarUrl = refSeguro;
      }
      res.render('mensalidades/receber', { title: 'Pagar em Dinheiro', mens, encargos, voltarUrl });
    } catch (err) { console.error(err); req.session.error = 'Erro.'; res.redirect('/mensalidades'); }
  },

  // POST /mensalidades/:id/baixa-manual — Registra pagamento presencial com validação e update atômico
  baixaManual: async (req, res) => {
    try {
      const {
        data_pagamento, valor_pago, observacoes, metodo_pagamento,
        bandeira_cartao, parcelas_cartao
      } = req.body;
      const mens = await Mensalidade.findByPk(req.params.id);
      if (!mens) { req.session.error = 'Não encontrada.'; return res.redirect('/mensalidades'); }
      if (mens.status === 'pago') {
        req.session.warning = 'Esta mensalidade já está paga.';
        return res.redirect('/mensalidades/' + mens.id);
      }
      if (mens.status === 'cancelado') {
        req.session.warning = 'Esta mensalidade está cancelada e não pode receber baixa.';
        return res.redirect('/mensalidades/' + mens.id);
      }

      const metodosPermitidos = ['dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'transferencia', 'boleto'];
      const metodo = metodosPermitidos.includes(metodo_pagamento) ? metodo_pagamento : 'dinheiro';
      const encargos = Mensalidade.calcularEncargos(mens);

      // Aceita 0.00 (bolsa/isenção 100%), mas rejeita negativo ou inválido
      let valorPagoFinal;
      if (valor_pago !== undefined && valor_pago !== null && String(valor_pago).trim() !== '') {
        const parsed = parseFloat(String(valor_pago).replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed < 0) {
          req.session.error = 'Informe um valor recebido válido (maior ou igual a R$ 0,00).';
          return res.redirect(resolverRefererSeguro(req, '/mensalidades/' + mens.id + '/baixa-manual'));
        }
        valorPagoFinal = Number(parsed.toFixed(2));
      } else {
        valorPagoFinal = encargos.valorTotal;
      }

      const metodoLabel = METODOS_LABEL[metodo] || metodo;
      let detalhesCartao = '';
      if (metodo === 'cartao_credito' && bandeira_cartao) {
        const parc = Math.min(12, Math.max(1, parseInt(parcelas_cartao, 10) || 1));
        detalhesCartao = ` — ${bandeira_cartao}${parc > 1 ? ` em ${parc}x` : ''}`;
      } else if (metodo === 'cartao_debito' && bandeira_cartao) {
        detalhesCartao = ` — ${bandeira_cartao}`;
      }

      const hojeISO = formatarDataISOBR();
      const dataPagFinal = (data_pagamento && /^\d{4}-\d{2}-\d{2}$/.test(String(data_pagamento).trim()))
        ? String(data_pagamento).trim()
        : hojeISO;

      const obsManual = observacoes && String(observacoes).trim()
        ? String(observacoes).trim()
        : null;

      const gatewayAnterior = mens.gateway_ref;
      const [, meta] = await db.query(
        `UPDATE mensalidades
            SET data_pagamento = $1,
                valor_pago = $2,
                metodo_pagamento = $3,
                status = 'pago',
                gateway_ref = NULL,
                observacoes = $4,
                updated_at = NOW()
          WHERE id = $5 AND status NOT IN ('pago', 'cancelado')`,
        [dataPagFinal, valorPagoFinal, metodo, obsManual, mens.id]
      );

      if (meta.rowCount === 0) {
        req.session.warning = 'Esta mensalidade já foi atualizada anteriormente.';
        return res.redirect('/mensalidades/' + mens.id);
      }

      await db.query(`UPDATE boletos SET status = 'pago' WHERE mensalidade_id = $1`, [mens.id]);

      // Cancela cobranças online pendentes e envia e-mail de confirmação antes da resposta (serverless-safe)
      await Promise.race([
        Promise.allSettled([
          listarGatewayIdsMensalidade(mens.id, gatewayAnterior).then((ids) => cancelarTransacoesPendentes(ids)),
          dispararEmailConfirmacao(mens, {
            valorPago: valorPagoFinal,
            dataPagamento: dataPagFinal,
            metodo,
            baseUrl: resolverBaseUrl(req)
          })
        ]),
        new Promise((resolve) => setTimeout(resolve, 4000))
      ]);

      const icones = { dinheiro: '💵', pix: '📱', cartao_credito: '💳', cartao_debito: '💳', transferencia: '🏦', boleto: '🏧' };
      req.session.success = `${icones[metodo] || '✅'} Pagamento via ${metodoLabel}${detalhesCartao} registrado com sucesso!`;
      const returnTo = String(req.body.return_to || '').trim();
      const destinoPadrao = '/mensalidades/' + mens.id;
      if (returnTo.startsWith('/') && !returnTo.startsWith('//') && !returnTo.includes('/baixa-manual')) {
        return res.redirect(returnTo);
      }
      const refSeguro = resolverRefererSeguro(req, destinoPadrao);
      return res.redirect(refSeguro.includes('/baixa-manual') ? destinoPadrao : refSeguro);
    } catch (err) {
      console.error(err);
      req.session.error = 'Erro ao registrar pagamento: ' + err.message;
      res.redirect('/mensalidades/' + req.params.id + '/baixa-manual');
    }
  },

  // ─── GERAR MENSALIDADE MANUAL (admin) ───────────────────────────────────

  // POST /mensalidades/gerar
  gerar: async (req, res) => {
    try {
      const { matricula_id, aluno_id, mes_referencia, ano_referencia, valor, vencimento } = req.body;

      if (!matricula_id || !aluno_id || !mes_referencia || !ano_referencia || !valor || !vencimento) {
        req.session.error = 'Preencha todos os campos obrigatórios.';
        return res.redirect('/mensalidades');
      }

      const mesNum = parseInt(mes_referencia, 10);
      const anoNum = parseInt(ano_referencia, 10);
      const valorNum = parseFloat(valor);
      if (mesNum < 1 || mesNum > 12 || anoNum < 2020 || anoNum > 2100 || !Number.isFinite(valorNum) || valorNum <= 0) {
        req.session.error = 'Informe mês, ano e valor válidos (valor maior que zero).';
        return res.redirect('/mensalidades');
      }

      const matIdNum = parseInt(matricula_id, 10);
      const alunoIdNum = parseInt(aluno_id, 10);
      const [matRows] = await db.query(
        'SELECT id FROM matriculas WHERE id = $1 AND aluno_id = $2 LIMIT 1',
        [matIdNum, alunoIdNum]
      );
      if (!matRows.length) {
        req.session.error = 'A matrícula informada não pertence ao aluno selecionado.';
        return res.redirect('/mensalidades');
      }

      await Mensalidade.create({
        matricula_id: matIdNum,
        aluno_id: alunoIdNum,
        mes_referencia: mesNum,
        ano_referencia: anoNum,
        valor: Number(valorNum.toFixed(2)),
        vencimento
      });

      req.session.success = '✅ Mensalidade gerada com sucesso!';
      res.redirect('/mensalidades');
    } catch (err) {
      if (err.code === '23505') req.session.error = '⚠️ Já existe mensalidade para esta matrícula neste mês/ano.';
      else req.session.error = 'Não foi possível gerar a mensalidade.';
      res.redirect('/mensalidades');
    }
  }
};

module.exports = mensalidadeController;
