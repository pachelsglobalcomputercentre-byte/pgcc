/* =========================================================
   PGCC INSTITUTE — CODE PRACTICE EDITOR (coding courses)
   PGCC_PRACTICE.mount(host, opts): an HTML / CSS / JavaScript editor with a
   live result, for lessons where the tutor turned practice on.
   PGCC_PRACTICE.lessonFields(host): the "practice editor" part of the lesson
   form (task + starter code) for the admin and tutor pages.

   Safety: the student's code runs only inside a sandboxed frame with no
   access to this site (no login token, no cookies, no page). Its console
   output comes back by postMessage and is shown as plain text.
   ========================================================= */
const PGCC_PRACTICE = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LANGS = [['html', 'HTML'], ['css', 'CSS'], ['js', 'JavaScript']];
  const SERVER_SAVE_EVERY = 20000; // ms: at most one save to the school's server every 20 s while typing

  /* ---------- Code boxes: Tab indents, Enter keeps the indent ---------- */
  function codeKeys(e) {
    const t = e.target;
    if (e.key === 'Escape') { e.stopPropagation(); t.blur(); return; } // don't close the lesson by accident
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en, value: v } = t;
      if (e.shiftKey) { // remove up to 2 spaces before the cursor's line
        const ls = v.lastIndexOf('\n', s - 1) + 1, n = v.slice(ls, ls + 2).match(/^ {0,2}/)[0].length;
        if (n) { t.setRangeText('', ls, ls + n, 'preserve'); t.selectionStart = t.selectionEnd = Math.max(ls, s - n); }
      } else {
        t.setRangeText('  ', s, en, 'end');
      }
      t.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      const { selectionStart: s, value: v } = t;
      const indent = v.slice(v.lastIndexOf('\n', s - 1) + 1, s).match(/^[ \t]*/)[0];
      if (!indent) return;
      e.preventDefault();
      t.setRangeText('\n' + indent, s, t.selectionEnd, 'end');
      t.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  const codeBox = (attrs, value = '') =>
    `<textarea ${attrs} spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off">${esc(value)}</textarea>`;

  /* ---------- The page that runs in the result frame ---------- */
  const HOOK = `(function(){var id=__RUN__,jsLine=__LINE__;
function fmt(v){if(typeof v==='string')return v;if(v instanceof Error)return v.name+': '+v.message;if(typeof v==='function')return 'function '+(v.name||'')+'()';try{var s=JSON.stringify(v);return s===undefined?String(v):s}catch(e){return String(v)}}
function send(l,a){try{parent.postMessage({pgccPractice:id,level:l,text:Array.prototype.map.call(a,fmt).join(' ')},'*')}catch(e){}}
['log','info','warn','error'].forEach(function(l){var o=console[l];console[l]=function(){send(l,arguments);if(o)o.apply(console,arguments)}});
window.addEventListener('error',function(e){var ln=e.lineno&&e.lineno>=jsLine?' (JavaScript line '+(e.lineno-jsLine+1)+')':'';send('error',[(e.message||'Error')+ln])});
window.addEventListener('unhandledrejection',function(e){send('error',['Uncaught (in promise): '+fmt(e.reason)])});})();`;

  /** The full page for the result frame. runId tags its console messages. */
  function buildDoc({ html = '', css = '', js = '' }, runId = 0) {
    const close = (s, tag) => String(s).replace(new RegExp('</(' + tag + ')', 'gi'), '<\\/$1');
    const head = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
      + `<script>${HOOK}<\/script><style>${close(css, 'style')}</style></head><body>${html}\n<script>\n`;
    const jsLine = head.split('\n').length; // line of the student's first JavaScript line
    return head.replace('__RUN__', String(runId)).replace('__LINE__', String(jsLine)) + close(js, 'script') + `\n<\/script></body></html>`;
  }

  /**
   * Mounts the editor.
   * opts: { starter: { instructions, html, css, js }, storageKey,
   *         load(): Promise<saved|null>, save(code): Promise, reset(): Promise }
   * Returns { flush(), destroy(), run(), get() }.
   */
  function mount(host, opts) {
    const starter = { html: '', css: '', js: '', instructions: '', ...(opts.starter || {}) };
    host.innerHTML = `
      <div class="cp-wrap">
        ${starter.instructions ? `<div class="cp-task"><i class="bi bi-lightbulb"></i><div><b>Your task</b><p>${esc(starter.instructions).replace(/\n/g, '<br>')}</p></div></div>` : ''}
        <div class="cp-main">
          <section class="cp-editor" aria-label="Your code">
            <div class="cp-bar">
              <div class="cp-tabs" role="tablist">${LANGS.map(([k, label], i) => `<button type="button" role="tab" class="cp-tab${i ? '' : ' on'}" data-cp-tab="${k}" aria-selected="${!i}">${label}</button>`).join('')}</div>
              <span class="cp-status" aria-live="polite"></span>
            </div>
            ${LANGS.map(([k, label], i) => codeBox(`class="cp-code" data-cp-code="${k}" aria-label="${label} code"${i ? ' hidden' : ''}`)).join('')}
            <div class="cp-actions">
              <button type="button" class="btn btn-primary btn-sm" data-cp-run><i class="bi bi-play-fill"></i> Run</button>
              <button type="button" class="btn btn-outline btn-sm" data-cp-reset title="Go back to the starter code"><i class="bi bi-arrow-counterclockwise"></i> Start again</button>
              <span class="cp-hint">HTML and CSS update as you type. Press Run for JavaScript.</span>
            </div>
          </section>
          <section class="cp-output" aria-label="Result">
            <div class="cp-bar"><b class="cp-label"><i class="bi bi-display"></i> Result</b></div>
            <iframe class="cp-frame" title="Result of your code" sandbox="allow-scripts allow-modals allow-forms"></iframe>
            <div class="cp-console-head"><b class="cp-label"><i class="bi bi-terminal"></i> Console</b><button type="button" class="cp-link" data-cp-clear>Clear</button></div>
            <div class="cp-console" role="log" aria-label="Console output"></div>
          </section>
        </div>
      </div>`;
    const $ = s => host.querySelector(s);
    const boxes = Object.fromEntries(LANGS.map(([k]) => [k, $(`[data-cp-code="${k}"]`)]));
    const frame = $('.cp-frame'), consoleEl = $('.cp-console'), statusEl = $('.cp-status');
    const get = () => ({ html: boxes.html.value, css: boxes.css.value, js: boxes.js.value });
    const set = c => LANGS.forEach(([k]) => { boxes[k].value = c[k] || ''; });

    let runId = 0, lastRunJs = '', dirty = false, saving = null, saveTimer = null, autoTimer = null, localTimer = null, lastServerSave = 0, alive = true;
    const status = (text, kind = '') => { statusEl.textContent = text; statusEl.className = 'cp-status ' + kind; };
    const note = (text, level = 'info') => {
      const line = document.createElement('div');
      line.className = 'cp-line cp-' + level;
      line.textContent = text;
      consoleEl.appendChild(line);
      while (consoleEl.children.length > 200) consoleEl.firstChild.remove();
      consoleEl.scrollTop = consoleEl.scrollHeight;
    };

    function run(withCurrentJs = true) {
      if (withCurrentJs) lastRunJs = boxes.js.value;
      runId++;
      consoleEl.innerHTML = '';
      frame.srcdoc = buildDoc({ ...get(), js: lastRunJs }, runId);
      if (!withCurrentJs && boxes.js.value.trim() && boxes.js.value !== lastRunJs) note('Press Run to run your latest JavaScript.', 'muted');
    }
    function onMessage(e) {
      if (e.source !== frame.contentWindow || !e.data || e.data.pgccPractice !== runId) return;
      note(String(e.data.text ?? ''), ['error', 'warn'].includes(e.data.level) ? e.data.level : 'log');
    }
    window.addEventListener('message', onMessage);

    /* ----- Saving: on this device straight away, on the school's server now and then ----- */
    const readLocal = () => { try { return JSON.parse(localStorage.getItem(opts.storageKey) || 'null'); } catch (err) { return null; } };
    const writeLocal = () => { try { localStorage.setItem(opts.storageKey, JSON.stringify({ ...get(), t: Date.now() })); } catch (err) { /* storage full or blocked */ } };
    const clearLocal = () => { try { localStorage.removeItem(opts.storageKey); } catch (err) { /* ignore */ } };

    async function saveNow() {
      clearTimeout(saveTimer); saveTimer = null;
      if (!dirty) return;
      if (saving) { await saving.catch(() => {}); if (!dirty) return; }
      const code = get();
      dirty = false;
      status('Saving…');
      saving = Promise.resolve(opts.save(code));
      try {
        await saving;
        lastServerSave = Date.now();
        if (!dirty) { status('Saved', 'ok'); clearLocal(); }
      } catch (err) {
        dirty = true;
        status('Not saved yet — kept on this device', 'warn');
        if (alive) saveTimer = setTimeout(saveNow, SERVER_SAVE_EVERY);
      } finally { saving = null; }
    }
    function scheduleSave() {
      if (saveTimer) return;
      saveTimer = setTimeout(saveNow, Math.max(1000, SERVER_SAVE_EVERY - (Date.now() - lastServerSave)));
    }
    function changed(e) {
      dirty = true;
      status('Unsaved changes');
      clearTimeout(localTimer); localTimer = setTimeout(writeLocal, 400);
      scheduleSave();
      if (e.target !== boxes.js) { clearTimeout(autoTimer); autoTimer = setTimeout(() => run(false), 700); }
    }

    LANGS.forEach(([k]) => {
      boxes[k].addEventListener('keydown', codeKeys);
      boxes[k].addEventListener('input', changed);
    });
    host.querySelectorAll('[data-cp-tab]').forEach(tab => tab.addEventListener('click', () => {
      host.querySelectorAll('[data-cp-tab]').forEach(t => { const on = t === tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
      LANGS.forEach(([k]) => { boxes[k].hidden = k !== tab.dataset.cpTab; });
      boxes[tab.dataset.cpTab].focus({ preventScroll: true });
    }));
    $('[data-cp-run]').addEventListener('click', () => {
      run(true);
      if (dirty && Date.now() - lastServerSave > 15000) saveNow();
    });
    $('[data-cp-clear]').addEventListener('click', () => { consoleEl.innerHTML = ''; });
    $('[data-cp-reset]').addEventListener('click', async () => {
      if (!confirm('Start again from the starter code?\n\nYour code for this lesson will be replaced.')) return;
      clearTimeout(saveTimer); saveTimer = null; dirty = false;
      try { await opts.reset(); } catch (err) { status('Could not reset — try again', 'warn'); return; }
      clearLocal();
      set(starter);
      run(true);
      status('Back to the starter code', 'ok');
    });
    const onHide = () => { if (document.visibilityState === 'hidden') saveNow(); };
    document.addEventListener('visibilitychange', onHide);

    /* ----- Start: the student's saved code (or a newer copy on this device), else the starter ----- */
    set(starter);
    status('Loading your code…');
    Promise.resolve(opts.load ? opts.load() : null).catch(() => null).then(saved => {
      if (!alive) return;
      const local = readLocal();
      const savedAt = saved?.updatedAt ? new Date(saved.updatedAt).getTime() : 0;
      let code = saved || starter, from = saved ? 'Saved' : '';
      if (local && local.t > savedAt) { code = local; dirty = true; from = 'Restored from this device'; scheduleSave(); }
      set(code);
      // Saved JavaScript runs only when the student presses Run (in case it
      // was the code that made the page hang); the tutor's starter runs at once.
      lastRunJs = code.js === starter.js ? code.js : '';
      run(false);
      status(from, from ? 'ok' : '');
    });

    return {
      run, get,
      flush: saveNow,
      destroy() {
        if (!alive) return;
        clearTimeout(autoTimer); clearTimeout(localTimer);
        if (dirty) writeLocal(); // kept on this device until the save below gets through
        const pending = dirty ? saveNow() : null;
        alive = false;
        window.removeEventListener('message', onMessage);
        document.removeEventListener('visibilitychange', onHide);
        frame.srcdoc = '';
        return pending;
      }
    };
  }

  /* ---------- Lesson form fields (admin + tutor) ---------- */
  function lessonFields(host) {
    host.innerHTML = `
      <div class="cp-fields">
        <label class="cp-check"><input type="checkbox" data-cpf="enabled"> <span><b>Practice editor</b> — students write HTML, CSS and JavaScript for this lesson and see the result straight away</span></label>
        <div data-cpf="more" hidden>
          <div class="form-field"><label>Task for the student</label><textarea class="form-control" data-cpf="instructions" rows="3" maxlength="5000" placeholder="e.g. Make the heading green and add a button that says Hello"></textarea></div>
          ${LANGS.map(([k, label]) => `<div class="form-field"><label>Starter ${label} <span class="muted" style="font-weight:400;">(optional)</span></label>${codeBox(`class="form-control cp-code-input" data-cpf="${k}" rows="${k === 'html' ? 6 : 4}"`)}</div>`).join('')}
          <p class="hint">Each student starts from this code, saves their own copy, and can go back to it with "Start again". Changing it later doesn't touch code students have already saved.</p>
        </div>
      </div>`;
    const f = k => host.querySelector(`[data-cpf="${k}"]`);
    const toggle = () => { f('more').hidden = !f('enabled').checked; };
    f('enabled').addEventListener('change', toggle);
    LANGS.forEach(([k]) => f(k).addEventListener('keydown', codeKeys));
    return {
      set(p = {}) {
        f('enabled').checked = !!p.enabled;
        f('instructions').value = p.instructions || '';
        LANGS.forEach(([k]) => { f(k).value = p[k] || ''; });
        toggle();
      },
      /** Adds the practice fields to a lesson FormData. */
      appendTo(fd) {
        fd.append('practiceEnabled', f('enabled').checked ? 'true' : 'false');
        fd.append('practiceInstructions', f('instructions').value);
        LANGS.forEach(([k]) => fd.append({ html: 'practiceHtml', css: 'practiceCss', js: 'practiceJs' }[k], f(k).value));
      },
      show(on) { host.hidden = !on; }
    };
  }

  return { mount, lessonFields, buildDoc };
})();
