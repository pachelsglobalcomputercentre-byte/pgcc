/* =========================================================
   PGCC INSTITUTE — PROTECTED WORD LESSON VIEWER
   Draws a .docx lesson inside the page, keeping the original
   fonts, colours, bold/italic, images, tables, headers and
   footers (via the docx-preview library), in a full-screen,
   zoomable, PDF-style reader. The student is never given the
   file: it's fetched with their login token from an enrolled-
   only endpoint, there's no download button, and printing,
   copying, saving and right-click are blocked while it's open.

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

  // Zoom steps for the − / + buttons, like a PDF viewer.
  const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  const MIN_ZOOM = 0.25, MAX_ZOOM = 4, AUTO_MAX = 1.25;

  let active = null; // { shell, cleanup, zoom: { mode, level }, onZoom }

  function injectOnce(id, make) {
    if (!document.getElementById(id)) document.head.appendChild(Object.assign(make(), { id }));
  }

  function ensureStyles() {
    injectOnce('pgccDocFonts', () => Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FALLBACK_FONTS_CSS }));
    injectOnce('pgccDocCss', () => {
      const st = document.createElement('style');
      st.textContent = `
        .pgcc-doc-shell { position: relative; height: 100%; width: 100%; overflow: auto; background: #525659;
          -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: pan-x pan-y; overscroll-behavior: contain; }
        .pgcc-doc-shell * { -webkit-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; }
        .pgcc-doc-shell img { pointer-events: none; -webkit-user-drag: none; }
        /* Pages centred, and still fully reachable by scrolling when zoomed in wider than the screen. */
        .pgcc-doc-shell .docx-wrapper { display: block !important; width: fit-content; min-width: 100%; box-sizing: border-box;
          background: transparent !important; padding: 24px 16px 8px !important; }
        .pgcc-doc-shell .docx-wrapper > section.docx { margin: 0 auto 24px !important; box-shadow: 0 4px 18px rgba(0,0,0,0.35) !important; }
        .pgcc-doc-status { padding: 80px 20px; text-align: center; color: #e6ebe8; }
        @media print {
          body.pgcc-doc-open * { visibility: hidden !important; }
          body.pgcc-doc-open::after { content: "Printing course material is not allowed."; visibility: visible; position: fixed; top: 40%; left: 0; right: 0; text-align: center; font: 700 20px sans-serif; }
        }`;
      return st;
    });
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

  /* ---------- admin editor: shrink pages to fit (no zoom controls there) ---------- */
  function fitToWidth(shell) {
    const wrapper = shell.querySelector('.docx-wrapper');
    if (!wrapper) return;
    wrapper.style.zoom = '';
    const pageWidth = Math.max(...[...wrapper.querySelectorAll(':scope > section')].map(s => s.offsetWidth), 0) + 24;
    const available = shell.clientWidth;
    if (pageWidth > available && available > 0) wrapper.style.zoom = String(available / pageWidth);
  }

  /* ---------- student reader: PDF-style zoom ---------- */
  const pagesOf = shell => [...shell.querySelectorAll('.docx-wrapper > section')];

  /** Natural (100%) page width and the zoom that makes a page fill the screen width. */
  function measure(shell) {
    const pages = pagesOf(shell);
    if (!pages.length) return null;
    const saved = pages.map(p => p.style.zoom);
    pages.forEach(p => { p.style.zoom = ''; });
    const pageWidth = Math.max(...pages.map(p => p.offsetWidth), 1);
    pages.forEach((p, i) => { p.style.zoom = saved[i]; });
    const available = Math.max(shell.clientWidth - 32, 100); // minus the side padding
    return { pageWidth, fit: available / pageWidth };
  }

  /** Applies the current zoom, keeping the same spot of the document in view. */
  function applyZoom() {
    if (!active) return;
    const { shell, zoom } = active;
    const m = measure(shell);
    if (!m) return;
    if (zoom.mode === 'fit') zoom.level = m.fit;
    else if (zoom.mode === 'auto') zoom.level = Math.min(m.fit, AUTO_MAX);
    zoom.level = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom.level));

    const yRatio = shell.scrollHeight > shell.clientHeight ? (shell.scrollTop + shell.clientHeight / 2) / shell.scrollHeight : 0;
    const xRatio = shell.scrollWidth > shell.clientWidth ? (shell.scrollLeft + shell.clientWidth / 2) / shell.scrollWidth : 0.5;
    pagesOf(shell).forEach(p => { p.style.zoom = String(zoom.level); });
    if (yRatio) shell.scrollTop = yRatio * shell.scrollHeight - shell.clientHeight / 2;
    shell.scrollLeft = Math.max(0, xRatio * shell.scrollWidth - shell.clientWidth / 2);

    active.onZoom?.({ level: zoom.level, percent: Math.round(zoom.level * 100), mode: zoom.mode });
  }

  function setZoom(value) {
    if (!active) return;
    if (value === 'fit' || value === 'auto') active.zoom.mode = value;
    else { active.zoom.mode = 'manual'; active.zoom.level = Number(value) || 1; }
    applyZoom();
  }
  function zoomIn() {
    if (!active) return;
    const cur = active.zoom.level;
    setZoom(ZOOM_STEPS.find(s => s > cur + 0.001) || MAX_ZOOM);
  }
  function zoomOut() {
    if (!active) return;
    const cur = active.zoom.level;
    setZoom([...ZOOM_STEPS].reverse().find(s => s < cur - 0.001) || MIN_ZOOM);
  }

  /** Ctrl/⌘ + mouse wheel, trackpad pinch, and two-finger pinch on phones. */
  function wireGestures(shell) {
    const onWheel = e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom(active.zoom.level * Math.exp(-e.deltaY * 0.0025));
    };
    let pinch = null;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onTouchStart = e => { if (e.touches.length === 2) pinch = { d: dist(e.touches), level: active.zoom.level }; };
    const onTouchMove = e => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      setZoom(pinch.level * dist(e.touches) / pinch.d);
    };
    const onTouchEnd = e => { if (e.touches.length < 2) pinch = null; };
    shell.addEventListener('wheel', onWheel, { passive: false });
    shell.addEventListener('touchstart', onTouchStart, { passive: true });
    shell.addEventListener('touchmove', onTouchMove, { passive: false });
    shell.addEventListener('touchend', onTouchEnd);
  }

  /* ---------- blocking save / print / copy ---------- */
  function protect(shell) {
    const stop = e => { e.preventDefault(); e.stopPropagation(); return false; };
    const onKey = e => {
      const k = (e.key || '').toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && ['s', 'p', 'c', 'x', 'a', 'u'].includes(k)) {
        stop(e);
        if (e.type === 'keydown' && window.PGCC_UI?.toast) PGCC_UI.toast(k === 'p' ? 'Printing course material is not allowed' : 'Course material is view-only', 'bi-shield-lock');
      }
      // Ctrl + / − / 0 zoom the document (not the whole website).
      if (mod && e.type === 'keydown' && ['=', '+', '-', '_', '0'].includes(k)) {
        stop(e);
        if (k === '0') setZoom('auto'); else if (k === '-' || k === '_') zoomOut(); else zoomIn();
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

    const onResize = () => applyZoom();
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
    return `<div class="pgcc-doc-status"><i class="bi ${icon}" style="font-size:26px;${isError ? 'color:#ff8a7a;' : ''}"></i><p style="margin-top:10px;">${String(text).replace(/</g, '&lt;')}</p></div>`;
  }

  /**
   * Fetches and draws a Word lesson into `host` (which it fills completely).
   * @param {HTMLElement} host
   * @param {string} lessonId
   * @param {{edited?: boolean, onZoom?: (z: {level, percent, mode}) => void}} opts
   *   edited = show the admin-edited pages; onZoom = called whenever zoom changes
   */
  async function open(host, lessonId, opts = {}) {
    close();
    ensureStyles();

    const shell = document.createElement('div');
    shell.className = 'pgcc-doc-shell';
    shell.innerHTML = statusHTML('bi-arrow-repeat', 'Loading lesson document…');
    host.innerHTML = '';
    host.appendChild(shell);

    const cleanup = protect(shell);
    active = { shell, cleanup, zoom: { mode: 'auto', level: 1 }, onZoom: opts.onZoom };
    const mine = active;
    wireGestures(shell);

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
      applyZoom();
      // Fonts load asynchronously and can change page widths; re-apply once they're in.
      document.fonts?.ready?.then(() => { if (active === mine) applyZoom(); });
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

  return {
    open, close, zoomIn, zoomOut, setZoom,
    tools: { ensureStyles, renderDocx, buildFromSaved, fetchOrThrow, statusHTML, fitToWidth, addFontFallbacks }
  };
})();
