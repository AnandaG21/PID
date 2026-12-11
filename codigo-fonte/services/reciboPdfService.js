const { resolverLogo, limparTexto, formatarMoedaBR } = require('./comprovantePdfService');

let _PDFDocument = null;
let _SVGtoPDF = null;
function carregarPdfDeps() {
  if (!_PDFDocument) _PDFDocument = require('pdfkit');
  if (!_SVGtoPDF) _SVGtoPDF = require('svg-to-pdfkit');
  return { PDFDocument: _PDFDocument, SVGtoPDF: _SVGtoPDF };
}

const MESES_EXTENSO = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const METODOS_LABEL = {
  pix: 'Pix',
  boleto: 'Boleto Bancário',
  cartao_credito: 'Cartão de Crédito',
  cartao_debito: 'Cartão de Débito',
  dinheiro: 'Dinheiro (espécie)',
  transferencia: 'Transferência Bancária (TED/DOC)',
  mercadopago: 'Mercado Pago'
};

function formatarDataCalendarioBR(valor) {
  if (!valor) return 'Não informado';
  if (typeof valor === 'string') {
    const m = valor.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return 'Não informado';
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0) {
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  }
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function mascararDocumento(cpf) {
  const num = String(cpf || '').replace(/\D/g, '');
  if (num.length !== 11) return limparTexto(cpf) || 'Não informado';
  return `${num.slice(0, 3)}.${num.slice(3, 6)}.${num.slice(6, 9)}-${num.slice(9)}`;
}

const BANDEIRAS_LABEL = {
  visa: 'Visa',
  master: 'Mastercard',
  elo: 'Elo',
  amex: 'American Express',
  hipercard: 'Hipercard',
  debvisa: 'Visa Débito',
  debmaster: 'Mastercard Débito',
  debelo: 'Elo Débito',
  pix: 'Pix',
  bolbradesco: 'Boleto Bancário (Bradesco)'
};

function formatarDataHoraBR(valor) {
  if (!valor) return null;
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  const data = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${data} às ${hora}`;
}

/**
 * Gera o buffer PDF oficial do Recibo de Pagamento de Mensalidade (A4 retrato, 1 página).
 * Quando houver pagamento via Mercado Pago (`mpDetalhes`), inclui os dados oficiais
 * de autenticação retornados pela API (ID da ordem/pagamento, código de autorização, NSU, bandeira e parcelas).
 */
function gerarReciboPagamentoPDF(mens, site = {}, mpDetalhes = null) {
  return new Promise((resolve, reject) => {
    const { PDFDocument, SVGtoPDF } = carregarPdfDeps();
    const M = 34;
    const TOP = 30;
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: TOP, bottom: 20, left: M, right: M },
      info: {
        Title: `Recibo de Pagamento #${mens.id}`,
        Author: limparTexto(site.school_name || 'Sistema Escola Musical — SEM')
      }
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const contentW = pageW - M * 2;

    const nomeEscola = limparTexto(site.nome_escola || site.school_name || 'Ateliê Musical SNS');
    const cnpjEscola = limparTexto(site.cnpj || site.school_cnpj || '');
    const enderecoEscola = limparTexto(
      site.endereco
        ? [site.endereco, site.cidade].filter(Boolean).join(' — ')
        : (site.contact_address || site.address || 'Avenida da Saudade, 572 — Presidente Prudente, SP')
    );
    const telEscola = limparTexto(site.telefone || site.contact_phone || site.phone || '(18) 3272-2754');
    const emailEscola = limparTexto(site.email || site.contact_email || '');
    const logoUrl = site.logo_url || '/assets/img/Escola%20Musical.png';
    doc.info.Author = nomeEscola;

    const mesNome = MESES_EXTENSO[(Number(mens.mes_referencia) || 1) - 1] || String(mens.mes_referencia);
    const refTexto = `${mesNome}/${mens.ano_referencia}`;
    const protocolo = `REC-${mens.ano_referencia || new Date().getFullYear()}-${String(mens.id).padStart(5, '0')}`;

    const valorOriginal = Number(parseFloat(mens.valor || 0).toFixed(2));
    const valorPago = Number(parseFloat(mens.valor_pago != null ? mens.valor_pago : valorOriginal).toFixed(2));
    const diferenca = Number((valorPago - valorOriginal).toFixed(2));
    const metodoLabel = METODOS_LABEL[mens.metodo_pagamento] || limparTexto(mens.metodo_pagamento || 'Não informado');

    const agora = new Date();
    const dataEmissao = agora.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const horaEmissao = agora.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

    // ─── Cabeçalho Institucional ──────────────────────────────────────────────
    let y = TOP;
    const logoInfo = resolverLogo(logoUrl);
    const headerBoxW = 138;
    let infoX = M;

    if (logoInfo) {
      const maxH = 44;
      const maxW = 128;
      if (logoInfo.tipo === 'svg') {
        const ratio = logoInfo.ratio || 2;
        let w = maxH * ratio;
        let h = maxH;
        if (w > maxW) {
          w = maxW;
          h = w / ratio;
        }
        try {
          SVGtoPDF(doc, logoInfo.dados, M, y + (maxH - h) / 2, { width: w, height: h, preserveAspectRatio: 'xMinYMid meet' });
          infoX = M + w + 12;
        } catch {
          infoX = M;
        }
      } else if (logoInfo.tipo === 'raster') {
        try {
          doc.image(logoInfo.dados, M, y, { fit: [maxW, maxH] });
          infoX = M + maxW + 12;
        } catch {
          infoX = M;
        }
      }
    }

    const infoW = Math.max(120, contentW - (infoX - M) - headerBoxW - 10);
    doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#0f172a')
      .text(nomeEscola, infoX, y + 2, { width: infoW });

    const linhasSub = [];
    if (cnpjEscola) linhasSub.push(`CNPJ: ${cnpjEscola}`);
    if (enderecoEscola) linhasSub.push(enderecoEscola);
    const contato = [telEscola, emailEscola].filter(Boolean).join(' · ');
    if (contato) linhasSub.push(contato);

    doc.font('Helvetica').fontSize(7.8).fillColor('#475569');
    if (linhasSub.length) {
      doc.text(linhasSub.join('\n'), infoX, doc.y + 2, { width: infoW, lineGap: 1.5 });
    } else {
      doc.text('Sistema de Gestão Escolar — Comprovante Financeiro', infoX, doc.y + 2, { width: infoW });
    }

    const leftBottom = Math.max(y + 46, doc.y);

    // Caixa de protocolo (direita)
    const protoX = M + contentW - headerBoxW;
    doc.roundedRect(protoX, y, headerBoxW, 44, 5).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#64748b')
      .text('RECIBO / PROTOCOLO', protoX + 8, y + 7, { width: headerBoxW - 16, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0f172a')
      .text(protocolo, protoX + 8, y + 18, { width: headerBoxW - 16, align: 'center' });
    doc.font('Helvetica').fontSize(7.2).fillColor('#64748b')
      .text(`Emitido em ${dataEmissao}`, protoX + 8, y + 32, { width: headerBoxW - 16, align: 'center' });

    y = leftBottom + 10;
    doc.moveTo(M, y).lineTo(M + contentW, y).lineWidth(1.5).strokeColor('#0f172a').stroke();

    // ─── Título + Selo PAGO ──────────────────────────────────────────────────
    y += 16;
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f172a')
      .text('RECIBO DE PAGAMENTO DE MENSALIDADE', M, y, { width: contentW, align: 'center' });
    y = doc.y + 4;
    doc.font('Helvetica').fontSize(9.2).fillColor('#475569')
      .text(`Referência: ${refTexto}`, M, y, { width: contentW, align: 'center' });

    // Destaque de valor pago
    y = doc.y + 14;
    doc.roundedRect(M, y, contentW, 56, 8).fillAndStroke('#ecfdf5', '#10b981');
    doc.roundedRect(M + 16, y + 17, 68, 22, 11).fill('#059669');
    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#ffffff')
      .text('QUITADO', M + 16, y + 23.5, { width: 68, align: 'center' });

    doc.font('Helvetica').fontSize(8.5).fillColor('#065f46')
      .text('VALOR TOTAL RECEBIDO', M + 100, y + 13, { width: contentW - 116, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#047857')
      .text(formatarMoedaBR(valorPago), M + 100, y + 24, { width: contentW - 116, align: 'right' });

    // Texto declaratório
    y += 72;
    const pagadorNome = limparTexto(mens.aluno_responsavel || mens.aluno_nome || 'Aluno');
    const alunoNome = limparTexto(mens.aluno_nome || 'Aluno');
    const cursoNome = limparTexto(mens.curso_nome || 'Curso musical');
    const dataPagTexto = formatarDataCalendarioBR(mens.data_pagamento);

    doc.font('Helvetica').fontSize(9.8).fillColor('#1e293b')
      .text('Recebemos em favor de ', M, y, { width: contentW, align: 'left', continued: true, lineGap: 3 })
      .font('Helvetica-Bold').text(`${nomeEscola} `, { continued: true })
      .font('Helvetica').text('a importância de ', { continued: true })
      .font('Helvetica-Bold').text(`${formatarMoedaBR(valorPago)}`, { continued: true })
      .font('Helvetica').text(', paga em ', { continued: true })
      .font('Helvetica-Bold').text(`${dataPagTexto} `, { continued: true })
      .font('Helvetica').text('por meio de ', { continued: true })
      .font('Helvetica-Bold').text(metodoLabel, { continued: true })
      .font('Helvetica').text(', referente à mensalidade de ', { continued: true })
      .font('Helvetica-Bold').text(`${refTexto} `, { continued: true })
      .font('Helvetica').text('do(a) aluno(a) ', { continued: true })
      .font('Helvetica-Bold').text(`${alunoNome} `, { continued: true })
      .font('Helvetica').text('no curso ', { continued: true })
      .font('Helvetica-Bold').text(cursoNome, { continued: true })
      .font('Helvetica').text(', dando plena e geral quitação para a parcela especificada.');

    y = doc.y + 18;

    // ─── Helper de seção com grade bordada ───────────────────────────────────
    const desenharSecao = (titulo, linhas) => {
      doc.rect(M, y, contentW, 20).fillAndStroke('#f1f5f9', '#cbd5e1');
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a')
        .text(titulo.toUpperCase(), M + 10, y + 6, { width: contentW - 20 });
      y += 20;

      linhas.forEach((cols) => {
        const totalWeight = cols.reduce((acc, c) => acc + (c.peso || 1), 0);
        const rowH = 31;
        let cx = M;
        cols.forEach((col) => {
          const colW = contentW * ((col.peso || 1) / totalWeight);
          doc.rect(cx, y, colW, rowH).strokeColor('#cbd5e1').lineWidth(0.75).stroke();
          doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#64748b')
            .text(limparTexto(col.label).toUpperCase(), cx + 8, y + 5.5, { width: colW - 16, ellipsis: true, lineBreak: false });
          doc.font(col.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(col.fontSize || 8.9).fillColor(col.cor || '#0f172a')
            .text(limparTexto(col.valor || '—'), cx + 8, y + 16, { width: colW - 16, ellipsis: true, lineBreak: false });
          cx += colW;
        });
        y += rowH;
      });
      y += 10;
    };

    const cpfExibir = mens.aluno_cpf ? mascararDocumento(mens.aluno_cpf) : (mens.aluno_cpf_responsavel ? mascararDocumento(mens.aluno_cpf_responsavel) : 'Não informado');

    desenharSecao('1. Dados do Aluno e Pagador', [
      [
        { label: 'Aluno(a)', valor: alunoNome, bold: true },
        { label: 'RA', valor: mens.aluno_ra || '—' },
        { label: 'CPF', valor: cpfExibir }
      ],
      [
        { label: 'Responsável / Pagador', valor: pagadorNome },
        { label: 'E-mail', valor: mens.aluno_email || mens.aluno_email_responsavel || 'Não informado' }
      ]
    ]);

    desenharSecao('2. Dados Acadêmicos', [
      [
        { label: 'Matrícula', valor: mens.matricula_numero || '—', bold: true },
        { label: 'Curso', valor: cursoNome },
        { label: 'Turma', valor: mens.turma_nome || '—' }
      ]
    ]);

    const labelDif = diferenca > 0 ? 'Encargos / Multa e Juros' : (diferenca < 0 ? 'Desconto / Bolsa' : 'Ajustes / Encargos');
    const valorDif = diferenca > 0
      ? `+ ${formatarMoedaBR(diferenca)}`
      : (diferenca < 0 ? `- ${formatarMoedaBR(Math.abs(diferenca))}` : 'R$ 0,00');

    const ehPresencial = mens.metodo_pagamento === 'dinheiro' || mens.metodo_pagamento === 'transferencia';
    const mpAprovado = !ehPresencial && mpDetalhes && mpDetalhes.id && mpDetalhes.status === 'approved' ? mpDetalhes : null;
    const idTransacaoExibir = mpAprovado
      ? String(mpAprovado.id)
      : (!ehPresencial && mens.gateway_ref && (!mpDetalhes || mpDetalhes.status === 'approved')
        ? mens.gateway_ref
        : 'Recebimento presencial');

    const linhasPag = [
      [
        { label: 'Mês de Referência', valor: refTexto, bold: true },
        { label: 'Data de Vencimento', valor: formatarDataCalendarioBR(mens.vencimento) },
        { label: 'Data do Pagamento', valor: dataPagTexto, bold: true }
      ],
      [
        { label: 'Valor Original', valor: formatarMoedaBR(valorOriginal) },
        { label: labelDif, valor: valorDif, cor: diferenca > 0 ? '#b91c1c' : (diferenca < 0 ? '#047857' : '#475569') },
        { label: 'Valor Pago', valor: formatarMoedaBR(valorPago), bold: true, cor: '#047857' }
      ],
      [
        { label: 'Forma de Pagamento', valor: metodoLabel, bold: true },
        { label: 'Identificador da Transação', valor: idTransacaoExibir }
      ]
    ];

    desenharSecao('3. Detalhamento Financeiro', linhasPag);

    // ─── Seção 4: Dados oficiais retornados pela API do Mercado Pago (somente se aprovado) ─
    if (mpAprovado) {
      const pmId = String(mpAprovado.payment_method_id || '').toLowerCase();
      const bandeiraTexto = BANDEIRAS_LABEL[pmId] || (pmId ? pmId.toUpperCase() : metodoLabel);
      const parc = Number(mpAprovado.installments || 0);
      const parcValor = mpAprovado.installment_amount
        ? formatarMoedaBR(mpAprovado.installment_amount)
        : (parc > 0 ? formatarMoedaBR(valorPago / parc) : null);
      const ult4 = mpAprovado.card?.last_four_digits ? ` (final ${mpAprovado.card.last_four_digits})` : '';
      const meioDetalhado = parc > 0
        ? `${bandeiraTexto}${ult4} — ${parc}x de ${parcValor}`
        : `${bandeiraTexto}${ult4}`;

      const dataHoraAprov = formatarDataHoraBR(mpAprovado.date_approved || mpAprovado.date_last_updated) || dataPagTexto;
      const authCode = mpAprovado.authorization_code || '—';
      const nsuRef = mpAprovado.network_transaction_id || mpAprovado.reference_id || '—';
      const txId = mpAprovado.payment_tx_id || String(mpAprovado.id);
      const statusMP = 'Aprovado / Creditado';

      desenharSecao('4. Autenticação Oficial — Mercado Pago', [
        [
          { label: 'ID do Pagamento (MP)', valor: txId, bold: true, peso: 1.5, fontSize: 8.2 },
          { label: 'Código de Autorização', valor: authCode, bold: true, peso: 0.75 },
          { label: 'NSU / Referência Rede', valor: nsuRef, peso: 0.75 }
        ],
        [
          { label: 'Bandeira / Parcelamento', valor: meioDetalhado, peso: 1.5 },
          { label: 'Data/Hora da Aprovação', valor: dataHoraAprov, peso: 0.75, fontSize: 8.2 },
          { label: 'Status no Gateway', valor: statusMP, bold: true, cor: '#047857', peso: 0.75 }
        ]
      ]);
    }

    if (mens.observacoes && limparTexto(mens.observacoes)) {
      const obs = limparTexto(mens.observacoes);
      doc.font('Helvetica').fontSize(8.4);
      const obsH = Math.max(28, doc.heightOfString(obs, { width: contentW - 20 }) + 18);
      doc.roundedRect(M, y, contentW, obsH, 4).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.font('Helvetica-Bold').fontSize(6.9).fillColor('#64748b')
        .text('OBSERVAÇÕES', M + 10, y + 6, { lineBreak: false });
      doc.font('Helvetica').fontSize(8.4).fillColor('#334155')
        .text(obs, M + 10, y + 16, { width: contentW - 20 });
      y += obsH + 16;
    } else {
      y += 12;
    }

    // ─── Rodapé de Autenticidade (sem linha de assinatura) ───────────────────
    const footerY = y + 10;
    doc.moveTo(M, footerY).lineTo(M + contentW, footerY).lineWidth(0.75).strokeColor('#cbd5e1').stroke();
    doc.font('Helvetica').fontSize(7.8).fillColor('#64748b')
      .text(`Recibo gerado eletronicamente em ${dataEmissao} às ${horaEmissao} — dispensa assinatura.`, M, footerY + 8, { lineBreak: false });

    doc.font('Helvetica-Bold').fontSize(7.8);
    const numW = doc.widthOfString(protocolo);
    doc.font('Helvetica').fontSize(7.8);
    const lblText = 'Protocolo: ';
    const lblW = doc.widthOfString(lblText);
    const rightEdge = M + contentW;
    doc.fillColor('#64748b').text(lblText, rightEdge - numW - lblW, footerY + 8, { lineBreak: false });
    doc.font('Helvetica-Bold').fillColor('#475569').text(protocolo, rightEdge - numW, footerY + 8, { lineBreak: false });

    doc.end();
  });
}

module.exports = { gerarReciboPagamentoPDF, METODOS_LABEL };
