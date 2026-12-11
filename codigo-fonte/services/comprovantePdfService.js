const fs = require('fs');
const path = require('path');

let _PDFDocument = null;
let _SVGtoPDF = null;
function carregarPdfDeps() {
  if (!_PDFDocument) _PDFDocument = require('pdfkit');
  if (!_SVGtoPDF) _SVGtoPDF = require('svg-to-pdfkit');
  return { PDFDocument: _PDFDocument, SVGtoPDF: _SVGtoPDF };
}

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

function limparTexto(valor) {
  return String(valor == null ? '' : valor)
    .replace(/\r?\n/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/[^\u0020-\u00FF\u2013\u2014]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatarDataBR(valor) {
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

function formatarMoedaBR(valor) {
  if (valor === null || valor === undefined || valor === '') return 'A definir';
  const num = Number(valor);
  if (Number.isNaN(num)) return 'A definir';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num);
}

function extrairProporcaoSvg(svgTexto) {
  const vb = svgTexto.match(/viewBox\s*=\s*["']\s*[\d.eE+-]+[\s,]+[\d.eE+-]+[\s,]+([\d.eE+-]+)[\s,]+([\d.eE+-]+)\s*["']/i);
  if (vb) {
    const w = parseFloat(vb[1]);
    const h = parseFloat(vb[2]);
    if (w > 0 && h > 0) return w / h;
  }
  const wm = svgTexto.match(/\bwidth\s*=\s*["']([\d.]+)/i);
  const hm = svgTexto.match(/\bheight\s*=\s*["']([\d.]+)/i);
  if (wm && hm) {
    const w = parseFloat(wm[1]);
    const h = parseFloat(hm[1]);
    if (w > 0 && h > 0) return w / h;
  }
  return 2;
}

function resolverLogo(logoUrl) {
  if (!logoUrl || typeof logoUrl !== 'string') return null;
  const trimmed = logoUrl.trim();

  // Data URI SVG (base64)
  const svgB64 = trimmed.match(/^data:image\/svg\+xml;base64,(.+)$/i);
  if (svgB64) {
    try {
      const svg = Buffer.from(svgB64[1], 'base64').toString('utf8');
      return { tipo: 'svg', dados: svg, ratio: extrairProporcaoSvg(svg) };
    } catch {
      return null;
    }
  }

  // Data URI SVG (URL-encoded / utf8)
  const svgRaw = trimmed.match(/^data:image\/svg\+xml(?:;charset=[^;,]+)?(?:;utf8)?,(.+)$/i);
  if (svgRaw) {
    try {
      const svg = decodeURIComponent(svgRaw[1]);
      return { tipo: 'svg', dados: svg, ratio: extrairProporcaoSvg(svg) };
    } catch {
      return null;
    }
  }

  // Data URI PNG / JPEG
  const imgB64 = trimmed.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
  if (imgB64) {
    try {
      return { tipo: 'raster', dados: Buffer.from(imgB64[2], 'base64') };
    } catch {
      return null;
    }
  }

  // Arquivo local dentro de /public
  if (trimmed.startsWith('/')) {
    try {
      const relativo = decodeURIComponent(trimmed.split('?')[0]).replace(/^\/+/, '');
      const absoluto = path.resolve(PUBLIC_DIR, relativo);
      if (!absoluto.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(absoluto)) return null;
      const ext = path.extname(absoluto).toLowerCase();
      if (ext === '.svg') {
        const svg = fs.readFileSync(absoluto, 'utf8');
        return { tipo: 'svg', dados: svg, ratio: extrairProporcaoSvg(svg) };
      }
      if (['.png', '.jpg', '.jpeg'].includes(ext)) {
        return { tipo: 'raster', dados: fs.readFileSync(absoluto) };
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Gera o buffer PDF oficial do Comprovante de Matrícula (A4 retrato),
 * reproduzindo o layout institucional de views/relatorios/comprovante.ejs.
 * @param {object} matricula Registro retornado pelo relatorioController
 * @param {object} site Configurações institucionais (res.locals.site)
 * @returns {Promise<Buffer>}
 */
function gerarComprovanteMatriculaPDF(matricula, site = {}) {
  return new Promise((resolve, reject) => {
    const { PDFDocument, SVGtoPDF } = carregarPdfDeps();
    // Margens equivalentes a @page { size: A4 portrait; margin: 10mm 12mm; }
    const M = 34;
    const TOP = 30;
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: TOP, bottom: 20, left: M, right: M },
      info: {
        Title: limparTexto(`Comprovante de Matrícula — ${matricula.numero || matricula.id}`),
        Author: limparTexto(site.nome_escola || 'Ateliê Musical SNS'),
        Subject: 'Declaração Oficial de Vínculo Acadêmico'
      }
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const contentW = doc.page.width - M * 2;

    const nomeEscola = limparTexto(site.nome_escola || 'Ateliê Musical SNS');
    const logoUrl = site.logo_url || '/assets/img/Escola%20Musical.png';
    const enderecoEscola = limparTexto(
      site.endereco
        ? [site.endereco, site.cidade].filter(Boolean).join(' — ')
        : 'Avenida da Saudade, 572 — Presidente Prudente, SP'
    );
    const telefoneEscola = limparTexto(site.telefone || '(18) 3272-2754');
    const emailEscola = limparTexto(site.email || '');

    const agora = new Date();
    const dataEmissao = agora.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const horaEmissao = agora.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo'
    });
    const numeroMatricula = limparTexto(matricula.numero || String(matricula.id || ''));

    // ─── Cabeçalho Institucional (.doc-header) ────────────────────────────────
    let y = TOP;
    const protoW = 140;
    const protoH = 46;
    const protoX = M + contentW - protoW;

    // Mede logo (max-height: 60px ≈ 45pt, max-width: 170px ≈ 118pt)
    const logo = resolverLogo(logoUrl);
    let logoW = 0;
    let logoH = 0;
    if (logo && logo.tipo === 'svg') {
      const maxW = 116;
      const maxH = 45;
      logoW = maxH * logo.ratio;
      logoH = maxH;
      if (logoW > maxW) {
        logoW = maxW;
        logoH = maxW / logo.ratio;
      }
    } else if (logo && logo.tipo === 'raster') {
      logoW = 66;
      logoH = 45;
    }

    const brandGap = logo ? 12 : 0;
    const brandTextX = M + logoW + brandGap;
    const brandTextW = protoX - brandTextX - 12;
    const contatoLinha = `Tel.: ${telefoneEscola}${emailEscola ? ' · ' + emailEscola : ''}`;

    // Calcula altura do bloco de texto da escola para centralizar verticalmente
    doc.font('Helvetica-Bold').fontSize(12);
    const hNome = doc.heightOfString(nomeEscola.toUpperCase(), { width: brandTextW, characterSpacing: 0.3 });
    doc.font('Helvetica').fontSize(8.4);
    const hEnd = doc.heightOfString(enderecoEscola, { width: brandTextW });
    const hTel = doc.heightOfString(contatoLinha, { width: brandTextW });
    const textBlockH = hNome + 2.5 + hEnd + 1.5 + hTel;

    const headerRowH = Math.max(protoH, logoH, textBlockH);

    // Logo (alinhada verticalmente ao centro)
    if (logo) {
      const ly = y + (headerRowH - logoH) / 2;
      try {
        if (logo.tipo === 'svg') {
          doc.save();
          SVGtoPDF(doc, logo.dados, M, ly, {
            width: logoW,
            height: logoH,
            preserveAspectRatio: 'xMinYMid meet',
            assumePt: true
          });
          doc.restore();
        } else {
          doc.image(logo.dados, M, ly, { fit: [logoW, logoH], align: 'left', valign: 'center' });
        }
      } catch {
        // Ignora falha inesperada de imagem para não bloquear o comprovante
      }
    }

    // Informações da escola (alinhadas verticalmente ao centro)
    let ty = y + (headerRowH - textBlockH) / 2;
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f172a')
      .text(nomeEscola.toUpperCase(), brandTextX, ty, { width: brandTextW, characterSpacing: 0.3 });
    ty += hNome + 2.5;
    doc.font('Helvetica').fontSize(8.4).fillColor('#475569')
      .text(enderecoEscola, brandTextX, ty, { width: brandTextW });
    ty += hEnd + 1.5;
    doc.font('Helvetica').fontSize(8.4).fillColor('#475569')
      .text(contatoLinha, brandTextX, ty, { width: brandTextW });

    // Caixa de protocolo (direita, alinhada verticalmente ao centro)
    const py = y + (headerRowH - protoH) / 2;
    doc.save();
    doc.rect(protoX, py, protoW, protoH).lineWidth(0.75).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.font('Helvetica-Bold').fontSize(7.2).fillColor('#64748b')
      .text('MATRÍCULA Nº', protoX + 10, py + 7, { width: protoW - 20, align: 'right', characterSpacing: 0.5 });
    doc.font('Helvetica-Bold').fontSize(11.2).fillColor('#0f172a')
      .text(numeroMatricula, protoX + 10, py + 17, { width: protoW - 20, align: 'right', characterSpacing: 0.5 });
    doc.font('Helvetica').fontSize(8).fillColor('#475569')
      .text(`Emitido em ${dataEmissao}`, protoX + 10, py + 32, { width: protoW - 20, align: 'right' });
    doc.restore();

    y += headerRowH + 14;
    doc.moveTo(M, y).lineTo(M + contentW, y).lineWidth(1.6).strokeColor('#0f172a').stroke();
    y += 17;

    // ─── Título e Subtítulo (.doc-title-box) ──────────────────────────────────
    doc.font('Helvetica-Bold').fontSize(13.8).fillColor('#0f172a')
      .text('COMPROVANTE DE MATRÍCULA', M, y, {
        width: contentW,
        align: 'center',
        characterSpacing: 1
      });
    y = doc.y + 2;
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
      .text('DECLARAÇÃO OFICIAL DE VÍNCULO ACADÊMICO', M, y, {
        width: contentW,
        align: 'center',
        characterSpacing: 0.6
      });
    y = doc.y + 12;

    // ─── Texto Declaratório (.doc-declaration) ────────────────────────────────
    doc.font('Helvetica').fontSize(9.4).fillColor('#1e293b')
      .text('A Secretaria Acadêmica de ', M, y, {
        width: contentW,
        align: 'justify',
        lineGap: 3.2,
        continued: true
      })
      .font('Helvetica-Bold').text(`${nomeEscola} `, { continued: true })
      .font('Helvetica').text(
        'declara, para os devidos fins de comprovação escolar e administrativa, que o(a) estudante abaixo identificado(a) encontra-se regularmente matriculado(a) nesta instituição, conforme os registros acadêmicos vigentes na presente data:'
      );
    y = doc.y + 15;

    // ─── Helper de Seção em Grade (.doc-section / .doc-grid) ──────────────────
    function desenharSecao(tituloSecao, totalCols, linhas) {
      const headerH = 20;
      const cellPadX = 9;
      const cellPadTop = 6;
      const cellPadBottom = 6;
      const labelGap = 2.5;
      const colW = contentW / totalCols;

      const alturasLinhas = linhas.map((cells) => {
        let maxH = 33;
        cells.forEach((cell) => {
          const span = cell.span || 1;
          const w = colW * span - cellPadX * 2;
          doc.font('Helvetica-Bold').fontSize(7.1);
          const lh = doc.heightOfString(limparTexto(cell.label).toUpperCase(), { width: w, characterSpacing: 0.3 });
          let vh;
          if (cell.badge) {
            vh = 15;
          } else {
            doc.font('Helvetica-Bold').fontSize(9.4);
            vh = doc.heightOfString(limparTexto(cell.value || '—'), { width: w });
          }
          const h = cellPadTop + lh + labelGap + vh + cellPadBottom;
          if (h > maxH) maxH = h;
        });
        return maxH;
      });

      const secaoH = headerH + alturasLinhas.reduce((a, b) => a + b, 0);
      if (y + secaoH > doc.page.height - 40) {
        doc.addPage();
        y = TOP;
      }

      const startY = y;

      // Cabeçalho da seção
      doc.rect(M, y, contentW, headerH).fill('#f1f5f9');
      doc.moveTo(M, y + headerH).lineTo(M + contentW, y + headerH)
        .lineWidth(0.75).strokeColor('#cbd5e1').stroke();
      doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#0f172a')
        .text(limparTexto(tituloSecao).toUpperCase(), M + cellPadX, y + 6, {
          width: contentW - cellPadX * 2,
          characterSpacing: 0.5
        });
      y += headerH;

      // Células
      linhas.forEach((cells, rIdx) => {
        const rowH = alturasLinhas[rIdx];
        let cx = M;
        cells.forEach((cell, cIdx) => {
          const span = cell.span || 1;
          const cw = colW * span;

          if (cIdx < cells.length - 1) {
            doc.moveTo(cx + cw, y).lineTo(cx + cw, y + rowH)
              .lineWidth(0.6).strokeColor('#e2e8f0').stroke();
          }

          const innerW = cw - cellPadX * 2;
          doc.font('Helvetica-Bold').fontSize(7.1).fillColor('#64748b')
            .text(limparTexto(cell.label).toUpperCase(), cx + cellPadX, y + cellPadTop, {
              width: innerW,
              characterSpacing: 0.3
            });

          const valY = doc.y + labelGap - 1;
          if (cell.badge) {
            const textoBadge = limparTexto(cell.value || '').toUpperCase();
            const ativa = cell.badge === 'ativa';
            doc.font('Helvetica-Bold').fontSize(8);
            const tw = doc.widthOfString(textoBadge, { characterSpacing: 0.35 });
            const bw = tw + 13;
            const bh = 14.5;
            doc.rect(cx + cellPadX, valY, bw, bh).lineWidth(0.75)
              .fillAndStroke(ativa ? '#ecfdf5' : '#fef2f2', ativa ? '#059669' : '#dc2626');
            doc.fillColor(ativa ? '#065f46' : '#991b1b')
              .text(textoBadge, cx + cellPadX, valY + 3.4, {
                width: bw,
                align: 'center',
                characterSpacing: 0.35
              });
          } else {
            doc.font('Helvetica-Bold').fontSize(9.4).fillColor('#0f172a')
              .text(limparTexto(cell.value || '—'), cx + cellPadX, valY, { width: innerW });
          }

          cx += cw;
        });

        if (rIdx < linhas.length - 1) {
          doc.moveTo(M, y + rowH).lineTo(M + contentW, y + rowH)
            .lineWidth(0.6).strokeColor('#e2e8f0').stroke();
        }
        y += rowH;
      });

      doc.rect(M, startY, contentW, secaoH).lineWidth(0.75).strokeColor('#cbd5e1').stroke();
      y += 12;
    }

    // ─── 1. Dados do Aluno ────────────────────────────────────────────────────
    const cidadeUf = [matricula.aluno_cidade, matricula.aluno_estado].filter(Boolean).join(' / ') || 'Não informado';
    desenharSecao('1. Identificação do(a) Aluno(a)', 3, [
      [
        { label: 'Nome Completo', value: matricula.aluno_nome, span: 2 },
        { label: 'Registro Acadêmico (RA)', value: matricula.aluno_ra, span: 1 }
      ],
      [
        { label: 'CPF', value: matricula.aluno_cpf || 'Não informado' },
        { label: 'Telefone', value: matricula.aluno_telefone || 'Não informado' },
        { label: 'Cidade / UF', value: cidadeUf }
      ],
      [
        { label: 'E-mail Cadastrado', value: matricula.aluno_email || 'Não informado', span: 3 }
      ]
    ]);

    // ─── 2. Dados Acadêmicos ──────────────────────────────────────────────────
    const mapaPeriodo = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };
    const diaHorario = `${matricula.dia_semana || '—'}${matricula.horario_inicio ? ' · ' + String(matricula.horario_inicio).slice(0, 5) : ''}${matricula.horario_fim ? ' às ' + String(matricula.horario_fim).slice(0, 5) : ''}`;
    desenharSecao('2. Dados Acadêmicos — Curso e Turma', 3, [
      [
        { label: 'Curso / Modalidade', value: matricula.curso_nome },
        { label: 'Nível', value: matricula.curso_nivel || 'Único' },
        { label: 'Turma', value: matricula.turma_nome }
      ],
      [
        { label: 'Professor(a) Responsável', value: matricula.professor_nome },
        { label: 'Período', value: mapaPeriodo[matricula.periodo] || '—' },
        { label: 'Dia e Horário', value: diaHorario }
      ]
    ]);

    // ─── 3. Situação da Matrícula e Plano Financeiro ──────────────────────────
    const statusRaw = String(matricula.status || '').toLowerCase();
    const diaVenc = matricula.dia_vencimento
      ? `Todo dia ${matricula.dia_vencimento} de cada mês`
      : 'Não informado';
    desenharSecao('3. Situação da Matrícula e Plano Financeiro', 2, [
      [
        { label: 'Data da Matrícula', value: formatarDataBR(matricula.data_matricula) },
        {
          label: 'Situação Cadastral',
          value: statusRaw || 'INATIVA',
          badge: statusRaw === 'ativa' ? 'ativa' : 'inativa'
        }
      ],
      [
        { label: 'Valor da Mensalidade', value: formatarMoedaBR(matricula.valor_mensalidade) },
        { label: 'Dia de Vencimento', value: diaVenc }
      ]
    ]);

    // ─── 4. Responsável Legal (opcional) ──────────────────────────────────────
    if (matricula.responsavel) {
      desenharSecao('4. Responsável Legal', 2, [
        [
          { label: 'Nome do Responsável', value: matricula.responsavel },
          { label: 'Telefone de Contato', value: matricula.telefone_responsavel || 'Não informado' }
        ]
      ]);
    }

    // ─── Assinaturas (.doc-signatures — logo abaixo das seções, como no EJS) ──
    if (y + 92 > doc.page.height - 28) {
      doc.addPage();
      y = TOP + 20;
    }
    const sigY = y + 34;
    const sigGap = 36;
    const sigW = (contentW - sigGap) / 2;

    const assinantes = [
      {
        nome: limparTexto(matricula.responsavel || matricula.aluno_nome),
        cargo: 'Assinatura do(a) Aluno(a) ou Responsável Legal'
      },
      {
        nome: 'Secretaria Acadêmica',
        cargo: nomeEscola
      }
    ];

    let maxSigBottom = sigY;
    assinantes.forEach((a, idx) => {
      const sx = M + idx * (sigW + sigGap);
      doc.moveTo(sx, sigY).lineTo(sx + sigW, sigY).lineWidth(0.75).strokeColor('#0f172a').stroke();
      doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#1e293b')
        .text(a.nome, sx, sigY + 5, { width: sigW, align: 'center' });
      doc.font('Helvetica').fontSize(7.9).fillColor('#64748b')
        .text(a.cargo, sx, doc.y + 1.5, { width: sigW, align: 'center' });
      if (doc.y > maxSigBottom) maxSigBottom = doc.y;
    });

    // ─── Rodapé de Autenticidade (.doc-footer — logo abaixo das assinaturas) ──
    const footerY = maxSigBottom + 20;
    doc.moveTo(M, footerY).lineTo(M + contentW, footerY).lineWidth(0.75).strokeColor('#cbd5e1').stroke();
    doc.font('Helvetica').fontSize(7.9).fillColor('#64748b')
      .text(`Documento gerado eletronicamente em ${dataEmissao} às ${horaEmissao}.`, M, footerY + 8, {
        lineBreak: false
      });

    doc.font('Helvetica-Bold').fontSize(7.9);
    const numW = doc.widthOfString(numeroMatricula);
    doc.font('Helvetica').fontSize(7.9);
    const lblText = 'Protocolo: ';
    const lblW = doc.widthOfString(lblText);
    const rightEdge = M + contentW;
    doc.fillColor('#64748b')
      .text(lblText, rightEdge - numW - lblW, footerY + 8, { lineBreak: false });
    doc.font('Helvetica-Bold').fillColor('#475569')
      .text(numeroMatricula, rightEdge - numW, footerY + 8, { lineBreak: false });

    doc.end();
  });
}

module.exports = { gerarComprovanteMatriculaPDF, resolverLogo, limparTexto, formatarDataBR, formatarMoedaBR };
