/* =========================================================
   PGCC INSTITUTE — CAREERS & IT PLACEMENT (home page)
   Lists open positions (added by admin), and submits the
   application form with passport, CV and application letter
   to the backend, which saves it and emails the school.

   Sharing: every opening has its own link, index.html#job-<id>.
   Opening that link scrolls to the opening and highlights it;
   index.html#careers opens the whole section.
   ========================================================= */
document.addEventListener('DOMContentLoaded', () => {
  const grid = document.querySelector('#careersGrid');
  if (!grid) return;

  const formWrap = document.querySelector('#careersFormWrap');
  const form = document.querySelector('#careersForm');
  const posSelect = document.querySelector('#cPosition');
  const posHint = document.querySelector('#cPositionHint');
  const jobFields = document.querySelector('#cJobFields');
  const itFields = document.querySelector('#cItFields');
  const status = document.querySelector('#careersFormStatus');
  const submitBtn = document.querySelector('#careersSubmitBtn');
  const success = document.querySelector('#careersSuccess');

  let positions = [];
  let filter = 'all';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const typeLabel = t => t === 'it' ? 'IT / SIWES' : 'Job';
  const SHORT = 220;
  const pageUrl = hash => `${location.origin}${location.pathname}#${hash}`;
  const jobUrl = p => pageUrl(`job-${p._id}`);
  function shareJob(p) {
    PGCC_SHARE.open({
      title: `${p.title} — PGCC Institute`,
      text: `${p.type === 'it' ? 'IT / SIWES placement' : 'Job opening'} at PGCC Institute, Benin City: ${p.title}${p.deadline ? ` (closes ${fmtDate(p.deadline)})` : ''}. See the details and apply here:`,
      url: jobUrl(p)
    });
  }
  document.querySelector('#shareCareersBtn')?.addEventListener('click', () => PGCC_SHARE.open({
    title: 'Careers & IT placement — PGCC Institute',
    text: 'Job openings and IT / SIWES placements at PGCC Institute, Benin City. See them and apply here:',
    url: pageUrl('careers')
  }));

  // State of origin dropdown (list lives in site-config.js)
  const stateSel = document.querySelector('#cState');
  if (stateSel) {
    const states = typeof NIGERIA_STATES !== 'undefined' ? NIGERIA_STATES : [];
    stateSel.innerHTML = '<option value="">Select state</option>' + states.map(s => `<option>${esc(s)}</option>`).join('') + '<option>Not Nigerian</option>';
  }

  /* ---------- Positions ---------- */
  async function loadPositions() {
    try {
      if (typeof API_BASE_URL === 'undefined') throw new Error('no API');
      const res = await fetch(`${API_BASE_URL}/careers/positions`);
      if (!res.ok) throw new Error('bad response');
      positions = await res.json();
      renderPositions();
      openFromLink();
    } catch (err) {
      console.warn('Could not load positions:', err.message);
      grid.innerHTML = emptyHTML('bi-wifi-off', 'Could not load open positions', 'Please refresh the page in a moment.');
    }
  }

  function emptyHTML(icon, title, text) {
    return `<div style="grid-column:1/-1;text-align:center;padding:36px 16px;border:1.5px dashed var(--line);border-radius:var(--r-lg);">
      <i class="bi ${icon}" style="font-size:30px;color:var(--green-700);"></i>
      <h3 style="font-size:18px;margin:10px 0 6px;">${title}</h3>
      <p class="muted" style="margin:0;font-size:14px;">${text}</p></div>`;
  }

  function renderPositions() {
    const list = positions.filter(p => filter === 'all' || p.type === filter);
    if (!list.length) {
      const what = filter === 'it' ? 'IT / SIWES placements' : filter === 'job' ? 'job openings' : 'open positions';
      grid.innerHTML = emptyHTML('bi-briefcase', `No ${what} right now`, 'New openings are posted here — please check back soon, or <a href="contact.html" style="color:var(--green-700);font-weight:700;">contact us</a>.');
      return;
    }
    grid.innerHTML = list.map(p => `
      <div class="feature" id="job-${p._id}" style="display:flex;flex-direction:column;">
        <div class="flex gap-8" style="flex-wrap:wrap;margin-bottom:12px;">
          <span class="pill ${p.type === 'it' ? 'pill-sky' : 'pill-green'}"><i class="bi bi-${p.type === 'it' ? 'mortarboard' : 'briefcase'}"></i> ${typeLabel(p.type)}</span>
          ${p.employmentType ? `<span class="pill pill-outline">${esc(p.employmentType)}</span>` : ''}
        </div>
        <h3>${esc(p.title)}</h3>
        <p class="muted" style="font-size:13px;margin-bottom:10px;">
          ${p.department ? `<i class="bi bi-diagram-3"></i> ${esc(p.department)} &nbsp;` : ''}
          ${p.location ? `<i class="bi bi-geo-alt"></i> ${esc(p.location)}` : ''}
        </p>
        ${p.description ? `<p style="font-size:14px;white-space:pre-line;" data-desc>${esc(p.description.length > SHORT ? p.description.slice(0, SHORT) + '…' : p.description)}</p>${p.description.length > SHORT ? `<button type="button" data-more="${p._id}" style="align-self:flex-start;background:none;border:0;padding:0;margin:-6px 0 12px;color:var(--green-700);font-weight:700;font-size:13.5px;cursor:pointer;">Read more</button>` : ''}` : ''}
        ${p.requirements ? `<details style="font-size:13.5px;margin-bottom:10px;"><summary style="cursor:pointer;font-weight:700;color:var(--green-700);">Requirements</summary><p style="white-space:pre-line;margin:8px 0 0;font-size:13.5px;">${esc(p.requirements)}</p></details>` : ''}
        <div style="margin-top:auto;padding-top:14px;border-top:1px dashed var(--line);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="muted" style="font-size:12.5px;">${p.deadline ? `<i class="bi bi-calendar-event"></i> Closes ${fmtDate(p.deadline)}` : 'Open until filled'}</span>
          <span style="display:flex;gap:8px;">
            <button type="button" class="btn btn-outline btn-sm" data-share-job="${p._id}" title="Share this opening"><i class="bi bi-share"></i> Share</button>
            <button type="button" class="btn btn-primary btn-sm" data-apply="${p._id}">Apply <i class="bi bi-arrow-right"></i></button>
          </span>
        </div>
      </div>`).join('');
    grid.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', () => openForm(b.dataset.apply)));
    grid.querySelectorAll('[data-share-job]').forEach(b => b.addEventListener('click', () => shareJob(positions.find(p => p._id === b.dataset.shareJob))));
    grid.querySelectorAll('[data-more]').forEach(b => b.addEventListener('click', () => expand(b.dataset.more)));
  }

  /** Show an opening's full description and its requirements. */
  function expand(id) {
    const p = positions.find(x => x._id === id), card = document.getElementById(`job-${id}`);
    if (!p || !card) return;
    const desc = card.querySelector('[data-desc]');
    if (desc) desc.textContent = p.description;
    card.querySelector('[data-more]')?.remove();
    const req = card.querySelector('details');
    if (req) req.open = true;
  }

  /** Arrived from a shared link (#job-<id>): show that opening, or say it has closed. */
  function openFromLink() {
    const m = location.hash.match(/^#job-([a-f0-9]{24})$/i);
    if (!m) return;
    if (filter !== 'all') document.querySelector('[data-careers-filter="all"]')?.click();
    const card = document.getElementById(`job-${m[1]}`);
    if (card) {
      expand(m[1]);
      grid.querySelectorAll('.job-highlight').forEach(c => c.classList.remove('job-highlight'));
      card.classList.add('job-highlight');
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      grid.insertAdjacentHTML('afterbegin', '<p class="careers-notice" role="status"><i class="bi bi-info-circle"></i> The opening in that link has closed or is no longer available. Here are the current openings.</p>');
      document.querySelector('#careers').scrollIntoView({ behavior: 'smooth' });
    }
  }
  window.addEventListener('hashchange', () => { if (positions.length) openFromLink(); });

  document.querySelectorAll('[data-careers-filter]').forEach(chip => chip.addEventListener('click', () => {
    document.querySelectorAll('[data-careers-filter]').forEach(c => c.classList.toggle('active', c === chip));
    filter = chip.dataset.careersFilter;
    renderPositions();
  }));

  /* ---------- Form ---------- */
  function fillPositionSelect(selectedId) {
    const group = (type, label) => {
      const items = positions.filter(p => p.type === type);
      return items.length ? `<optgroup label="${label}">${items.map(p => `<option value="${p._id}">${esc(p.title)}</option>`).join('')}</optgroup>` : '';
    };
    posSelect.innerHTML = '<option value="">Select a position</option>' + group('job', 'Jobs') + group('it', 'IT / SIWES placements');
    posSelect.value = selectedId || '';
    onPositionChange();
  }

  function selectedPosition() { return positions.find(p => p._id === posSelect.value); }

  function onPositionChange() {
    const p = selectedPosition();
    const isIt = p?.type === 'it';
    itFields.style.display = isIt ? '' : 'none';
    jobFields.style.display = isIt ? 'none' : '';
    // Only the visible group's fields are required.
    ['cInst', 'cCourse', 'cLevel', 'cDuration'].forEach(id => { document.getElementById(id).required = isIt; });
    document.getElementById('cQual').required = !!p && !isIt;
    posHint.textContent = p ? `${typeLabel(p.type)}${p.deadline ? ' · closes ' + fmtDate(p.deadline) : ''}` : '';
  }
  posSelect.addEventListener('change', onPositionChange);

  function openForm(positionId) {
    form.style.display = '';
    success.style.display = 'none';
    status.style.display = 'none';
    fillPositionSelect(positionId);
    formWrap.style.display = '';
    formWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => document.querySelector('#cName').focus({ preventScroll: true }), 500);
  }
  document.querySelector('#careersCancelBtn').addEventListener('click', () => {
    formWrap.style.display = 'none';
    document.querySelector('#careers').scrollIntoView({ behavior: 'smooth' });
  });
  document.querySelector('#careersAnotherBtn').addEventListener('click', () => {
    form.reset();
    openForm('');
  });

  function show(text, ok) {
    status.textContent = text;
    status.style.display = 'block';
    status.style.background = ok ? '#e7f5ec' : '#fdecea';
    status.style.color = ok ? '#1f7a45' : '#b3261e';
    status.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // Instant file checks, so people don't wait for a slow upload to fail.
  const DOC_EXT = /\.(pdf|doc|docx)$/i;
  const rules = {
    cPassport: { ok: f => /^image\/(jpeg|png)$/.test(f.type), max: 2, what: 'a JPG or PNG image' },
    cCv: { ok: f => DOC_EXT.test(f.name), max: 5, what: 'a PDF or Word document' },
    cLetter: { ok: f => DOC_EXT.test(f.name), max: 5, what: 'a PDF or Word document' }
  };
  function checkFile(id) {
    const input = document.getElementById(id);
    const hint = document.getElementById(id + 'Hint');
    const f = input.files[0];
    if (!f) { hint.textContent = ''; return null; }
    const r = rules[id];
    let msg = '';
    if (!r.ok(f)) msg = `Must be ${r.what}.`;
    else if (f.size > r.max * 1024 * 1024) msg = `Too large (${(f.size / 1024 / 1024).toFixed(1)}MB) — max ${r.max}MB.`;
    hint.textContent = msg || `✓ ${f.name}`;
    hint.style.color = msg ? '#b3261e' : '';
    return msg || null;
  }
  Object.keys(rules).forEach(id => document.getElementById(id).addEventListener('change', () => checkFile(id)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    status.style.display = 'none';

    const p = selectedPosition();
    if (!p) return show('Please choose the position you are applying for.', false);
    if (!form.checkValidity()) { form.reportValidity(); return show('Please fill in every required field (marked *).', false); }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.value.trim())) return show('Please enter a valid email address.', false);
    for (const id of Object.keys(rules)) {
      const problem = checkFile(id);
      if (problem) return show(`${document.querySelector(`label[for="${id}"]`).firstChild.textContent.replace('*', '').trim()}: ${problem}`, false);
    }
    if (!form.passport.files[0]) return show('Please attach your passport photograph.', false);
    if (!form.cv.files[0]) return show('Please attach your CV.', false);
    if (!form.letter.files[0] && form.letterText.value.trim().length < 30) return show('Please attach your application letter, or type it in the box (at least a few sentences).', false);
    if (!document.querySelector('#cConsent').checked) return show('Please tick the box to confirm your information is correct.', false);

    const fd = new FormData(form);
    // Drop the fields that belong to the other applicant type.
    (p.type === 'it' ? ['qualification', 'yearsExperience'] : ['institution', 'courseOfStudy', 'level', 'itDuration', 'startDate']).forEach(k => fd.delete(k));
    if (!form.letter.files[0]) fd.delete('letter');

    const original = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Uploading documents…';
    try {
      const res = await fetch(`${API_BASE_URL}/careers/apply`, { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Your application could not be submitted.');
      document.querySelector('#careersSuccessText').innerHTML =
        `Thank you, <b>${esc(form.firstName.value.trim())}</b>. Your application for <b>${esc(p.title)}</b> and your documents have been received. A confirmation has been sent to <b>${esc(form.email.value.trim())}</b>, and we will contact you if you are shortlisted.`;
      form.reset();
      Object.keys(rules).forEach(id => { document.getElementById(id + 'Hint').textContent = ''; });
      form.style.display = 'none';
      success.style.display = '';
      formWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      show(err instanceof TypeError
        ? 'Could not reach the server, so your application was NOT submitted. Please check your connection and try again.'
        : err.message, false);
    }
    submitBtn.disabled = false;
    submitBtn.innerHTML = original;
  });

  loadPositions();
});
