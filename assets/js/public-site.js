/* =========================================================
   PGCC INSTITUTE — LIVE DATA FOR THE PUBLIC PAGES
   Courses, news, photos, totals and contact details all come
   from the server. If something isn't there yet, the page says
   so (or hides the box) — it never shows sample content.

   Markup hooks:
     data-live="students"   a live figure; "—" until there is one
     data-after="%"         put after the figure
     data-school="address"  replaced by Website Settings when set
   ========================================================= */
const PGCC_SITE = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** GET from the API; one retry, because the server may be waking up. */
  async function get(path, tries = 2) {
    try {
      const res = await fetch(`${API_BASE_URL}${path}`);
      if (!res.ok) throw new Error(`Server answered ${res.status}`);
      return await res.json();
    } catch (err) {
      if (tries <= 1) throw err;
      await new Promise(r => setTimeout(r, 2500));
      return get(path, tries - 1);
    }
  }

  const note = (icon, title, text = '') => `
    <div style="grid-column:1/-1;text-align:center;padding:36px 12px;color:var(--ink-soft);">
      <i class="bi ${icon}" style="font-size:26px;color:var(--green-700);"></i>
      <p style="margin:10px 0 0;font-weight:700;">${esc(title)}</p>${text ? `<p style="margin:4px 0 0;font-size:14px;">${esc(text)}</p>` : ''}
    </div>`;

  /* Training modes: 'online', 'physical', or 'both' (taught both ways; the student picks one). */
  const modeOf = c => (c.deliveryMode === 'physical' || c.deliveryMode === 'both' ? c.deliveryMode : 'online');
  // Filter "online" or "physical" also shows the courses offered both ways; "both" shows only those.
  const modeMatches = (mode, filter) => filter === 'all' || mode === filter || (mode === 'both' && filter !== 'both');
  const modePill = mode => ({
    online: '<span class="pill pill-green" style="font-size:11px;"><i class="bi bi-laptop"></i> Online</span>',
    physical: '<span class="pill pill-amber" style="font-size:11px;"><i class="bi bi-building"></i> Physical</span>',
    both: '<span class="pill pill-sky" style="font-size:11px;white-space:nowrap;"><i class="bi bi-laptop"></i><i class="bi bi-building"></i> Online &amp; Physical</span>'
  }[mode] || '');

  // "30,000" → "₦30,000"; leave anything already written with a currency alone.
  const price = p => { const t = String(p || '').trim(); return !t ? 'Ask for fee' : /^[\d,.\s]+$/.test(t) ? `₦${t}` : t; };

  /** The published courses, or null after writing the reason into `grid`. */
  async function courses(grid) {
    grid.innerHTML = note('bi-arrow-repeat', 'Loading courses…');
    try {
      const live = await get('/courses');
      if (!live.length) { grid.innerHTML = note('bi-journal-bookmark', 'No courses are open right now', 'Please check back soon or contact the school.'); return null; }
      return live.map(c => ({
        title: c.title, cat: c.category || 'General', level: c.level || 'Beginner', price: price(c.price),
        duration: c.duration || '—', desc: c.description || '', modules: (c.modules || []).length,
        mode: modeOf(c), img: c.image ? resolveUploadUrl(c.image) : FALLBACK_IMG
      }));
    } catch (err) {
      grid.innerHTML = note('bi-wifi-off', 'Courses could not be loaded', 'Please refresh the page in a moment.');
      return null;
    }
  }

  function courseCard(c, { apply = false } = {}) {
    return `
      <div class="card course-card" data-category="${esc(c.cat)}" data-mode="${c.mode}">
        <div class="thumb"><img src="${esc(c.img)}" onerror="${ONERR}" alt="${esc(c.title)}"><span class="course-level">${esc(c.level)}</span><span class="course-price">${esc(c.price)}</span></div>
        <div class="course-body">
          <div class="flex items-center justify-between" style="gap:8px;">
            <span class="course-cat">${esc(c.cat)}</span>
            ${modePill(c.mode)}
          </div>
          <h3>${esc(c.title)}</h3>
          <p>${esc(c.desc)}</p>
          <div class="course-meta">
            <span><i class="bi bi-clock"></i> ${esc(c.duration)}</span>
            ${c.modules ? `<span><i class="bi bi-collection"></i> ${c.modules} module${c.modules === 1 ? '' : 's'}</span>` : ''}
          </div>
          ${apply ? `<a href="admission.html?course=${encodeURIComponent(c.title)}" class="btn btn-outline btn-sm btn-block" style="margin-top:16px;">Apply for this Course</a>` : ''}
        </div>
      </div>`;
  }

  /** Photos the admin uploaded, newest first, then the school's built-in photos. */
  async function gallery() {
    let live = [];
    try { live = await get('/site/gallery'); } catch (err) { /* the built-in photos still show */ }
    return [...live.map(p => ({ url: resolveUploadUrl(p.imageUrl), caption: p.caption || '' })), ...PGCC_DATA.gallery];
  }
  const galleryLink = p => `<a href="gallery.html"><img src="${esc(p.url)}" onerror="${ONERR}" alt="${esc(p.caption || 'Campus photo')}" loading="lazy"></a>`;

  /** Real ratings and comments: { any, rating, reviews }, or null if the server can't be reached. */
  async function reviews() {
    try {
      const r = await get('/reviews');
      r.reviews.forEach(x => { x.who = [x.role === 'instructor' ? 'Tutor' : 'Student', x.detail].filter(Boolean).join(' · '); });
      return r;
    } catch (err) { return null; }
  }
  // People who comment are shown by their initial, not a photo.
  const initial = (name, size, style = '') => `<span aria-hidden="true" style="width:${size}px;height:${size}px;border-radius:50%;background:var(--green-100);color:var(--green-700);display:grid;place-items:center;font-weight:800;font-size:${Math.round(size * 0.42)}px;flex-shrink:0;${style}">${esc(String(name || '?').trim().charAt(0).toUpperCase())}</span>`;
  const reviewCard = t => `
    <div class="testi-card">
      <div class="stars" aria-label="${t.rating} out of 5">${[1, 2, 3, 4, 5].map(n => `<i class="bi bi-star${n <= t.rating ? '-fill' : ''}"></i>`).join('')}</div>
      <p class="quote" style="overflow-wrap:anywhere;">"${esc(t.comment)}"</p>
      <div class="testi-person">${t.avatar ? `<img src="${esc(t.avatar)}" onerror="${ONERR}" alt="">` : initial(t.name, 42)}<div><b>${esc(t.name)}</b><span>${esc(t.who)}</span></div></div>
    </div>`;

  function fillStats(stats) {
    document.querySelectorAll('[data-live]').forEach(el => {
      const n = stats[el.dataset.live];
      el.textContent = typeof n === 'number' ? n.toLocaleString() + (el.dataset.after || '') : '—';
    });
  }
  function fillSchool(school) {
    Object.entries(school).forEach(([key, value]) => {
      if (value) document.querySelectorAll(`[data-school="${key}"]`).forEach(el => { el.textContent = value; });
    });
    if (school.email) document.querySelectorAll('[data-school-mail]').forEach(a => { a.href = `mailto:${school.email}`; });
    if (school.phone) {
      const links = school.phone.split(/[,;·/|]+/).map(p => p.trim()).filter(Boolean)
        .map(p => `<a href="tel:${esc(p.replace(/[^\d+]/g, ''))}"><i class="bi bi-telephone"></i> ${esc(p)}</a>`).join('');
      document.querySelectorAll('[data-school-phones]').forEach(el => { el.innerHTML = links; });
    }
    const map = document.querySelector('#schoolMap');
    if (map && school.address) map.src = `https://www.google.com/maps?q=${encodeURIComponent(school.address)}&output=embed`;
  }

  function wireSubscribe() {
    const form = document.querySelector('#subscribeForm');
    form?.addEventListener('submit', async e => {
      e.preventDefault();
      const status = document.querySelector('#subscribeStatus');
      const show = t => { status.textContent = t; status.style.display = 'block'; };
      const email = form.elements.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return show('Please enter a valid email address.');
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const res = await fetch(`${API_BASE_URL}/site/subscribe`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, website: form.elements.website.value })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Could not subscribe. Please try again.');
        form.reset();
        show('Thank you — you are on the list.');
      } catch (err) {
        show(err instanceof TypeError ? 'Could not reach the server. Please try again in a moment.' : err.message);
      }
      btn.disabled = false;
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    wireSubscribe();
    get('/site').then(site => { fillStats(site.stats); fillSchool(site.school); })
      .catch(() => { /* figures stay as —; contact details keep the page's own text */ });
  });

  return { get, esc, note, courses, courseCard, modeOf, modeMatches, gallery, galleryLink, reviews, reviewCard, initial };
})();
