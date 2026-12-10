/**
 * Geração de PDF a partir dos DADOS exibidos na tela (não é captura de tela).
 * Usa jsPDF + jsPDF-AutoTable (bibliotecas existentes, carregadas pela CDN).
 *
 * Uso:
 *   baixarPDF(this, '#main-content', 'arquivo.pdf')                         -> baixa PDF de relatórios com tabelas
 *   imprimirPDF(this, '#main-content')                                      -> imprime PDF de relatórios com tabelas
 *   baixarPDF(this, '.doc-sheet', 'arquivo.pdf', { modo: 'comprovante' })   -> comprovante de matrícula
 *   imprimirPDF(this, '.doc-sheet', { modo: 'comprovante' })                -> imprime comprovante via PDF
 *   baixarPDF(this, '#boleto-pdf', 'arquivo.pdf', { modo: 'boleto' })       -> boleto
 *   imprimirPDF(this, '#boleto-pdf', { modo: 'boleto' })                    -> imprime boleto via PDF
 *
 * O PDF é montado como texto/tabelas, por isso independe do visual da tela
 * (alto contraste, zoom, escala de cinza etc.).
 */
(function () {
  const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  const AUTOTABLE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js';

  const COR_PRIMARIA = [23, 77, 72];
  const COR_CABECALHO_TABELA = [230, 244, 234];
  const MARGEM = 14;

  function carregarScript(url) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Falha ao carregar ' + url));
      document.head.appendChild(s);
    });
  }

  async function carregarBibliotecas() {
    if (!(window.jspdf && window.jspdf.jsPDF)) await carregarScript(JSPDF_URL);
    const doc = new window.jspdf.jsPDF();
    if (typeof doc.autoTable !== 'function') await carregarScript(AUTOTABLE_URL);
  }

  // Texto limpo, compatível com as fontes padrão do PDF
  function limpar(texto) {
    return String(texto == null ? '' : texto)
      .replace(/[\u2014\u2013]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/[^\u0000-\u00FF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function txt(el) {
    return el ? limpar(el.textContent) : '';
  }

  function agora() {
    const d = new Date();
    return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function novoDocumento() {
    const { jsPDF } = window.jspdf;
    return new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  }

  function garantirEspaco(doc, y, altura) {
    const limite = doc.internal.pageSize.getHeight() - 18;
    if (y + altura > limite) {
      doc.addPage();
      return MARGEM + 4;
    }
    return y;
  }

  function cabecalho(doc, titulo, subtitulo) {
    const largura = doc.internal.pageSize.getWidth();
    doc.setFillColor(COR_PRIMARIA[0], COR_PRIMARIA[1], COR_PRIMARIA[2]);
    doc.rect(0, 0, largura, 22, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(limpar(titulo), MARGEM, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Emitido em ' + agora(), largura - MARGEM, 13, { align: 'right' });
    doc.setTextColor(30, 41, 59);
    let y = 30;
    if (subtitulo) {
      doc.setFontSize(10);
      doc.setTextColor(71, 85, 105);
      const linhas = doc.splitTextToSize(limpar(subtitulo), largura - MARGEM * 2);
      doc.text(linhas, MARGEM, y);
      y += linhas.length * 5 + 2;
      doc.setTextColor(30, 41, 59);
    }
    return y;
  }

  function rodape(doc, nomeSistema) {
    const total = doc.internal.getNumberOfPages();
    const largura = doc.internal.pageSize.getWidth();
    const altura = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.setDrawColor(203, 213, 225);
      doc.line(MARGEM, altura - 12, largura - MARGEM, altura - 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(limpar(nomeSistema), MARGEM, altura - 7);
      doc.text('Página ' + i + ' de ' + total, largura - MARGEM, altura - 7, { align: 'right' });
    }
  }

  function tituloSecao(doc, y, texto) {
    y = garantirEspaco(doc, y, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(COR_PRIMARIA[0], COR_PRIMARIA[1], COR_PRIMARIA[2]);
    doc.text(limpar(texto), MARGEM, y);
    doc.setTextColor(30, 41, 59);
    return y + 3;
  }

  // ---------- Modo: relatórios com tabelas ----------
  function filtrosAplicados(raiz) {
    const partes = [];
    raiz.querySelectorAll('form.filter-bar select, form.filter-bar input').forEach((campo) => {
      if (campo.type === 'hidden' || campo.type === 'submit') return;
      let valor = '';
      if (campo.tagName === 'SELECT') {
        if (!campo.value) return;
        valor = limpar(campo.options[campo.selectedIndex].text);
      } else {
        if (!campo.value) return;
        valor = limpar(campo.value);
        if (campo.type === 'date') {
          const p = campo.value.split('-');
          if (p.length === 3) valor = p[2] + '/' + p[1] + '/' + p[0];
        }
      }
      const rotuloBruto = limpar(campo.getAttribute('aria-label') || campo.getAttribute('title') || campo.name);
      const rotulo = rotuloBruto
        .replace(/^(Selecionar|Filtrar por)\s+/i, '')
        .replace(/^./, (c) => c.toUpperCase());
      partes.push(rotulo + ': ' + valor);
    });
    return partes.length ? 'Filtros - ' + partes.join(' | ') : '';
  }

  function gerarRelatorioTabelas(doc, raiz) {
    const titulo = txt(document.querySelector('h1')) || 'Relatório';
    let y = cabecalho(doc, titulo, filtrosAplicados(document));

    // Resumos (ex.: totais financeiros)
    const resumo = raiz.querySelectorAll('[data-pdf-resumo] > div');
    if (resumo.length) {
      const linhas = Array.from(resumo).map((d) => {
        const partes = txt(d).split(':');
        const rotulo = (partes.shift() || '').trim();
        return [rotulo, partes.join(':').trim()];
      });
      doc.autoTable({
        startY: y,
        body: linhas,
        theme: 'grid',
        styles: { fontSize: 10, cellPadding: 2.5 },
        columnStyles: { 0: { fontStyle: 'bold', fillColor: [247, 250, 252], cellWidth: 60 } },
        margin: { left: MARGEM, right: MARGEM }
      });
      y = doc.lastAutoTable.finalY + 8;
    }

    const tabelas = Array.from(raiz.querySelectorAll('table')).filter((t) => !t.closest('.no-print'));
    if (!tabelas.length) return false;

    tabelas.forEach((tabela) => {
      const card = tabela.closest('.card');
      let nomeSecao = '';
      if (card) {
        const h5 = card.querySelector('.card-header h5');
        const badge = card.querySelector('.card-header .badge');
        nomeSecao = txt(h5) + (badge ? ' (' + txt(badge) + ')' : '');
      }
      const cabecalhos = Array.from(tabela.querySelectorAll('thead th')).map(txt);
      const linhas = Array.from(tabela.querySelectorAll('tbody tr')).map((tr) =>
        Array.from(tr.children).map(txt)
      );
      if (nomeSecao) y = tituloSecao(doc, y, nomeSecao);
      doc.autoTable({
        startY: y,
        head: [cabecalhos],
        body: linhas,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2.2, halign: 'center', valign: 'middle', lineColor: [203, 213, 225] },
        headStyles: { fillColor: COR_CABECALHO_TABELA, textColor: [0, 0, 0], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [250, 252, 251] },
        margin: { left: MARGEM, right: MARGEM }
      });
      y = doc.lastAutoTable.finalY + 8;
    });
    return true;
  }

  // ---------- Modo: comprovante de matrícula ----------
  function gerarComprovante(doc, raiz) {
    const escola = txt(raiz.querySelector('.doc-brand-info h1')) || 'Escola de Música';
    const infoEscola = Array.from(raiz.querySelectorAll('.doc-brand-info p')).map(txt).filter(Boolean).join(' | ');
    const protocolo = txt(raiz.querySelector('.proto-label')) + ' ' + txt(raiz.querySelector('.proto-num'));
    const titulo = txt(raiz.querySelector('.doc-title-box h2')) || 'Comprovante de Matrícula';
    const subtitulo = txt(raiz.querySelector('.doc-title-box span'));

    let y = cabecalho(doc, escola, infoEscola);
    const largura = doc.internal.pageSize.getWidth();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(protocolo, largura - MARGEM, y, { align: 'right' });
    y += 8;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(titulo.toUpperCase(), largura / 2, y, { align: 'center' });
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(subtitulo.toUpperCase(), largura / 2, y, { align: 'center' });
    doc.setTextColor(30, 41, 59);
    y += 8;

    const declaracao = txt(raiz.querySelector('.doc-declaration'));
    if (declaracao) {
      doc.setFontSize(10);
      const linhas = doc.splitTextToSize(declaracao, largura - MARGEM * 2);
      doc.text(linhas, MARGEM, y, { align: 'left' });
      y += linhas.length * 5 + 6;
    }

    raiz.querySelectorAll('.doc-section').forEach((secao) => {
      const nome = txt(secao.querySelector('.doc-section-title'));
      const linhas = Array.from(secao.querySelectorAll('.doc-cell')).map((c) => [
        txt(c.querySelector('label')),
        txt(c.querySelector('span'))
      ]);
      y = garantirEspaco(doc, y, 20);
      doc.autoTable({
        startY: y,
        head: [[{ content: nome, colSpan: 2, styles: { halign: 'left' } }]],
        body: linhas,
        theme: 'grid',
        styles: { fontSize: 10, cellPadding: 2.5, lineColor: [203, 213, 225] },
        headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 60, fillColor: [247, 250, 252] } },
        margin: { left: MARGEM, right: MARGEM }
      });
      y = doc.lastAutoTable.finalY + 7;
    });

    // Assinaturas
    y = garantirEspaco(doc, y, 40);
    y += 22;
    const assinaturas = Array.from(raiz.querySelectorAll('.doc-signatures > div'));
    const meio = largura / 2;
    assinaturas.forEach((bloco, i) => {
      const x1 = i === 0 ? MARGEM : meio + 6;
      const x2 = i === 0 ? meio - 6 : largura - MARGEM;
      doc.setDrawColor(100, 116, 139);
      doc.line(x1, y, x2, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(txt(bloco.querySelector('.doc-sig-line')), (x1 + x2) / 2, y + 5, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(txt(bloco.querySelector('.doc-sig-sub')), (x1 + x2) / 2, y + 10, { align: 'center' });
      doc.setTextColor(30, 41, 59);
    });
    y += 20;

    const rodapeDoc = Array.from(raiz.querySelectorAll('.doc-footer span')).map(txt).join('  ');
    if (rodapeDoc) {
      y = garantirEspaco(doc, y, 8);
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(rodapeDoc, largura / 2, y, { align: 'center' });
    }
    return true;
  }

  // ---------- Modo: boleto ----------
  function gerarBoleto(doc, raiz) {
    const titulo = txt(raiz.querySelector('h2')) || 'Boleto';
    const escola = txt(raiz.querySelector('h2 + p')) || 'Sistema Escola Musical';
    let y = cabecalho(doc, 'Boleto - ' + escola);

    const status = txt(raiz.querySelector('[data-pdf-status], div[style*="border-radius:50px"]'));
    if (status) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('Situação: ' + status, MARGEM, y);
      y += 6;
    }

    const linhas = Array.from(raiz.querySelectorAll('[data-pdf-dados] > div, div[style*="grid-template-columns"] > div')).map((d) => [
      txt(d.querySelector('span')),
      txt(d.querySelector('strong'))
    ]);
    doc.autoTable({
      startY: y,
      head: [[{ content: titulo, colSpan: 2, styles: { halign: 'left' } }]],
      body: linhas,
      theme: 'grid',
      styles: { fontSize: 11, cellPadding: 3, lineColor: [203, 213, 225] },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 55, fillColor: [247, 250, 252] } },
      margin: { left: MARGEM, right: MARGEM }
    });
    return linhas.length > 0;
  }

  let iframeImpressaoAtual = null;
  let blobUrlImpressaoAtual = null;

  function limparImpressaoAnterior() {
    if (iframeImpressaoAtual && iframeImpressaoAtual.parentNode) {
      iframeImpressaoAtual.parentNode.removeChild(iframeImpressaoAtual);
    }
    iframeImpressaoAtual = null;
    if (blobUrlImpressaoAtual) {
      URL.revokeObjectURL(blobUrlImpressaoAtual);
      blobUrlImpressaoAtual = null;
    }
  }

  async function executarComPDF(btn, textoCarregando, seletor, opcoes, aoPronto) {
    const raiz = document.querySelector(seletor);
    if (!raiz) return;
    const modo = (opcoes && opcoes.modo) || 'tabelas';

    const textoOriginal = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="bi bi-hourglass-split" aria-hidden="true"></i> ' + textoCarregando;
    }

    try {
      await carregarBibliotecas();
      const doc = novoDocumento();
      let ok = false;
      if (modo === 'comprovante') ok = gerarComprovante(doc, raiz);
      else if (modo === 'boleto') ok = gerarBoleto(doc, raiz);
      else ok = gerarRelatorioTabelas(doc, raiz);

      if (!ok) {
        alert('Não há dados na tela para gerar o PDF.');
        return;
      }
      rodape(doc, 'SEM - Sistema Escola Musical');
      aoPronto(doc);
    } catch (erro) {
      console.error(erro);
      alert('Não foi possível gerar o PDF. Verifique sua conexão com a internet e tente novamente.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = textoOriginal;
      }
    }
  }

  window.baixarPDF = function (btn, seletor, nomeArquivo, opcoes) {
    return executarComPDF(btn, 'Gerando PDF...', seletor, opcoes, (doc) => {
      doc.save(nomeArquivo || 'documento.pdf');
    });
  };

  window.imprimirPDF = function (btn, seletor, opcoes) {
    return executarComPDF(btn, 'Preparando impressão...', seletor, opcoes, (doc) => {
      limparImpressaoAnterior();
      const blob = doc.output('blob');
      const url = URL.createObjectURL(blob);
      blobUrlImpressaoAtual = url;

      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.title = 'Impressão de PDF';
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;';
      iframe.onload = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
          } catch (e) {
            doc.autoPrint();
            const fallbackUrl = URL.createObjectURL(doc.output('blob'));
            const aba = window.open(fallbackUrl, '_blank');
            if (!aba) {
              alert('Permita pop-ups no navegador ou use o botão Baixar PDF para imprimir.');
              URL.revokeObjectURL(fallbackUrl);
            } else {
              setTimeout(() => URL.revokeObjectURL(fallbackUrl), 300000);
            }
          }
        }, 150);
      };
      iframe.src = url;
      iframeImpressaoAtual = iframe;
      document.body.appendChild(iframe);
    });
  };

  window.addEventListener('beforeunload', limparImpressaoAnterior);
})();
