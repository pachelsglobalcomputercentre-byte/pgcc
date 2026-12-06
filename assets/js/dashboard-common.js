/* =========================================================
   PGCC INSTITUTE — DASHBOARD SHELL (shared by all 3 portals)
   ========================================================= */

const PGCC_UI = {

  /* ---------- Boot ---------- */
  init(role) {
    PGCC_AUTH.requireRole(role);
    this.role = role;
    // Start from the real login (never demo data); the server profile below fills in the rest.
    const session = PGCC_AUTH.session();
    this.user = {
      name: session?.name || '',
      avatar: session?.profileImage ? resolveUploadUrl(session.profileImage) : FALLBACK_IMG,
      dept: this.roleLabel(role),
      id: session?.email || ''
    };
    this.wireSidebar();
    this.wireSectionNav();
    this.wireTopbar();
    this.fillUser();
    this.wireLogout();
    this.wireModals();
    this.animateVinesOnLoad();
    this.refreshProfileFromServer();
  },

  /* Fetches the real, current profile (name + photo) from the server and
     refreshes the sidebar/topbar/profile page with it. This is the piece
     that was missing before — without it, a saved profile photo had
     nowhere to actually get displayed back, ever, even though it did save. */
  async refreshProfileFromServer() {
    try {
      const me = await PGCC_AUTH.apiFetch('/auth/me');
      this.user.name = me.name;
      this.user.avatar = me.profileImage ? resolveUploadUrl(me.profileImage) : FALLBACK_IMG;
      this.user.id = me.email || this.user.id;
      // Tutors show the department the admin assigned; others keep their role label
      // (the student portal replaces it with the student's course).
      if (this.role === 'instructor') this.user.dept = me.department || 'Tutor';
      const s = PGCC_AUTH.session();
      if (s) {
        s.name = me.name;
        s.profileImage = me.profileImage || '';
        localStorage.setItem(PGCC_AUTH.activeKey, JSON.stringify(s));
      }
      this.fillUser();
      document.dispatchEvent(new CustomEvent('pgcc:profile-loaded', { detail: me }));
    } catch (err) {
      console.warn('Could not refresh profile from server:', err.message);
    }
  },

  roleLabel(role) {
    return { student: 'Student', instructor: 'Tutor', admin: 'Administrator' }[role] || '';
  },

  /* ---------- Image lightbox (click any photo to view it full-size) ---------- */
  openImageLightbox(src) {
    let overlay = document.querySelector('#pgccImageLightbox');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'pgccImageLightbox';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,29,0.92);z-index:2000;display:flex;align-items:center;justify-content:center;padding:30px;cursor:zoom-out;';
      overlay.innerHTML = `<img style="max-width:90vw;max-height:90vh;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,0.5);" alt=""><button style="position:absolute;top:20px;right:24px;background:rgba(255,255,255,0.15);border:none;color:#fff;width:44px;height:44px;border-radius:50%;font-size:20px;cursor:pointer;">&times;</button>`;
      overlay.addEventListener('click', () => overlay.remove());
      document.body.appendChild(overlay);
    }
    overlay.querySelector('img').src = src;
  },

  /* ---------- Sidebar open/collapse ---------- */
  wireSidebar() {
    const shell = document.querySelector('.dash-shell');
    const mobileBtn = document.querySelector('.sidebar-toggle-mobile');
    const collapseBtn = document.querySelector('.sidebar-collapse-btn');
    const overlay = document.querySelector('.sidebar-overlay');

    mobileBtn?.addEventListener('click', () => {
      shell.classList.add('mobile-open');
      overlay?.classList.add('show');
    });
    overlay?.addEventListener('click', () => {
      shell.classList.remove('mobile-open');
      overlay.classList.remove('show');
    });
    collapseBtn?.addEventListener('click', () => {
      shell.classList.toggle('collapsed');
      localStorage.setItem('pgcc_sidebar_collapsed', shell.classList.contains('collapsed') ? '1' : '0');
    });
    if (localStorage.getItem('pgcc_sidebar_collapsed') === '1' && window.innerWidth > 1080) {
      shell.classList.add('collapsed');
    }
    // close mobile sidebar after choosing a link
    document.querySelectorAll('.side-link').forEach(l => l.addEventListener('click', () => {
      shell.classList.remove('mobile-open');
      overlay?.classList.remove('show');
    }));
  },

  /* ---------- Section switching ---------- */
  wireSectionNav() {
    const links = document.querySelectorAll('.side-link[data-section]');
    const sections = document.querySelectorAll('.dash-section');
    const titleEl = document.querySelector('.topbar-page-title');

    const activate = (id) => {
      sections.forEach(s => s.classList.toggle('active', s.id === id));
      links.forEach(l => l.classList.toggle('active', l.dataset.section === id));
      const activeLink = document.querySelector(`.side-link[data-section="${id}"]`);
      if (titleEl && activeLink) titleEl.textContent = activeLink.querySelector('span')?.textContent || '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
      this.animateVinesOnLoad();
      history.replaceState(null, '', `#${id}`);
      document.dispatchEvent(new CustomEvent('pgcc:section', { detail: { id } }));
    };

    links.forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        activate(link.dataset.section);
      });
    });

    // quick-buttons anywhere on the page (e.g. dashboard overview shortcuts)
    document.querySelectorAll('[data-goto-section]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        activate(btn.dataset.gotoSection);
      });
    });

    const hash = window.location.hash.replace('#', '');
    if (hash && document.getElementById(hash)) activate(hash);
  },

  /* ---------- Topbar: notifications dropdown ---------- */
  wireTopbar() {
    const bell = document.querySelector('[data-bell]');
    const panel = document.querySelector('.notif-panel');
    bell?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!panel) return;
      const isOpen = panel.style.display === 'block';
      panel.style.display = isOpen ? 'none' : 'block';
    });
    document.addEventListener('click', (e) => {
      if (panel && panel.style.display === 'block' && !panel.contains(e.target) && e.target !== bell) panel.style.display = 'none';
    });
  },

  fillUser() {
    document.querySelectorAll('[data-user-name]').forEach(el => el.textContent = this.user.name || '');
    document.querySelectorAll('[data-user-role]').forEach(el => el.textContent = this.user.dept);
    document.querySelectorAll('[data-user-id]').forEach(el => el.textContent = this.user.id);
    document.querySelectorAll('[data-user-avatar]').forEach(el => { el.src = this.user.avatar; el.onerror = () => el.src = FALLBACK_IMG; });
    document.querySelectorAll('[data-user-first]').forEach(el => el.textContent = (this.user.name || '').split(' ')[0]);
  },

  wireLogout() {
    document.querySelectorAll('[data-logout]').forEach(el => el.addEventListener('click', (e) => {
      e.preventDefault();
      PGCC_AUTH.logout();
    }));
  },

  /* ---------- Generic modal open/close ---------- */
  wireModals() {
    document.querySelectorAll('[data-modal-open]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.modalOpen)?.classList.add('open');
      });
    });
    document.querySelectorAll('[data-modal-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        btn.closest('.d-modal-overlay')?.classList.remove('open');
      });
    });
    document.querySelectorAll('.d-modal-overlay').forEach(ov => {
      ov.addEventListener('click', (e) => { if (e.target === ov) ov.classList.remove('open'); });
    });
  },

  /* ---------- Toasts ---------- */
  toast(msg, icon = 'bi-check2-circle') {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toast-wrap';
      document.body.appendChild(wrap);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<i class="bi ${icon}"></i><span>${msg}</span>`;
    wrap.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateX(40px)'; setTimeout(() => t.remove(), 300); }, 3200);
  },

  /* ---------- Vine progress bars: animate width when visible ---------- */
  animateVinesOnLoad() {
    document.querySelectorAll('.dash-section.active .vine-bar-fill[data-target], .reveal-init .vine-bar-fill[data-target]').forEach(el => {
      const t = el.dataset.target;
      requestAnimationFrame(() => { el.style.width = t + '%'; });
    });
  },

  /* ---------- Grade breakdown table (student, tutor and admin pages) ----------
     g = the server's grade breakdown: modules + each module exam + final exam. */
  gradeBreakdown(g, { forStudent = false } = {}) {
    if (!g) return '<p class="muted">No grade yet.</p>';
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const pts = (p, max) => `<b>${p}</b><span class="muted"> / ${max}</span>`;
    const you = forStudent ? 'You' : 'Student';
    const examLine = e => e.taken
      ? `${e.correct}/${e.total} correct (${e.percent}%)`
      : '<span class="muted">Not written yet — counts 0 until written</span>';
    const rows = [
      `<tr><td><b>Modules finished</b><br><span class="muted" style="font-size:12px;">${g.modules.completed} of ${g.modules.total} modules</span></td><td>${pts(g.modules.points, g.modules.maxPoints)}</td></tr>`,
      g.moduleExams.count
        ? `<tr><td colspan="2" style="background:var(--paper-2);"><b>Module exams</b> <span class="muted" style="font-size:12px;">— ${g.weights.moduleExams} points shared by ${g.moduleExams.count} exam${g.moduleExams.count === 1 ? '' : 's'} · ${g.moduleExams.taken} written</span></td></tr>` +
          g.moduleExams.exams.map(e => `<tr><td style="padding-left:22px;">${esc(e.moduleTitle || e.title)}<br><span style="font-size:12px;">${examLine(e)}</span></td><td>${pts(e.points, e.maxPoints)}</td></tr>`).join('') +
          `<tr><td style="padding-left:22px;"><i>Module exams total</i></td><td>${pts(g.moduleExams.points, g.moduleExams.maxPoints)}</td></tr>`
        : `<tr><td><b>Module exams</b><br><span class="muted" style="font-size:12px;">None set for this course yet — counts 0 until set and written</span></td><td>${pts(0, g.weights.moduleExams)}</td></tr>`,
      g.finalExam
        ? `<tr><td><b>Final exam</b><br><span style="font-size:12px;">${examLine(g.finalExam)}</span></td><td>${pts(g.finalExam.points, g.finalExam.maxPoints)}</td></tr>`
        : `<tr><td><b>Final exam</b><br><span class="muted" style="font-size:12px;">Not set for this course yet — counts 0 until set and written</span></td><td>${pts(0, g.weights.finalExam)}</td></tr>`
    ];
    return `
      <div class="table-wrap"><table class="data-table grade-breakdown"><thead><tr><th>Part</th><th>Points</th></tr></thead><tbody>${rows.join('')}
        <tr><td><b>Overall grade</b></td><td><b style="font-size:17px;color:var(--green-700);">${g.overall}%</b></td></tr></tbody></table></div>
      <p class="hint" style="margin-top:8px;">Points come from results only: modules by how many are finished, each exam by how many questions ${you.toLowerCase() === 'you' ? 'you get' : 'the student gets'} right — e.g. 20 of 40 correct on the final earns half of its ${g.weights.finalExam} points. The overall grade is out of all ${g.possiblePoints ?? 100} points: an exam not set or not written yet counts 0.</p>`;
  },

  /* ---------- Printable result statement ----------
     g = the server's grade breakdown; who = { name, email, course }.
     One row per module (lessons covered, finished or not, its exam), then the
     final exam and the totals. An exam not taken shows 0; a taken one shows
     the score. Printed with PGCC_UI.printResult(). */
  resultStatement(g, who = {}) {
    if (!g) return '<p class="muted">No result yet.</p>';
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const logo = (/\/(student|instructor|admin)\//.test(location.pathname) ? '../' : '') + 'assets/img/logo.png';
    const pts = (p, max) => `<b>${p}</b><span class="muted"> / ${max}</span>`;
    const examCell = e => !e
      ? '<span class="muted">No exam set</span>'
      : e.taken
        ? `<b>${e.correct}/${e.total}</b> correct <span class="muted">(${e.percent}%)</span>`
        : '<span class="rs-zero">Not taken — 0</span>';
    const items = g.modules.items || [];
    const statusPill = m => m.complete
      ? '<span class="pill pill-green" style="font-size:11px;">Finished</span>'
      : m.lessonsDone ? '<span class="pill pill-amber" style="font-size:11px;">In progress</span>'
      : '<span class="pill pill-outline" style="font-size:11px;">Not started</span>';
    const f = g.finalExam;
    const tile = (label, value, sub) => `<div class="rs-tile"><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
    const today = new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
    return `
      <div class="result-statement">
        <div class="rs-head">
          <img src="${logo}" alt="" onerror="this.style.display='none'">
          <div><b>PGCC Institute</b><span>Pachels Global Computer Centre</span></div>
          <div class="rs-title"><b>Statement of Result</b><span>${esc(today)}</span></div>
        </div>
        <div class="rs-who">
          <div><span>Student</span><b>${esc(who.name || '—')}</b></div>
          <div><span>Email</span><b>${esc(who.email || '—')}</b></div>
          <div><span>Course</span><b>${esc(who.course || '—')}</b></div>
        </div>
        <div class="rs-tiles">
          ${tile('Modules covered', pts(g.modules.points, g.modules.maxPoints), `${g.modules.completed} of ${g.modules.total} finished`)}
          ${tile('Module exams', pts(g.moduleExams.points, g.weights.moduleExams), g.moduleExams.count ? `${g.moduleExams.taken} of ${g.moduleExams.count} taken` : 'none set yet — counts 0')}
          ${tile('Final exam', f ? pts(f.points, f.maxPoints) : pts(0, g.weights.finalExam), f ? (f.taken ? `${f.correct}/${f.total} correct` : 'not taken — counts 0') : 'not set yet — counts 0')}
          ${tile('Overall grade', `<b class="rs-overall">${g.overall}%</b>`, `${g.earnedPoints ?? ''} of ${g.possiblePoints ?? 100} points`)}
        </div>
        <div class="table-wrap"><table class="data-table rs-table">
          <thead><tr><th>#</th><th>Module</th><th>Lessons covered</th><th>Status</th><th>Module points</th><th>Module exam</th><th>Exam points</th></tr></thead>
          <tbody>
            ${items.map(m => `<tr>
              <td>${m.number}</td><td><b>${esc(m.title)}</b></td>
              <td>${m.lessonsDone} / ${m.lessons}</td><td>${statusPill(m)}</td>
              <td>${pts(m.points, m.maxPoints)}</td>
              <td>${examCell(m.exam)}</td>
              <td>${m.exam ? pts(m.exam.points, m.exam.maxPoints) : '<span class="muted">—</span>'}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">This course has no modules yet.</td></tr>'}
            ${(g.modules.otherExams || []).map(e => `<tr><td></td><td><b>${esc(e.title)}</b></td><td colspan="3" class="muted">Exam</td><td>${examCell(e)}</td><td>${pts(e.points, e.maxPoints)}</td></tr>`).join('')}
            <tr class="rs-sub"><td></td><td colspan="3"><b>Modules &amp; module exams</b></td><td>${pts(g.modules.points, g.modules.maxPoints)}</td><td></td><td>${pts(g.moduleExams.points, g.weights.moduleExams)}</td></tr>
            <tr class="rs-final"><td></td><td colspan="4"><b>Final exam</b>${f ? ` <span class="muted">— ${esc(f.title)}</span>` : ''}</td><td>${f ? examCell(f) : '<span class="rs-zero">Not set yet — 0</span>'}</td><td>${f ? pts(f.points, f.maxPoints) : pts(0, g.weights.finalExam)}</td></tr>
            <tr class="rs-total"><td></td><td colspan="5"><b>Overall grade</b> <span class="muted">(${g.earnedPoints ?? ''} of ${g.possiblePoints ?? 100} points)</span></td><td><b class="rs-overall">${g.overall}%</b></td></tr>
          </tbody>
        </table></div>
        <p class="hint rs-note">How this is worked out: modules ${g.weights.modules}% (shared equally by the ${g.modules.total} modules, earned when a module is finished), module exams ${g.weights.moduleExams}% (shared equally by the module exams), final exam ${g.weights.finalExam}%. Every exam earns its share × the questions answered correctly — e.g. 45 of 70 correct earns 64.3% of its points. The overall grade is out of all ${g.possiblePoints ?? 100} points: an exam not set or not taken yet counts 0.</p>
      </div>`;
  },

  /** Prints only the result statement (the rest of the dashboard is hidden while printing). */
  printResult() {
    document.body.classList.add('printing-result');
    const done = () => { document.body.classList.remove('printing-result'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  },

  /* ---------- SVG ring (donut) chart ---------- */
  ring(percent, size = 150, stroke = 12, color = 'var(--green-500)') {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const offset = c - (percent / 100) * c;
    return `
      <div class="ring-wrap" style="width:${size}px;height:${size}px;">
        <svg width="${size}" height="${size}">
          <circle class="ring-bg" cx="${size/2}" cy="${size/2}" r="${r}" stroke-width="${stroke}"></circle>
          <circle class="ring-fg" cx="${size/2}" cy="${size/2}" r="${r}" stroke-width="${stroke}"
            style="stroke:${color}; stroke-dasharray:${c}; stroke-dashoffset:${c};"
            data-final-offset="${offset}"></circle>
        </svg>
        <div class="ring-label"><b>${percent}%</b><span>Score</span></div>
      </div>`;
  },

  animateRings(root = document) {
    root.querySelectorAll('.ring-fg[data-final-offset]').forEach(el => {
      const off = el.dataset.finalOffset;
      requestAnimationFrame(() => setTimeout(() => { el.style.strokeDashoffset = off; }, 80));
    });
  }
};
