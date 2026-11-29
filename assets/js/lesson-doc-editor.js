/* =========================================================
   PGCC INSTITUTE — ADMIN: PREVIEW & EDIT WORD LESSONS
   Shows a Word lesson exactly as students see it (same
   processed pages), and lets the admin edit it in place:
   text, fonts, sizes, colours, bold/italic/underline,
   alignment, lists and images. Saving stores the edited
   pages on the server; students then see that version.
   "Revert to original" goes back to the uploaded .docx.

   Needs: protected-doc.js (for the shared drawing code),
   JSZip, docx-preview, auth.js, dashboard-common.js.
   ========================================================= */
const PGCC_DOC_EDITOR = (() => {
  const T = () => PGCC_PROTECTED_DOC.tools;
  const FONTS = ['Calibri', 'Cambria', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Courier New', 'Garamond', 'Comic Sans MS'];
  const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

  let state = null; // { courseId, moduleId, lesson, onSaved, edited, dirty, mode, savedRange }
  let built = false;

  const $ = sel => document.querySelector(sel);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function build() {
    if (built) return;
    built = true;
    const css = document.createElement('style');
    css.textContent = `
      #docEditorModal .d-modal-full { padding: 16px clamp(12px, 3vw, 32px); }
      .doced-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px; background: var(--paper-2, #f4f7f5); border: 1px solid var(--line, #dfe5e1); border-radius: 10px; margin-bottom: 10px; }
      .doced-bar .sep { width: 1px; align-self: stretch; background: var(--line, #dfe5e1); margin: 0 4px; }
      .doced-bar button.tb { width: 34px; height: 32px; border-radius: 8px; border: 1px solid transparent; background: #fff; font-size: 15px; display: inline-grid; place-items: center; cursor: pointer; }
      .doced-bar button.tb:hover { border-color: var(--green-500, #2ea866); }
      .doced-bar select, .doced-bar input[type=color] { height: 32px; border-radius: 8px; border: 1px solid var(--line, #dfe5e1); background: #fff; font-size: 13px; padding: 0 6px; }
      .doced-bar input[type=color] { width: 38px; padding: 2px; cursor: pointer; }
      .doced-bar .clr { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; color: var(--ink-soft, #5b6b61); }
      .doced-mode { display: inline-flex; border: 1px solid var(--line, #dfe5e1); border-radius: 999px; overflow: hidden; background: #fff; }
      .doced-mode button { border: none; background: none; padding: 7px 14px; font-size: 13px; font-weight: 700; color: var(--ink-soft, #5b6b61); cursor: pointer; }
      .doced-mode button.active { background: var(--green-700, #1f7a45); color: #fff; }
      .doced-shell { position: relative; overflow: auto; background: #e9ecea; border-radius: 12px; border: 1px solid var(--line, #dfe5e1); flex: 1; min-height: 300px; }
      .doced-shell .docx-wrapper { background: transparent !important; padding: 20px 12px !important; }
      .doced-shell .docx-wrapper > section.docx { box-shadow: 0 2px 14px rgba(15,46,29,0.14) !important; margin-bottom: 20px !important; }
      .doced-shell.editing .docx-wrapper > section.docx { outline: 2px dashed rgba(31,122,69,0.35); outline-offset: 4px; cursor: text; }
      .doced-shell [contenteditable="true"]:focus { outline: none; }
      .doced-shell img.doced-selected { outline: 3px solid var(--green-500, #2ea866); }
      #docEditorModal .d-modal-full-body { display: flex; flex-direction: column; flex: 1; min-height: 0; }`;
    document.head.appendChild(css);

    const modal = document.createElement('div');
    modal.className = 'd-modal-overlay d-modal-overlay-full';
    modal.id = 'docEditorModal';
    modal.innerHTML = `
      <div class="d-modal d-modal-full">
        <div class="d-modal-head" style="gap:12px;flex-wrap:wrap;">
          <div style="min-width:0;">
            <h3 id="docEdTitle" style="margin-bottom:4px;">Lesson Document</h3>
            <span id="docEdStatus" class="pill pill-outline" style="font-size:11.5px;"></span>
          </div>
          <div class="flex items-center gap-8" style="flex-wrap:wrap;margin-left:auto;">
            <div class="doced-mode" role="tablist">
              <button type="button" data-doced-mode="preview" class="active"><i class="bi bi-eye"></i> Preview</button>
              <button type="button" data-doced-mode="edit"><i class="bi bi-pencil"></i> Edit</button>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="docEdRevert" title="Throw away edits and use the uploaded Word file again"><i class="bi bi-arrow-counterclockwise"></i> Revert to original</button>
            <button type="button" class="btn btn-primary btn-sm" id="docEdSave" disabled><i class="bi bi-check2"></i> Save changes</button>
            <button type="button" class="d-modal-close" id="docEdClose" aria-label="Close"><i class="bi bi-x-lg"></i></button>
          </div>
        </div>
        <div class="d-modal-full-body">
          <div class="doced-bar" id="docEdBar" style="display:none;">
            <button type="button" class="tb" data-cmd="undo" title="Undo (Ctrl+Z)"><i class="bi bi-arrow-counterclockwise"></i></button>
            <button type="button" class="tb" data-cmd="redo" title="Redo (Ctrl+Y)"><i class="bi bi-arrow-clockwise"></i></button>
            <span class="sep"></span>
            <select id="docEdFont" title="Font"><option value="">Font</option>${FONTS.map(f => `<option style="font-family:'${f}'">${f}</option>`).join('')}</select>
            <select id="docEdSize" title="Font size"><option value="">Size</option>${SIZES.map(s => `<option value="${s}">${s}</option>`).join('')}</select>
            <span class="sep"></span>
            <button type="button" class="tb" data-cmd="bold" title="Bold (Ctrl+B)"><i class="bi bi-type-bold"></i></button>
            <button type="button" class="tb" data-cmd="italic" title="Italic (Ctrl+I)"><i class="bi bi-type-italic"></i></button>
            <button type="button" class="tb" data-cmd="underline" title="Underline (Ctrl+U)"><i class="bi bi-type-underline"></i></button>
            <button type="button" class="tb" data-cmd="strikeThrough" title="Strikethrough"><i class="bi bi-type-strikethrough"></i></button>
            <label class="clr" title="Text colour"><i class="bi bi-fonts"></i><input type="color" id="docEdColor" value="#c0392b"></label>
            <label class="clr" title="Highlight"><i class="bi bi-highlighter"></i><input type="color" id="docEdHilite" value="#ffff00"></label>
            <span class="sep"></span>
            <button type="button" class="tb" data-cmd="justifyLeft" title="Align left"><i class="bi bi-text-left"></i></button>
            <button type="button" class="tb" data-cmd="justifyCenter" title="Centre"><i class="bi bi-text-center"></i></button>
            <button type="button" class="tb" data-cmd="justifyRight" title="Align right"><i class="bi bi-text-right"></i></button>
            <button type="button" class="tb" data-cmd="justifyFull" title="Justify"><i class="bi bi-justify"></i></button>
            <span class="sep"></span>
            <button type="button" class="tb" data-cmd="insertUnorderedList" title="Bulleted list"><i class="bi bi-list-ul"></i></button>
            <button type="button" class="tb" data-cmd="insertOrderedList" title="Numbered list"><i class="bi bi-list-ol"></i></button>
            <button type="button" class="tb" data-cmd="outdent" title="Decrease indent"><i class="bi bi-text-indent-right"></i></button>
            <button type="button" class="tb" data-cmd="indent" title="Increase indent"><i class="bi bi-text-indent-left"></i></button>
            <span class="sep"></span>
            <button type="button" class="tb" id="docEdImageBtn" title="Insert image"><i class="bi bi-image"></i></button>
            <button type="button" class="tb" id="docEdDelImage" title="Delete selected image"><i class="bi bi-file-earmark-x"></i></button>
            <button type="button" class="tb" data-cmd="removeFormat" title="Clear formatting"><i class="bi bi-eraser"></i></button>
            <input type="file" id="docEdImageInput" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
          </div>
          <p class="muted" id="docEdHint" style="font-size:12.5px;margin:0 0 8px;"></p>
          <div class="doced-shell" id="docEdShell"></div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    wire();
  }

  /* ---------- editing helpers ---------- */
  const shell = () => $('#docEdShell');
  const pages = () => [...shell().querySelectorAll('.docx-wrapper > section')];

  function rememberSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && shell().contains(sel.anchorNode)) state.savedRange = sel.getRangeAt(0).cloneRange();
  }
  function restoreSelection() {
    if (!state.savedRange) return false;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(state.savedRange);
    return true;
  }
  function exec(cmd, value) {
    if (state.mode !== 'edit') return;
    restoreSelection();
    document.execCommand('styleWithCSS', false, true);
    document.execCommand(cmd, false, value);
    markDirty();
    rememberSelection();
  }
  // execCommand's font sizes are 1–7; apply size 7 and then swap it for the
  // exact point size the admin picked.
  function setFontSize(pt) {
    exec('fontSize', '7');
    shell().querySelectorAll('font[size="7"]').forEach(f => {
      const span = document.createElement('span');
      span.style.fontSize = pt + 'pt';
      while (f.firstChild) span.appendChild(f.firstChild);
      f.replaceWith(span);
    });
    shell().querySelectorAll('[style*="xxx-large"]').forEach(el => { el.style.fontSize = pt + 'pt'; });
  }

  function markDirty() {
    if (!state) return;
    state.dirty = true;
    $('#docEdSave').disabled = false;
    $('#docEdHint').textContent = 'You have unsaved changes.';
  }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll('[data-doced-mode]').forEach(b => b.classList.toggle('active', b.dataset.docedMode === mode));
    $('#docEdBar').style.display = mode === 'edit' ? '' : 'none';
    shell().classList.toggle('editing', mode === 'edit');
    pages().forEach(p => { if (mode === 'edit') p.setAttribute('contenteditable', 'true'); else p.removeAttribute('contenteditable'); });
    if (!state.dirty) $('#docEdHint').textContent = mode === 'edit'
      ? 'Click anywhere on the pages to type. Select text, then use the toolbar to change font, size, colour and style.'
      : 'This is exactly what students see (they also get a watermark with their name, and cannot download, copy or print).';
    T().fitToWidth(shell());
  }

  function renderStatus() {
    const st = $('#docEdStatus');
    if (state.edited) {
      st.className = 'pill pill-sky';
      st.innerHTML = `<i class="bi bi-pencil-square"></i> Edited version${state.editedBy ? ' · by ' + esc(state.editedBy) : ''}${state.editedAt ? ' · ' + new Date(state.editedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''}`;
    } else {
      st.className = 'pill pill-outline';
      st.innerHTML = '<i class="bi bi-file-earmark-word"></i> Original Word file';
    }
    $('#docEdRevert').style.display = state.edited ? '' : 'none';
  }

  function mount(drawn) {
    const sh = shell();
    sh.innerHTML = '';
    sh.appendChild(drawn.styles);
    sh.appendChild(drawn.body);
    sh.querySelectorAll('img').forEach(img => img.setAttribute('draggable', 'false'));
    T().fitToWidth(sh);
    document.fonts?.ready?.then(() => { if (state) T().fitToWidth(sh); });
  }

  function base() {
    return `${API_BASE_URL}/courses/${state.courseId}/modules/${state.moduleId}/lessons/${state.lesson._id}`;
  }

  async function loadOriginal() {
    let bytes = await T().fetchOrThrow(`${base()}/document`, false);
    const drawn = await T().renderDocx(bytes);
    bytes = null;
    return drawn;
  }

  async function load() {
    const sh = shell();
    sh.innerHTML = T().statusHTML('bi-arrow-repeat', 'Loading lesson document…');
    try {
      const saved = await T().fetchOrThrow(`${base()}/content`, true);
      state.edited = !!saved.edited;
      state.editedAt = saved.updatedAt; state.editedBy = saved.updatedByName;
      const drawn = saved.edited ? T().buildFromSaved(saved) : await loadOriginal();
      mount(drawn);
      renderStatus();
      setMode(state.mode || 'preview');
    } catch (err) {
      sh.innerHTML = T().statusHTML('bi-exclamation-triangle', err.message, true);
    }
  }

  /* ---------- save / revert / close ---------- */
  async function save() {
    const btn = $('#docEdSave');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const sh = shell();
      const bodyEl = sh.querySelector('.docx-wrapper')?.parentElement;
      const clone = bodyEl.cloneNode(true);
      clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
      clone.querySelectorAll('.doced-selected').forEach(el => el.classList.remove('doced-selected'));
      clone.querySelectorAll('.docx-wrapper').forEach(w => { w.style.zoom = ''; });
      const css = [...sh.querySelectorAll('style')].map(s => s.textContent).join('\n');
      const result = await PGCC_AUTH.apiFetch(`/courses/${state.courseId}/modules/${state.moduleId}/lessons/${state.lesson._id}/content`, {
        method: 'PUT', body: JSON.stringify({ html: clone.innerHTML, css })
      });
      state.dirty = false;
      state.edited = true; state.editedAt = result.updatedAt; state.editedBy = PGCC_AUTH.session()?.name;
      renderStatus();
      const isAdmin = PGCC_UI.role === 'admin';
      $('#docEdHint').textContent = isAdmin
        ? 'Saved. The course is now a draft — click "Approve & Publish" on the course so students see the change.'
        : 'Saved. Students will see the change once the admin approves it.';
      PGCC_UI.toast(isAdmin ? 'Lesson saved — publish the course to show students' : 'Lesson saved — waiting for admin approval', 'bi-check2-circle');
      state.onSaved?.(result.course);
      btn.innerHTML = original;
    } catch (err) {
      PGCC_UI.toast(err.message, 'bi-exclamation-triangle');
      btn.disabled = false; btn.innerHTML = original;
    }
  }

  async function revert() {
    if (!confirm('Throw away all edits to this lesson and go back to the uploaded Word file? This cannot be undone.')) return;
    try {
      const result = await PGCC_AUTH.apiFetch(`/courses/${state.courseId}/modules/${state.moduleId}/lessons/${state.lesson._id}/content`, { method: 'DELETE' });
      state.dirty = false;
      $('#docEdSave').disabled = true;
      PGCC_UI.toast(PGCC_UI.role === 'admin' ? 'Reverted to the original Word file — publish the course to show students' : 'Reverted to the original Word file — waiting for admin approval', 'bi-arrow-counterclockwise');
      state.onSaved?.(result.course);
      await load();
    } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
  }

  function close(force) {
    if (!state) return;
    if (!force && state.dirty && !confirm('You have unsaved changes. Close without saving?')) return;
    $('#docEditorModal').classList.remove('open');
    shell().innerHTML = '';
    state = null;
  }

  function wire() {
    document.querySelectorAll('[data-doced-mode]').forEach(b => b.addEventListener('click', () => state && setMode(b.dataset.docedMode)));
    // Toolbar buttons must not steal the text selection.
    document.querySelectorAll('#docEdBar button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
    document.querySelectorAll('#docEdBar [data-cmd]').forEach(b => b.addEventListener('click', () => exec(b.dataset.cmd)));
    $('#docEdFont').addEventListener('change', e => { if (e.target.value) exec('fontName', e.target.value); e.target.value = ''; });
    $('#docEdSize').addEventListener('change', e => { if (e.target.value) setFontSize(e.target.value); e.target.value = ''; });
    $('#docEdColor').addEventListener('input', e => exec('foreColor', e.target.value));
    $('#docEdHilite').addEventListener('input', e => exec('hiliteColor', e.target.value));

    $('#docEdImageBtn').addEventListener('click', () => { rememberSelection(); $('#docEdImageInput').click(); });
    $('#docEdImageInput').addEventListener('change', e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { PGCC_UI.toast('Image is too large — max 2MB', 'bi-exclamation-triangle'); return; }
      const reader = new FileReader();
      reader.onload = () => exec('insertImage', reader.result);
      reader.readAsDataURL(f);
    });
    $('#docEdDelImage').addEventListener('click', () => {
      const img = shell().querySelector('img.doced-selected');
      if (!img) { PGCC_UI.toast('Click an image on the page first', 'bi-image'); return; }
      img.remove(); markDirty();
    });

    const sh = shell();
    sh.addEventListener('input', markDirty);
    sh.addEventListener('keyup', rememberSelection);
    sh.addEventListener('mouseup', rememberSelection);
    sh.addEventListener('click', e => {
      sh.querySelectorAll('img.doced-selected').forEach(i => i.classList.remove('doced-selected'));
      if (state?.mode === 'edit' && e.target.tagName === 'IMG') e.target.classList.add('doced-selected');
    });
    sh.addEventListener('dragstart', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });

    $('#docEdSave').addEventListener('click', save);
    $('#docEdRevert').addEventListener('click', revert);
    $('#docEdClose').addEventListener('click', () => close(false));
    document.addEventListener('keydown', e => {
      if (!state || !$('#docEditorModal').classList.contains('open')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (state.dirty) save(); }
      if (e.key === 'Escape') close(false);
    });
    window.addEventListener('resize', () => { if (state) T().fitToWidth(shell()); });
    window.addEventListener('beforeunload', e => { if (state?.dirty) { e.preventDefault(); e.returnValue = ''; } });
  }

  /**
   * Opens the preview/editor for a Word lesson.
   * @param {{courseId, moduleId, lesson, onSaved?: (course) => void}} opts
   */
  function open({ courseId, moduleId, lesson, onSaved }) {
    build();
    T().ensureStyles();
    state = { courseId, moduleId, lesson, onSaved, dirty: false, mode: 'preview', savedRange: null };
    $('#docEdTitle').textContent = lesson.title;
    $('#docEdSave').disabled = true;
    $('#docEdHint').textContent = '';
    $('#docEditorModal').classList.add('open');
    load();
  }

  return { open, close };
})();
