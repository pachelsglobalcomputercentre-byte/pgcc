/* =========================================================
   PGCC INSTITUTE — "RATE THE SCHOOL"
   Shared by the student and tutor portals. Fills #rateSchoolHost.
   ========================================================= */
document.addEventListener('DOMContentLoaded', async () => {
  const host = document.querySelector('#rateSchoolHost');
  if (!host) return;
  // Pick this portal's session first: without it the request has no login and
  // the visitor would be sent to the login page (this may run before the dashboard script).
  PGCC_AUTH.requireRole(document.body.dataset.role);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  let mine = null, rating = 0;

  function render() {
    rating = mine?.rating || 0;
    host.innerHTML = `
      <div class="panel" style="max-width:680px;">
        ${mine ? `<p class="pill ${mine.hidden ? 'pill-amber' : 'pill-green'}" style="margin-bottom:16px;">${mine.hidden ? 'The school has hidden your comment from the website' : 'Your comment is on the school website'}</p>` : ''}
        <form id="rateForm" novalidate>
          <div class="form-field"><label>Your rating *</label>
            <div class="flex items-center gap-8" role="radiogroup" aria-label="Your rating">
              ${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" role="radio" aria-label="${n} star${n === 1 ? '' : 's'} — ${WORDS[n]}" style="background:none;border:none;padding:4px;cursor:pointer;font-size:30px;line-height:1;color:var(--amber);"></button>`).join('')}
              <span class="muted" id="rateWord"></span>
            </div>
          </div>
          <div class="form-field"><label for="rateComment">Your comment *</label>
            <textarea class="form-control" id="rateComment" maxlength="600" style="min-height:130px;" placeholder="What has your experience at PGCC Institute been like?">${esc(mine?.comment || '')}</textarea>
            <p class="hint"><span id="rateLeft"></span> characters left</p>
          </div>
          <p class="hint" style="margin-bottom:16px;"><i class="bi bi-info-circle"></i> By posting, you agree that your name, ${document.body.dataset.role === 'student' ? 'course' : 'department or courses'}, stars and comment are shown publicly on the school website. You can change or remove them here any time.</p>
          <div id="rateMsg" class="pill pill-coral" style="display:none;width:100%;box-sizing:border-box;padding:12px 16px;margin-bottom:16px;"></div>
          <div class="flex gap-8"><button type="submit" class="btn btn-primary"><i class="bi bi-send"></i> ${mine ? 'Save Changes' : 'Post Comment'}</button>
          ${mine ? '<button type="button" class="btn btn-outline" id="rateRemove"><i class="bi bi-trash3"></i> Remove</button>' : ''}</div>
        </form>
      </div>`;
    const box = host.querySelector('#rateComment');
    const paint = () => {
      host.querySelectorAll('[data-star]').forEach(b => {
        const n = Number(b.dataset.star);
        b.innerHTML = `<i class="bi bi-star${n <= rating ? '-fill' : ''}"></i>`;
        b.setAttribute('aria-checked', String(n === rating));
      });
      host.querySelector('#rateWord').textContent = WORDS[rating];
      host.querySelector('#rateLeft').textContent = 600 - box.value.length;
    };
    host.querySelectorAll('[data-star]').forEach(b => b.addEventListener('click', () => { rating = Number(b.dataset.star); paint(); }));
    box.addEventListener('input', paint);
    paint();

    host.querySelector('#rateForm').addEventListener('submit', async e => {
      e.preventDefault();
      const msg = host.querySelector('#rateMsg');
      const show = t => { msg.textContent = t; msg.style.display = 'block'; };
      msg.style.display = 'none';
      if (!rating) return show('Choose from 1 to 5 stars.');
      if (box.value.trim().length < 10) return show('Please write a little more (at least 10 characters).');
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        mine = await PGCC_AUTH.apiFetch('/reviews/mine', { method: 'PUT', body: JSON.stringify({ rating, comment: box.value }) });
        PGCC_UI.toast(mine.hidden ? 'Saved' : 'Thank you — your comment is on the school website', 'bi-star-fill');
        render();
      } catch (err) { show(err.message); btn.disabled = false; }
    });
    host.querySelector('#rateRemove')?.addEventListener('click', async () => {
      if (!confirm('Remove your rating and comment?')) return;
      try { await PGCC_AUTH.apiFetch('/reviews/mine', { method: 'DELETE' }); mine = null; PGCC_UI.toast('Your comment was removed', 'bi-trash3'); render(); }
      catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
    });
  }

  host.innerHTML = '<p class="muted">Loading…</p>';
  try { mine = await PGCC_AUTH.apiFetch('/reviews/mine'); render(); }
  catch (err) { host.innerHTML = `<p class="muted">Could not load: ${esc(err.message)}</p>`; }
});
