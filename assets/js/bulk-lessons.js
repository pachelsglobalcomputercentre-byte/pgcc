/* =========================================================
   PGCC INSTITUTE — UPLOAD MANY LESSONS AT ONCE
   Used by the admin course editor and the tutor's Course
   Content page. Pick or drop several files; each becomes a
   lesson named after its file (editable), with its type
   detected from the extension. Drag rows (or use ↑ ↓) to set
   the order, then upload — they're added to the end of the
   module in exactly that order, one after another.
   ========================================================= */
const PGCC_BULK_LESSONS = (() => {
  const TYPES = {
    docx: { type: 'doc', label: 'Word (view-only)', icon: 'file-earmark-word' },
    pdf: { type: 'pdf', label: 'PDF', icon: 'file-earmark-pdf' },
    ppt: { type: 'ppt', label: 'PowerPoint', icon: 'file-earmark-slides' },
    pptx: { type: 'ppt', label: 'PowerPoint', icon: 'file-earmark-slides' },
    zip: { type: 'zip', label: 'ZIP', icon: 'file-earmark-zip' }
  };
  const MAX_BYTES = 25 * 1024 * 1024;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = s => document.querySelector(s);
  const extOf = name => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const sizeText = b => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  // "Week_02-Intro  to Computers.docx" → "Week 02-Intro to Computers"
  const titleFrom = name => String(name).replace(/\.[^.]+$/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled lesson';
  // Natural order, so "Week 2" comes before "Week 10".
  const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  let state = null; // { courseId, moduleId, onDone, rows: [{ file, title, kind, status, error }], busy }
  let built = false;

  function build() {
    if (built) return;
    built = true;
    const css = document.createElement('style');
    css.textContent = `
      .bl-row { display: flex; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--line, #dfe5e1); border-radius: 10px; background: #fff; margin-bottom: 6px; }
      .bl-row.dragging { opacity: .45; }
      .bl-row.drop-before { box-shadow: 0 -3px 0 var(--green-500, #2ea866); }
      .bl-row .bl-handle { cursor: grab; color: var(--ink-soft, #5b6b61); font-size: 18px; padding: 0 2px; }
      .bl-row .bl-no { width: 26px; text-align: center; font: 700 12px var(--font-mono, monospace); color: var(--green-700, #1f7a45); flex-shrink: 0; }
      .bl-row .bl-title { flex: 1; min-width: 0; }
      .bl-row .bl-meta { font-size: 11.5px; color: var(--ink-soft, #5b6b61); white-space: nowrap; }
      .bl-row .bl-status { width: 22px; text-align: center; flex-shrink: 0; }
      .bl-row.bad { border-color: #e7a19a; background: #fdf3f2; }
      .bl-arrows { display: flex; flex-direction: column; }
      .bl-arrows button { border: none; background: none; padding: 0 4px; line-height: 1; font-size: 13px; color: var(--ink-soft, #5b6b61); cursor: pointer; }
      .bl-arrows button:disabled { opacity: .25; cursor: default; }
      @media (max-width: 600px) { .bl-row { flex-wrap: wrap; } .bl-row .bl-title { flex-basis: calc(100% - 90px); } .bl-row .bl-handle { display: none; } }`;
    document.head.appendChild(css);
    const modal = document.createElement('div');
    modal.className = 'd-modal-overlay';
    modal.id = 'bulkLessonsModal';
    modal.innerHTML = `
      <div class="d-modal" style="max-width:760px;">
        <div class="d-modal-head"><h3 id="blTitle">Upload lessons</h3><button class="d-modal-close" id="blClose" aria-label="Close"><i class="bi bi-x-lg"></i></button></div>
        <div class="upload-zone" id="blZone" role="button" tabindex="0" style="padding:22px;margin-bottom:14px;">
          <div class="ic" style="width:48px;height:48px;font-size:22px;margin-bottom:10px;"><i class="bi bi-cloud-arrow-up"></i></div>
          <p style="margin:0 0 4px;font-weight:700;">Drop files here, or click to choose several</p>
          <p class="muted" style="font-size:12.5px;margin:0;">Word (.docx), PDF, PowerPoint or ZIP — up to 25MB each. Each file becomes one lesson.</p>
          <input type="file" id="blInput" multiple hidden accept=".docx,.pdf,.ppt,.pptx,.zip">
        </div>
        <div class="flex justify-between items-center" id="blToolbar" style="display:none;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <span class="muted" style="font-size:13px;" id="blCount"></span>
          <div class="flex gap-8" style="flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="blSortAz" title="Order by title (Week 2 before Week 10)"><i class="bi bi-sort-alpha-down"></i> Sort by name</button>
            <button type="button" class="btn btn-outline btn-sm" id="blClear"><i class="bi bi-x-circle"></i> Clear list</button>
          </div>
        </div>
        <p class="muted" id="blHint" style="font-size:12.5px;margin:0 0 8px;display:none;"><i class="bi bi-arrows-move"></i> Drag the rows (or use ↑ ↓) to set the order — the top file becomes the first lesson. Edit any title before uploading.</p>
        <div id="blList" style="max-height:46vh;overflow:auto;"></div>
        <p id="blMsg" style="display:none;font-size:13px;margin:10px 0 0;"></p>
        <button class="btn btn-primary btn-block" id="blUpload" style="margin-top:14px;" disabled><i class="bi bi-cloud-arrow-up"></i> Upload lessons</button>
      </div>`;
    document.body.appendChild(modal);
    wire();
  }

  /* ---------- list ---------- */
  function addFiles(fileList) {
    if (!state || state.busy) return;
    const skipped = [];
    [...fileList].forEach(file => {
      const kind = TYPES[extOf(file.name)];
      if (!kind) { skipped.push(`${file.name} (${extOf(file.name) === 'doc' ? 'old .doc — save it as .docx' : 'unsupported type'})`); return; }
      if (file.size > MAX_BYTES) { skipped.push(`${file.name} (over 25MB)`); return; }
      if (state.rows.some(r => r.file.name === file.name && r.file.size === file.size)) return; // same file twice
      state.rows.push({ file, title: titleFrom(file.name), kind, status: 'ready', error: '' });
    });
    // New batches start in natural name order; the admin can change it.
    // (Sorted by the cleaned title, so "Week_2" and "Week 2" sort the same.)
    if (!state.touchedOrder) state.rows.sort((a, b) => natural(a.title, b.title));
    render();
    if (skipped.length) message(`Skipped: ${skipped.join(', ')}`, false);
  }

  function message(text, ok) {
    const el = $('#blMsg');
    el.textContent = text || '';
    el.style.display = text ? 'block' : 'none';
    el.style.color = ok ? 'var(--green-700, #1f7a45)' : '#b3261e';
  }

  function render() {
    const rows = state.rows;
    const pending = rows.filter(r => r.status !== 'done');
    $('#blToolbar').style.display = rows.length ? 'flex' : 'none';
    $('#blHint').style.display = rows.length > 1 && !state.busy ? 'block' : 'none';
    $('#blCount').textContent = rows.length ? `${rows.length} file${rows.length === 1 ? '' : 's'} · ${sizeText(rows.reduce((t, r) => t + r.file.size, 0))}` : '';
    const btn = $('#blUpload');
    btn.disabled = state.busy || !pending.length;
    if (!state.busy) btn.innerHTML = `<i class="bi bi-cloud-arrow-up"></i> Upload ${pending.length || ''} lesson${pending.length === 1 ? '' : 's'}${rows.some(r => r.status === 'failed') ? ' (retry failed)' : ''}`;
    $('#blList').innerHTML = rows.map((r, i) => `
      <div class="bl-row ${r.status === 'failed' ? 'bad' : ''}" draggable="${!state.busy && r.status !== 'done'}" data-i="${i}">
        <i class="bi bi-grip-vertical bl-handle" title="Drag to reorder"></i>
        <div class="bl-arrows">
          <button type="button" data-up="${i}" title="Move up" aria-label="Move up" ${i === 0 || state.busy ? 'disabled' : ''}><i class="bi bi-caret-up-fill"></i></button>
          <button type="button" data-down="${i}" title="Move down" aria-label="Move down" ${i === rows.length - 1 || state.busy ? 'disabled' : ''}><i class="bi bi-caret-down-fill"></i></button>
        </div>
        <span class="bl-no">${i + 1}</span>
        <div class="bl-title">
          <input class="form-control" data-title="${i}" value="${esc(r.title)}" maxlength="200" ${state.busy || r.status === 'done' ? 'disabled' : ''} aria-label="Lesson title for ${esc(r.file.name)}" style="padding:7px 10px;font-size:13.5px;">
          <div class="bl-meta" style="margin-top:3px;"><i class="bi bi-${r.kind.icon}"></i> ${r.kind.label} · ${esc(r.file.name)} · ${sizeText(r.file.size)}${r.error ? ` · <b style="color:#b3261e;">${esc(r.error)}</b>` : ''}</div>
        </div>
        <span class="bl-status">${r.status === 'done' ? '<i class="bi bi-check-circle-fill" style="color:var(--green-500);" title="Uploaded"></i>' : r.status === 'uploading' ? '<i class="bi bi-arrow-repeat" title="Uploading"></i>' : r.status === 'failed' ? '<i class="bi bi-exclamation-circle-fill" style="color:#d9534f;" title="Failed"></i>' : ''}</span>
        <button type="button" class="icon-btn" data-remove="${i}" title="Remove from list" ${state.busy || r.status === 'done' ? 'disabled' : ''}><i class="bi bi-x-lg"></i></button>
      </div>`).join('');

    const list = $('#blList');
    list.querySelectorAll('[data-title]').forEach(inp => inp.addEventListener('input', () => { rows[+inp.dataset.title].title = inp.value; }));
    list.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => move(+b.dataset.up, +b.dataset.up - 1)));
    list.querySelectorAll('[data-down]').forEach(b => b.addEventListener('click', () => move(+b.dataset.down, +b.dataset.down + 1)));
    list.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => { rows.splice(+b.dataset.remove, 1); render(); }));
    // Drag to reorder
    let from = null;
    list.querySelectorAll('.bl-row').forEach(row => {
      row.addEventListener('dragstart', e => { from = +row.dataset.i; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(from)); } catch (x) {} });
      row.addEventListener('dragend', () => { row.classList.remove('dragging'); list.querySelectorAll('.drop-before').forEach(r => r.classList.remove('drop-before')); });
      row.addEventListener('dragover', e => { if (from === null) return; e.preventDefault(); list.querySelectorAll('.drop-before').forEach(r => r.classList.remove('drop-before')); row.classList.add('drop-before'); });
      row.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); if (from === null) return; const to = +row.dataset.i; move(from, from < to ? to - 1 : to, true); from = null; });
    });
  }

  function move(from, to, fromDrag) {
    const rows = state.rows;
    if (to < 0 || to >= rows.length || from === to) { if (fromDrag) render(); return; }
    const [r] = rows.splice(from, 1);
    rows.splice(to, 0, r);
    state.touchedOrder = true;
    render();
  }

  /* ---------- upload, one by one in the chosen order ---------- */
  async function uploadAll() {
    if (!state || state.busy) return;
    const todo = state.rows.filter(r => r.status !== 'done');
    if (todo.some(r => !r.title.trim())) return message('Every lesson needs a title.', false);
    state.busy = true;
    message('', true);
    render();
    let lastCourse = null, ok = 0;
    for (let i = 0; i < todo.length; i++) {
      const r = todo[i];
      r.status = 'uploading'; r.error = '';
      $('#blUpload').innerHTML = `<i class="bi bi-arrow-repeat"></i> Uploading ${i + 1} of ${todo.length}…`;
      render();
      const fd = new FormData();
      fd.append('title', r.title.trim());
      fd.append('contentType', r.kind.type);
      fd.append('file', r.file);
      try {
        const res = await fetch(`${API_BASE_URL}/courses/${state.courseId}/modules/${state.moduleId}/lessons`, {
          method: 'POST', headers: { Authorization: `Bearer ${PGCC_AUTH.token()}` }, body: fd
        });
        if (res.status === 401) { PGCC_AUTH.logout(); return; }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Upload failed');
        r.status = 'done'; ok++;
        lastCourse = json;
      } catch (err) {
        // Stop here so the order stays right: later files wait until this one goes in.
        r.status = 'failed'; r.error = err.message;
        break;
      }
    }
    state.busy = false;
    render();
    if (lastCourse) state.onDone?.(lastCourse);
    const failed = state.rows.filter(r => r.status === 'failed').length;
    const left = state.rows.filter(r => r.status === 'ready').length;
    if (!failed && !left) {
      message(`All ${ok} lesson${ok === 1 ? '' : 's'} uploaded in order.`, true);
      PGCC_UI.toast(`${ok} lesson${ok === 1 ? '' : 's'} added${PGCC_UI.role === 'admin' ? ' — publish the course to show students' : ' — waiting for admin approval'}`, 'bi-cloud-check');
      setTimeout(() => { if (state && !state.busy && state.rows.every(r => r.status === 'done')) close(true); }, 1200);
    } else {
      message(`${ok} uploaded. Stopped at a failed file so the order stays correct — fix or remove it, then press Upload again to continue.`, false);
    }
  }

  function close(force) {
    if (!state) return;
    if (state.busy) return;
    const waiting = state.rows.filter(r => r.status !== 'done').length;
    if (!force && waiting && !confirm(`${waiting} file(s) have not been uploaded yet. Close anyway?`)) return;
    $('#bulkLessonsModal').classList.remove('open');
    state = null;
  }

  function wire() {
    const zone = $('#blZone'), input = $('#blInput');
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove('drag'); }));
    zone.addEventListener('drop', e => { if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
    $('#blSortAz').addEventListener('click', () => { if (!state || state.busy) return; state.rows.sort((a, b) => natural(a.title, b.title)); state.touchedOrder = false; render(); });
    $('#blClear').addEventListener('click', () => { if (!state || state.busy) return; state.rows = state.rows.filter(r => r.status === 'done'); state.touchedOrder = false; render(); message('', true); });
    $('#blUpload').addEventListener('click', uploadAll);
    $('#blClose').addEventListener('click', () => close(false));
  }

  /**
   * @param {{ courseId, moduleId, moduleTitle, onDone: (updatedCourse) => void }} opts
   */
  function open({ courseId, moduleId, moduleTitle, onDone }) {
    build();
    state = { courseId, moduleId, onDone, rows: [], busy: false, touchedOrder: false };
    $('#blTitle').textContent = `Upload lessons to "${moduleTitle}"`;
    message('', true);
    render();
    $('#bulkLessonsModal').classList.add('open');
  }

  /* =========================================================
     REORDER EXISTING LESSONS
     ========================================================= */
  const LESSON_ICON = { text: 'file-text', video: 'play-circle', pdf: 'file-earmark-pdf', doc: 'file-earmark-word', zip: 'file-earmark-zip', ppt: 'file-earmark-slides' };
  let ro = null; // { courseId, moduleId, onDone, lessons: [{_id,title,contentType}], original: [ids], busy }

  function buildReorder() {
    build(); // shared styles
    if (document.getElementById('reorderLessonsModal')) return;
    const modal = document.createElement('div');
    modal.className = 'd-modal-overlay';
    modal.id = 'reorderLessonsModal';
    modal.innerHTML = `
      <div class="d-modal" style="max-width:620px;">
        <div class="d-modal-head"><h3 id="roTitle">Reorder lessons</h3><button class="d-modal-close" id="roClose" aria-label="Close"><i class="bi bi-x-lg"></i></button></div>
        <p class="muted" id="roHint" style="font-size:12.5px;margin:0 0 10px;"></p>
        <div id="roList" style="max-height:56vh;overflow:auto;"></div>
        <p id="roMsg" style="display:none;font-size:13px;margin:10px 0 0;color:#b3261e;"></p>
        <div class="flex gap-8" style="margin-top:14px;">
          <button class="btn btn-outline" id="roReset" style="flex:0 0 auto;"><i class="bi bi-arrow-counterclockwise"></i> Undo changes</button>
          <button class="btn btn-primary" id="roSave" style="flex:1;" disabled><i class="bi bi-check2"></i> Save order</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    $('#roClose').addEventListener('click', () => closeReorder(false));
    $('#roReset').addEventListener('click', () => {
      if (!ro || ro.busy) return;
      const byId = Object.fromEntries(ro.lessons.map(l => [l._id, l]));
      ro.lessons = ro.original.map(id => byId[id]);
      renderReorder();
    });
    $('#roSave').addEventListener('click', saveReorder);
  }

  const roChanged = () => ro && ro.lessons.some((l, i) => l._id !== ro.original[i]);

  function renderReorder() {
    const list = $('#roList');
    const n = ro.lessons.length;
    list.innerHTML = ro.lessons.map((l, i) => `
      <div class="bl-row" draggable="${!ro.busy}" data-i="${i}">
        <i class="bi bi-grip-vertical bl-handle" title="Drag to reorder"></i>
        <div class="bl-arrows">
          <button type="button" data-ro-up="${i}" aria-label="Move up" ${i === 0 || ro.busy ? 'disabled' : ''}><i class="bi bi-caret-up-fill"></i></button>
          <button type="button" data-ro-down="${i}" aria-label="Move down" ${i === n - 1 || ro.busy ? 'disabled' : ''}><i class="bi bi-caret-down-fill"></i></button>
        </div>
        <span class="bl-no">${i + 1}</span>
        <div class="bl-title"><b style="font-size:14px;">${esc(l.title)}</b>${ro.original.indexOf(l._id) !== i ? ' <span class="pill pill-amber" style="font-size:10.5px;">moved</span>' : ''}${l.meta ? `<div class="bl-meta">${esc(l.meta)}</div>` : ''}</div>
        <i class="bi bi-${l.icon}" style="color:var(--green-700);"></i>
      </div>`).join('');
    $('#roSave').disabled = ro.busy || !roChanged();
    $('#roReset').disabled = ro.busy || !roChanged();
    const mv = (from, to) => {
      if (to < 0 || to >= ro.lessons.length || from === to) return renderReorder();
      const [x] = ro.lessons.splice(from, 1); ro.lessons.splice(to, 0, x); renderReorder();
    };
    list.querySelectorAll('[data-ro-up]').forEach(b => b.addEventListener('click', () => mv(+b.dataset.roUp, +b.dataset.roUp - 1)));
    list.querySelectorAll('[data-ro-down]').forEach(b => b.addEventListener('click', () => mv(+b.dataset.roDown, +b.dataset.roDown + 1)));
    let from = null;
    list.querySelectorAll('.bl-row').forEach(row => {
      row.addEventListener('dragstart', e => { from = +row.dataset.i; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(from)); } catch (x) {} });
      row.addEventListener('dragend', () => { row.classList.remove('dragging'); list.querySelectorAll('.drop-before').forEach(r => r.classList.remove('drop-before')); });
      row.addEventListener('dragover', e => { if (from === null) return; e.preventDefault(); list.querySelectorAll('.drop-before').forEach(r => r.classList.remove('drop-before')); row.classList.add('drop-before'); });
      row.addEventListener('drop', e => { e.preventDefault(); if (from === null) return; const to = +row.dataset.i; mv(from, from < to ? to - 1 : to); from = null; });
    });
  }

  async function saveReorder() {
    if (!ro || ro.busy || !roChanged()) return;
    ro.busy = true;
    $('#roMsg').style.display = 'none';
    const btn = $('#roSave');
    btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    renderReorder();
    try {
      const course = await PGCC_AUTH.apiFetch(ro.endpoint, {
        method: 'PUT', body: JSON.stringify({ [ro.bodyKey]: ro.lessons.map(l => l._id) })
      });
      ro.onDone?.(course);
      PGCC_UI.toast(PGCC_UI.role === 'admin' ? `${ro.noun} order saved — publish the course to show students` : `${ro.noun} order saved — waiting for admin approval`, 'bi-sort-numeric-down');
      ro.busy = false;
      closeReorder(true);
    } catch (err) {
      ro.busy = false;
      btn.innerHTML = '<i class="bi bi-check2"></i> Save order';
      $('#roMsg').textContent = err.message; $('#roMsg').style.display = 'block';
      renderReorder();
    }
  }

  function closeReorder(force) {
    if (!ro || ro.busy) return;
    if (!force && roChanged() && !confirm(`You have moved ${ro.noun.toLowerCase()}s but not saved. Close without saving?`)) return;
    $('#reorderLessonsModal').classList.remove('open');
    ro = null;
  }

  /**
   * @param {{ courseId, moduleId, moduleTitle, lessons: [{_id,title,contentType}], onDone: (updatedCourse) => void }} opts
   */
  function startReorder({ title, hint, items, endpoint, bodyKey, noun, onDone }) {
    buildReorder();
    ro = { onDone, endpoint, bodyKey, noun, lessons: items, original: items.map(x => x._id), busy: false };
    $('#roTitle').textContent = title;
    $('#roHint').innerHTML = hint;
    $('#roMsg').style.display = 'none';
    $('#roSave').innerHTML = '<i class="bi bi-check2"></i> Save order';
    renderReorder();
    $('#reorderLessonsModal').classList.add('open');
  }

  /** Reorder the lessons of one module. */
  function reorder({ courseId, moduleId, moduleTitle, lessons, onDone }) {
    startReorder({
      title: `Reorder lessons — ${moduleTitle}`,
      hint: '<i class="bi bi-arrows-move"></i> Drag the lessons (or use ↑ ↓) into the order students should take them. The top lesson comes first.',
      items: lessons.map(l => ({ _id: String(l._id), title: l.title, icon: LESSON_ICON[l.contentType] || 'file-text' })),
      endpoint: `/courses/${courseId}/modules/${moduleId}/lesson-order`, bodyKey: 'lessonIds', noun: 'Lesson', onDone
    });
  }

  /** Reorder the modules of a course. */
  function reorderModules({ courseId, modules, onDone }) {
    startReorder({
      title: 'Reorder modules',
      hint: '<i class="bi bi-arrows-move"></i> Drag the modules (or use ↑ ↓). Students open modules one after another, so the top module comes first and each one unlocks after the module above it. Each module keeps its own "opens in week" setting.',
      items: modules.map(m => ({ _id: String(m._id), title: m.title, icon: 'collection', meta: `${m.lessons.length} lesson${m.lessons.length === 1 ? '' : 's'} · opens in week ${m.unlockWeek || 1}${m.quiz?.enabled ? ' · has a quiz' : ''}` })),
      endpoint: `/courses/${courseId}/module-order`, bodyKey: 'moduleIds', noun: 'Module', onDone
    });
  }

  return { open, reorder, reorderModules, _titleFrom: titleFrom };
})();
