/* =========================================================
   PGCC INSTITUTE — PROTECTED WORD LESSON VIEWER
   Draws a .docx lesson inside the page, keeping the original
   fonts, colours, bold/italic, images, tables, headers and
   footers (via the docx-preview library). The student is never
   given the file: it's fetched with their login token from an
   enrolled-only endpoint, there's no download button, and
   printing, copying, saving and right-click are blocked while
   it's open. A faint watermark with the student's name
   discourages screenshots.

   Honest limit: nothing shown on a screen can be made
   impossible to capture (a phone camera always works). This
   stops casual downloading, copying and sharing of the file.

   Needs (loaded before this file): JSZip, docx-preview.
   ========================================================= */
const PGCC_PROTECTED_DOC = (() => {
  // Common Microsoft fonts aren't installed on most phones. These free fonts
  // have identical letter widths, so text lays out exactly the same.
  const FONT_FALLBACKS = {
    'calibri': 'Carlito',
    'calibri light': 'Carlito',
    'cambria': 'Caladea',
    'arial': 'Arimo',
    'helvetica': 'Arimo',
    'times new roman': 'Tinos',
    'times': 'Tinos',
    'courier new': 'Cousine',
    'courier': 'Cousine'
  };
  const FALLBACK_FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Arimo:ital,wght@0,400;0,700;1,400;1,700&family=Caladea:ital,wght@0,400;0,700;1,400;1,700&family=Carlito:ital,wght@0,400;0,700;1,400;1,700&family=Cousine:ital,wght@0,400;0,700;1,400;1,700&family=Tinos:ital,wght@0,400;0,700;1,400;1,700&display=swap';

  let active = null; // { container, cleanup }

  function injectOnce(id, make) {
    if (!document.getElementById(id)) document.head.appendChild(Object.assign(make(), { id }));
  }

  function ensureStyles() {
    injectOnce('pgccDocFonts', () => Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FALLBACK_FONTS_CSS }));
    injectOnce('pgccDocCss', () => {
      const st = document.createElement('style');
      st.textContent = `
        .pgcc-doc-shell { position: relative; overflow: auto; background: #e9ecea; border-radius: var(--r-md, 12px); border: 1px solid var(--line, #dfe5e1);
          -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        .pgcc-doc-shell * { -webkit-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; }
        .pgcc-doc-shell img { pointer-events: none; -webkit-user-drag: none; }
        .pgcc-doc-shell .docx-wrapper { background: transparent !important; padding: 20px 12px !important; }
        .pgcc-doc-shell .docx-wrapper > section.docx { box-shadow: 0 2px 14px rgba(15,46,29,0.14) !important; margin-bottom: 20px !important; }
        .pgcc-doc-watermark { position: absolute; top: 0; left: 0; right: 0; pointer-events: none; z-index: 5; overflow: hidden;
          background-repeat: repeat; opacity: 0.11; }
        .pgcc-doc-status { padding: 60px 20px; text-align: center; color: var(--ink-soft, #5b6b61); }
        @media print {
          body.pgcc-doc-open * { visibility: hidden !important; }
          body.pgcc-doc-open::after { content: "Printing course material is not allowed."; visibility: visible; position: fixed; top: 40%; left: 0; right: 0; text-align: center; font: 700 20px sans-serif; }
        }`;
      return st;
    });
  }

  /* ---------- watermark ---------- */
  function watermarkLayer(text) {
    // An inline SVG with a repeating pattern of the student's name, laid over
    // the pages. Built with DOM calls (not markup) so the name can't inject anything.
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
    const layer = el('svg', { class: 'pgcc-doc-watermark', width: '100%', height: '100%', 'aria-hidden': 'true' });
    const defs = el('defs', {});
    const pattern = el('pattern', { id: 'pgccWm', width: '420', height: '260', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(-24)' });
    const label = el('text', { x: '10', y: '140', 'font-family': 'Arial, sans-serif', 'font-size': '17', 'font-weight': '700', fill: '#0f2e1d' });
    label.textContent = String(text || '');
    pattern.appendChild(label);
    defs.appendChild(pattern);
    layer.appendChild(defs);
    layer.appendChild(el('rect', { width: '100%', height: '100%', fill: 'url(#pgccWm)' }));
    return layer;
  }

  /* ---------- fonts ---------- */
  function withFallback(familyList) {
    const first = familyList.split(',')[0].trim().replace(/^['"]|['"]$/g, '').toLowerCase();
    const fb = FONT_FALLBACKS[first];
    if (!fb || familyList.toLowerCase().includes(fb.toLowerCase())) return familyList;
    return `${familyList}, '${fb}'`;
  }
  function addFontFallbacks(root, styleHost) {
    styleHost.querySelectorAll('style').forEach(st => {
      st.textContent = st.textContent.replace(/font-family:\s*([^;}]+)/g, (m, fam) => `font-family: ${withFallback(fam.trim())}`);
    });
    root.querySelectorAll('[style*="font-family"]').forEach(el => {
      el.style.fontFamily = withFallback(el.style.fontFamily);
    });
  }

  /* ---------- fit pages to screen width ---------- */
  function fitToWidth(shell) {
    const wrapper = shell.querySelector('.docx-wrapper');
    if (!wrapper) return;
    wrapper.style.zoom = '';
    const pageWidth = Math.max(...[...wrapper.querySelectorAll(':scope > section')].map(s => s.offsetWidth), 0) + 24;
    const available = shell.clientWidth;
    if (pageWidth > available && available > 0) wrapper.style.zoom = String(available / pageWidth);
    // The watermark must cover the whole scrollable document, not just the first screen.
    const wm = shell.querySelector('.pgcc-doc-watermark');
    if (wm) { wm.style.height = '0px'; wm.style.height = shell.scrollHeight + 'px'; }
  }

  /* ---------- blocking save / print / copy ---------- */
  function protect(shell) {
    const stop = e => { e.preventDefault(); e.stopPropagation(); return false; };
    const onKey = e => {
      const k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c', 'x', 'a', 'u'].includes(k)) {
        stop(e);
        if (window.PGCC_UI?.toast) PGCC_UI.toast(k === 'p' ? 'Printing course material is not allowed' : 'Course material is view-only', 'bi-shield-lock');
      }
      if (k === 'printscreen') {
        navigator.clipboard?.writeText?.('').catch(() => {});
        shell.style.filter = 'blur(14px)';
        setTimeout(() => { shell.style.filter = ''; }, 1500);
      }
    };
    const onCopy = e => { e.clipboardData?.setData('text/plain', ''); stop(e); };
    const onBeforePrint = () => { document.body.classList.add('pgcc-doc-open'); };

    shell.addEventListener('contextmenu', stop);
    shell.addEventListener('dragstart', stop);
    shell.addEventListener('selectstart', stop);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKey, true);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCopy, true);
    window.addEventListener('beforeprint', onBeforePrint);
    document.body.classList.add('pgcc-doc-open');

    const onResize = () => fitToWidth(shell);
    window.addEventListener('resize', onResize);

    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keyup', onKey, true);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCopy, true);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('resize', onResize);
      document.body.classList.remove('pgcc-doc-open');
    };
  }

  /* ---------- drawing (shared with the admin editor) ---------- */
  const RENDER_OPTIONS = {
    className: 'docx',
    inWrapper: true,
    breakPages: true,
    ignoreWidth: false,
    ignoreHeight: false,
    ignoreFonts: false,           // keep the document's own (and embedded) fonts
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    useBase64URL: true,           // images stay inside the page, no separate file links
    experimental: true            // tab stops etc. for closer layout
  };

  /** Draws .docx bytes. Returns { body, styles } elements (not yet in the page). */
  async function renderDocx(bytes) {
    if (typeof docx === 'undefined' || typeof JSZip === 'undefined') throw new Error('The document viewer did not load. Check your connection and refresh the page.');
    const body = document.createElement('div');
    const styles = document.createElement('div');
    await docx.renderAsync(bytes, body, styles, RENDER_OPTIONS);
    addFontFallbacks(body, styles);
    return { body, styles };
  }

  /** Rebuilds saved (admin-edited) pages. html is sanitised by the server;
      css goes in through textContent so it can never become markup. */
  function buildFromSaved({ html, css }) {
    const body = document.createElement('div');
    const styles = document.createElement('div');
    const st = document.createElement('style');
    st.textContent = css || '';
    styles.appendChild(st);
    body.innerHTML = html || '';
    addFontFallbacks(body, styles);
    return { body, styles };
  }

  async function fetchOrThrow(url, asJson) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${PGCC_AUTH.token()}` }, cache: 'no-store' });
    if (res.status === 401) { PGCC_AUTH.logout(); throw new Error('Session expired — please log in again.'); }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || 'The lesson document could not be loaded.');
    }
    return asJson ? res.json() : res.arrayBuffer();
  }

  function statusHTML(icon, text, isError) {
    return `<div class="pgcc-doc-status"><i class="bi ${icon}" style="font-size:26px;${isError ? 'color:var(--coral,#c0392b);' : ''}"></i><p style="margin-top:10px;">${String(text).replace(/</g, '&lt;')}</p></div>`;
  }

  /**
   * Fetches and draws a Word lesson into `host` for a student.
   * @param {HTMLElement} host   where to draw
   * @param {string} lessonId
   * @param {string} watermark   e.g. "Ada Lovelace · ada@pgcc.edu.ng"
   * @param {{edited?: boolean}} opts  edited = show the admin-edited pages
   */
  async function open(host, lessonId, watermark, opts = {}) {
    close();
    ensureStyles();

    const shell = document.createElement('div');
    shell.className = 'pgcc-doc-shell';
    shell.style.height = 'calc(100vh - 210px)';
    shell.style.minHeight = '420px';
    shell.innerHTML = statusHTML('bi-arrow-repeat', 'Loading lesson document…');
    host.innerHTML = '';
    host.appendChild(shell);

    const cleanup = protect(shell);
    active = { shell, cleanup };
    const mine = active;

    try {
      const base = `${API_BASE_URL}/student/lessons/${encodeURIComponent(lessonId)}`;
      let drawn;
      if (opts.edited) {
        drawn = buildFromSaved(await fetchOrThrow(`${base}/content`, true));
      } else {
        let bytes = await fetchOrThrow(`${base}/document`, false);
        if (active !== mine) return; // closed while loading
        drawn = await renderDocx(bytes);
        bytes = null; // drop our copy of the file
      }
      if (active !== mine) return;

      shell.innerHTML = '';
      shell.appendChild(drawn.styles);
      shell.appendChild(drawn.body);
      shell.appendChild(watermarkLayer(watermark));
      // Fonts load asynchronously; re-fit once they're in.
      fitToWidth(shell);
      document.fonts?.ready?.then(() => { if (active === mine) fitToWidth(shell); });
    } catch (err) {
      if (active !== mine) return;
      shell.innerHTML = statusHTML('bi-exclamation-triangle', err.message, true);
    }
  }

  /** Removes the document and all protections (call when the lesson closes). */
  function close() {
    if (!active) return;
    active.cleanup();
    active.shell.remove();
    active = null;
  }

  return { open, close, tools: { ensureStyles, renderDocx, buildFromSaved, fetchOrThrow, statusHTML, fitToWidth, addFontFallbacks } };
})();
