(function () {
  if (document.getElementById('a11y-widget-root')) return;

  const STORAGE_KEY = 'sem_a11y_prefs_v1';
  const DEFAULT_PREFS = {
    fontScale: 100,
    highContrast: false,
    grayscale: false,
    highlightLinks: false
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {}
  }

  const prefs = loadPrefs();

  const style = document.createElement('style');
  style.id = 'a11y-widget-styles';
  style.textContent = `
    #a11y-widget-root {
      position: fixed;
      left: 18px;
      bottom: 18px;
      z-index: 99990;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    #a11y-toggle-btn {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      background: #174d48;
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
      transition: transform 0.15s ease, background-color 0.15s ease;
    }
    #a11y-toggle-btn:hover {
      background: #ef7434;
      transform: scale(1.06);
    }
    #a11y-toggle-btn:focus-visible {
      outline: 3px solid #ef7434;
      outline-offset: 3px;
    }
    #a11y-panel {
      display: none;
      position: fixed;
      left: 18px;
      bottom: 76px;
      width: 290px;
      max-width: calc(100vw - 36px);
      background: #ffffff;
      color: #1e293b;
      border: 1px solid #cbd5e1;
      border-radius: 14px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.22);
      overflow: hidden;
      z-index: 99991;
    }
    #a11y-panel.a11y-panel-topbar {
      position: absolute;
      left: auto;
      bottom: auto;
      top: calc(100% + 8px);
      right: 0;
      width: 245px;
      border-radius: 16px;
      box-shadow: 0 8px 32px rgba(23, 77, 72, 0.15);
      border: 1px solid #e8f4f2;
      animation: a11yDropdownIn 0.18s ease;
    }
    #a11y-panel.a11y-panel-topbar .a11y-panel-header {
      display: none;
    }
    #a11y-panel.a11y-panel-topbar .a11y-panel-body {
      padding: 6px 0;
      gap: 0;
    }
    #a11y-panel.a11y-panel-topbar .a11y-font-row {
      padding: 10px 16px;
      border-bottom: 1px solid #f0f7f5;
    }
    #a11y-panel.a11y-panel-topbar .a11y-font-label {
      font-size: 13px;
      font-weight: 600;
      color: #174d48;
    }
    #a11y-panel.a11y-panel-topbar .a11y-small-btn {
      border: 1px solid #d5ebe7;
      background: #f7fcfb;
      color: #174d48;
      border-radius: 7px;
      padding: 3px 8px;
    }
    #a11y-panel.a11y-panel-topbar .a11y-small-btn:hover {
      background: #e6f7f4;
      color: #1fa89b;
    }
    #a11y-panel.a11y-panel-topbar .a11y-opt-btn {
      border: none;
      border-radius: 0;
      background: transparent;
      color: #174d48;
      padding: 11px 16px;
      font-size: 13.5px;
      font-weight: 600;
      transition: background 0.15s, color 0.15s;
    }
    #a11y-panel.a11y-panel-topbar .a11y-opt-btn:hover {
      background: #f0fdf9;
      color: #1fa89b;
    }
    #a11y-panel.a11y-panel-topbar .a11y-opt-btn[aria-pressed="true"] {
      background: #e6f7f4;
      color: #137a70;
    }
    #a11y-panel.a11y-panel-topbar .a11y-reset-btn {
      margin-top: 4px;
      border: none;
      border-top: 1px solid #f0f7f5;
      border-radius: 0;
      background: transparent;
      color: #64748b;
      padding: 11px 16px;
      font-size: 13px;
      text-align: left;
    }
    #a11y-panel.a11y-panel-topbar .a11y-reset-btn:hover {
      background: #fff0ec;
      color: #c93b18;
    }
    @keyframes a11yDropdownIn {
      from { opacity: 0; transform: translateY(-6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    #a11y-panel.open {
      display: block;
    }
    .a11y-panel-header {
      background: #174d48;
      color: #ffffff;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-weight: 700;
      font-size: 14px;
    }
    .a11y-close-btn {
      background: none;
      border: none;
      color: #ffffff;
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
      padding: 2px 6px;
      border-radius: 6px;
    }
    .a11y-panel-body {
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .a11y-font-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding-bottom: 8px;
      border-bottom: 1px solid #e2e8f0;
    }
    .a11y-font-label {
      font-size: 13px;
      font-weight: 600;
      color: #1e293b;
    }
    .a11y-font-btns {
      display: flex;
      gap: 4px;
    }
    .a11y-small-btn {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      border-radius: 8px;
      padding: 4px 9px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .a11y-small-btn:hover {
      background: #e2e8f0;
    }
    .a11y-opt-btn {
      width: 100%;
      text-align: left;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .a11y-opt-btn[aria-pressed="true"] {
      background: #174d48;
      color: #ffffff;
      border-color: #174d48;
    }
    .a11y-reset-btn {
      margin-top: 4px;
      width: 100%;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .a11y-reset-btn:hover {
      background: #f1f5f9;
      color: #0f172a;
    }

    /* Modos aplicados ao documento (somente em tela; nunca na impressão) */
    @media screen {
      /* Alto contraste: fundo preto, texto branco, links/botões amarelos */
      html.a11y-high-contrast,
      html.a11y-high-contrast body,
      html.a11y-high-contrast body *:not(img):not(svg):not(path):not(video):not(iframe) {
      background: #000000 !important;
      background-image: none !important;
      color: #ffffff !important;
      border-color: #ffffff !important;
      box-shadow: none !important;
      text-shadow: none !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    html.a11y-high-contrast body *::before,
    html.a11y-high-contrast body *::after {
      box-shadow: none !important;
    }
    html.a11y-high-contrast .welcome-banner::before,
    html.a11y-high-contrast .welcome-banner::after {
      display: none !important;
    }
    html.a11y-high-contrast a,
    html.a11y-high-contrast a *,
    html.a11y-high-contrast button,
    html.a11y-high-contrast button *,
    html.a11y-high-contrast .btn,
    html.a11y-high-contrast .btn * {
      color: #ffff00 !important;
    }
    html.a11y-high-contrast a {
      text-decoration: underline !important;
    }
    html.a11y-high-contrast .btn,
    html.a11y-high-contrast button,
    html.a11y-high-contrast .badge,
    html.a11y-high-contrast .topbar-user,
    html.a11y-high-contrast input,
    html.a11y-high-contrast select,
    html.a11y-high-contrast textarea {
      border: 2px solid #ffff00 !important;
    }
    html.a11y-high-contrast .badge {
      color: #ffffff !important;
      border-color: #ffffff !important;
    }
    html.a11y-high-contrast .card,
    html.a11y-high-contrast .stat-card,
    html.a11y-high-contrast .module-card,
    html.a11y-high-contrast .table th,
    html.a11y-high-contrast .table td {
      border: 1px solid #ffffff !important;
    }
    html.a11y-high-contrast .topbar-avatar,
    html.a11y-high-contrast .topbar-avatar-initials {
      border: 2px solid #ffff00 !important;
    }
    html.a11y-high-contrast .topbar-avatar-initials,
    html.a11y-high-contrast .topbar-avatar-initials * {
      color: #ffff00 !important;
    }
    html.a11y-high-contrast table thead th {
      color: #ffff00 !important;
    }
    html.a11y-high-contrast :focus-visible {
      outline: 3px solid #ffff00 !important;
      outline-offset: 2px !important;
    }
    html.a11y-high-contrast [aria-pressed="true"] {
      outline: 3px solid #ffff00 !important;
      font-weight: 800 !important;
    }
    html.a11y-high-contrast .dropdown-item:hover,
    html.a11y-high-contrast .a11y-opt-btn:hover,
    html.a11y-high-contrast .module-links a:hover,
    html.a11y-high-contrast .btn:hover {
      background: #333333 !important;
    }
    html.a11y-grayscale {
      filter: grayscale(100%);
    }
    html.a11y-highlight-links a {
      text-decoration: underline !important;
      outline: 2px solid #ef7434 !important;
      outline-offset: 2px;
    }
    }
    @media print {
      html { zoom: 1 !important; }
      #a11y-widget-root { display: none !important; }
    }
  `;
  document.head.appendChild(style);

  const topbarBtn = document.getElementById('a11y-topbar-btn');
  const root = document.createElement('div');
  root.id = 'a11y-widget-root';
  const panelMarkup = `
    <div id="a11y-panel" class="${topbarBtn ? 'a11y-panel-topbar' : ''}" role="dialog" aria-label="Menu de acessibilidade" aria-hidden="true">
      <div class="a11y-panel-header">
        <span>Acessibilidade</span>
        <button type="button" class="a11y-close-btn" id="a11y-close-btn" aria-label="Fechar menu de acessibilidade">&times;</button>
      </div>
      <div class="a11y-panel-body">
        <div class="a11y-font-row">
          <span class="a11y-font-label">Tamanho do texto (<span id="a11y-font-val">100</span>%)</span>
          <div class="a11y-font-btns">
            <button type="button" class="a11y-small-btn" id="a11y-font-dec" aria-label="Diminuir texto">A-</button>
            <button type="button" class="a11y-small-btn" id="a11y-font-res" aria-label="Tamanho padrão">A</button>
            <button type="button" class="a11y-small-btn" id="a11y-font-inc" aria-label="Aumentar texto">A+</button>
          </div>
        </div>
        <button type="button" class="a11y-opt-btn" data-a11y-key="highContrast" aria-pressed="false">
          <span>Alto contraste</span><span aria-hidden="true">◐</span>
        </button>
        <button type="button" class="a11y-opt-btn" data-a11y-key="grayscale" aria-pressed="false">
          <span>Escala de cinza</span><span aria-hidden="true">◑</span>
        </button>
        <button type="button" class="a11y-opt-btn" data-a11y-key="highlightLinks" aria-pressed="false">
          <span>Destacar links</span><i class="bi bi-link-45deg" aria-hidden="true"></i>
        </button>
        <button type="button" class="a11y-reset-btn" id="a11y-reset-all">Restaurar padrão</button>
      </div>
    </div>
  `;

  if (topbarBtn && topbarBtn.parentElement) {
    topbarBtn.parentElement.style.position = 'relative';
    topbarBtn.parentElement.insertAdjacentHTML('beforeend', panelMarkup);
  } else {
    root.innerHTML = panelMarkup + `
      <button type="button" id="a11y-toggle-btn" aria-label="Abrir opções de acessibilidade" aria-expanded="false" aria-controls="a11y-panel" title="Acessibilidade">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm9 7h-6v13h-2v-6h-2v6H9V9H3V7h18v2z"/>
        </svg>
      </button>`;
    document.body.appendChild(root);
  }

  const toggleBtn = topbarBtn || document.getElementById('a11y-toggle-btn');
  const panel = document.getElementById('a11y-panel');
  const closeBtn = document.getElementById('a11y-close-btn');
  const fontValEl = document.getElementById('a11y-font-val');

  function applyPrefs() {
    const html = document.documentElement;
    html.style.zoom = prefs.fontScale === 100 ? '' : String(prefs.fontScale / 100);
    if (fontValEl) fontValEl.textContent = String(prefs.fontScale);

    html.classList.toggle('a11y-high-contrast', !!prefs.highContrast);
    html.classList.toggle('a11y-grayscale', !!prefs.grayscale);
    html.classList.toggle('a11y-highlight-links', !!prefs.highlightLinks);

    panel.querySelectorAll('.a11y-opt-btn').forEach((btn) => {
      const key = btn.getAttribute('data-a11y-key');
      btn.setAttribute('aria-pressed', String(!!prefs[key]));
    });
  }

  function setOpen(isOpen, devolverFoco) {
    panel.classList.toggle('open', isOpen);
    panel.setAttribute('aria-hidden', String(!isOpen));
    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      const primeiroFoco = topbarBtn ? document.getElementById('a11y-font-dec') : closeBtn;
      if (primeiroFoco) primeiroFoco.focus();
    } else if (devolverFoco) {
      toggleBtn.focus();
    }
  }

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const userDd = document.getElementById('userDropdown');
    const userBtn = document.getElementById('userMenuBtn');
    if (userDd) userDd.classList.remove('open');
    if (userBtn) userBtn.setAttribute('aria-expanded', 'false');
    setOpen(!panel.classList.contains('open'), false);
  });

  panel.addEventListener('click', (e) => e.stopPropagation());

  closeBtn.addEventListener('click', () => setOpen(false, true));

  document.addEventListener('click', () => {
    if (panel.classList.contains('open')) {
      setOpen(false, false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('open')) {
      e.preventDefault();
      setOpen(false, true);
    }
  });

  document.getElementById('a11y-font-inc').addEventListener('click', () => {
    prefs.fontScale = Math.min(130, prefs.fontScale + 10);
    savePrefs(prefs);
    applyPrefs();
  });

  document.getElementById('a11y-font-dec').addEventListener('click', () => {
    prefs.fontScale = Math.max(85, prefs.fontScale - 10);
    savePrefs(prefs);
    applyPrefs();
  });

  document.getElementById('a11y-font-res').addEventListener('click', () => {
    prefs.fontScale = 100;
    savePrefs(prefs);
    applyPrefs();
  });

  panel.querySelectorAll('.a11y-opt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-a11y-key');
      prefs[key] = !prefs[key];
      savePrefs(prefs);
      applyPrefs();
    });
  });

  document.getElementById('a11y-reset-all').addEventListener('click', () => {
    Object.assign(prefs, DEFAULT_PREFS);
    savePrefs(prefs);
    applyPrefs();
  });

  // Impressão / PDF sempre no visual padrão (sem alto contraste, cinza, zoom ou destaque de links)
  function limparModosParaImpressao() {
    const html = document.documentElement;
    html.classList.remove('a11y-high-contrast', 'a11y-grayscale', 'a11y-highlight-links');
    html.style.zoom = '';
  }
  window.addEventListener('beforeprint', limparModosParaImpressao);
  window.addEventListener('afterprint', applyPrefs);
  if (window.matchMedia) {
    const mqPrint = window.matchMedia('print');
    const onPrintChange = (e) => (e.matches ? limparModosParaImpressao() : applyPrefs());
    if (mqPrint.addEventListener) mqPrint.addEventListener('change', onPrintChange);
    else if (mqPrint.addListener) mqPrint.addListener(onPrintChange);
  }

  applyPrefs();
})();
