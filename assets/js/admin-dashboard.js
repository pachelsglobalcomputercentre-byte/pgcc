/* =========================================================
   PGCC INSTITUTE — ADMIN DASHBOARD LOGIC
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  PGCC_UI.init('admin');

  document.querySelector('#welcomeName').textContent = PGCC_UI.user.name.split(' ')[0];

  /* =========================================================
     OVERVIEW — real stats (a dash when they can't be loaded)
     ========================================================= */
  let adminStats = null;
  let liveApplications = null;
  let livePayments = null;
  let liveStudents = null;
  let liveCourses = null;
  let liveAnnouncements = null;

  async function loadOverview() {
    try {
      adminStats = await PGCC_AUTH.apiFetch('/admin/stats');
    } catch (err) {
      console.warn('Could not load dashboard stats:', err.message);
      adminStats = null;
    }
    renderStatCards();
    renderAdmissionsPreview();
    renderPaymentsPreview();
  }

  function renderStatCards() {
    const statCards = document.querySelector('#adminStatCards');
    if (!statCards) return;
    const totalStudents = adminStats ? adminStats.totalStudents : '—';
    const pending = adminStats ? adminStats.pendingApplications : '—';
    const revenue = adminStats ? `₦${adminStats.totalRevenue.toLocaleString()}` : '—';
    statCards.innerHTML = `
      <div class="stat-card"><div class="top"><div class="ic g"><i class="bi bi-people"></i></div><span class="trend up"><i class="bi bi-arrow-up-short"></i></span></div><b class="num">${totalStudents.toLocaleString()}</b><span class="label">Total Students</span></div>
      <div class="stat-card"><div class="top"><div class="ic a"><i class="bi bi-person-plus"></i></div></div><b class="num">${pending}</b><span class="label">Pending Admissions</span></div>
      <div class="stat-card"><div class="top"><div class="ic s"><i class="bi bi-cash-stack"></i></div></div><b class="num">${revenue}</b><span class="label">Total Revenue</span></div>
      <div class="stat-card"><div class="top"><div class="ic c"><i class="bi bi-person-workspace"></i></div></div><b class="num">${adminStats ? adminStats.totalInstructors : '—'}</b><span class="label">Instructors</span></div>`;
  }

  function renderAdmissionsPreview() {
    const host = document.querySelector('#admissionsQueuePreview');
    if (!host) return;
    if (adminStats) {
      host.innerHTML = '<p class="muted" style="font-size:13px;">Loading…</p>';
      PGCC_AUTH.apiFetch('/applications').then(apps => {
        const pending = apps.filter(a => a.status === 'pending').slice(0, 4);
        host.innerHTML = pending.length ? pending.map(a => `
          <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-person-plus"></i></div>
          <div class="body"><b>${a.fullName}</b><span>${a.course}</span></div><div class="meta">${new Date(a.submittedAt).toLocaleDateString()}</div></div>`).join('')
          : '<p class="muted" style="font-size:13px;">No pending applications.</p>';
      }).catch(() => { host.innerHTML = '<p class="muted" style="font-size:13px;">Could not load.</p>'; });
    } else {
      host.innerHTML = '<p class="muted" style="font-size:13px;">Could not load — please refresh the page.</p>';
    }
  }

  function renderPaymentsPreview() {
    const host = document.querySelector('#paymentsPreview');
    if (!host) return;
    if (adminStats) {
      host.innerHTML = adminStats.recentPayments.length ? adminStats.recentPayments.map(p => `
        <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-cash"></i></div>
        <div class="body"><b>${p.studentName}</b><span>${p.course || '—'} · ${p.method === 'cash' ? 'Cash' : 'Online'}</span></div><div class="meta">₦${(p.amount || 0).toLocaleString()}</div></div>`).join('')
        : '<p class="muted" style="font-size:13px;">No payments yet.</p>';
    } else {
      host.innerHTML = '<p class="muted" style="font-size:13px;">Could not load — please refresh the page.</p>';
    }
  }

  /* =========================================================
     MANAGE STUDENTS — real, approved-only students
     ========================================================= */
  const studentsBody = document.querySelector('#adminStudentsBody');
  let activeStudentFilter = 'all';

  async function loadStudents() {
    try {
      liveStudents = await PGCC_AUTH.apiFetch('/admin/students');
    } catch (err) {
      console.warn('Could not load students:', err.message);
      liveStudents = null;
    }
    renderAdminStudents();
  }

  function parseDurationToDays(duration) {
    if (!duration) return null;
    const m = String(duration).match(/(\d+)\s*(week|month|day)/i);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    const unit = m[2].toLowerCase();
    if (unit === 'day') return n;
    if (unit === 'week') return n * 7;
    if (unit === 'month') return n * 30;
    return null;
  }
  function timeRemainingLabel(enrolledAt, duration) {
    const days = parseDurationToDays(duration);
    if (!days || !enrolledAt) return '—';
    const end = new Date(new Date(enrolledAt).getTime() + days * 86400000);
    const diffDays = Math.ceil((end - new Date()) / 86400000);
    if (diffDays <= 0) return '<span class="pill pill-green">Completed</span>';
    if (diffDays < 14) return `<span class="pill pill-amber">${diffDays} day${diffDays === 1 ? '' : 's'} left</span>`;
    return `${Math.round(diffDays / 7)} weeks left`;
  }

  function renderAdminStudents(search = '') {
    if (!studentsBody) return;
    if (Array.isArray(liveStudents)) {
      let rows = liveStudents.filter(s => s.name.toLowerCase().includes(search.toLowerCase()));
      if (activeStudentFilter === 'new') rows = rows.filter(s => s.enrollmentType === 'new');
      if (activeStudentFilter === 'old') rows = rows.filter(s => s.enrollmentType === 'old');
      if (activeStudentFilter === 'owing') rows = rows.filter(s => s.balanceDue > 0);
      if (activeStudentFilter === 'online') rows = rows.filter(s => (s.deliveryMode || 'online') === 'online');
      if (activeStudentFilter === 'physical') rows = rows.filter(s => s.deliveryMode === 'physical');

      if (!rows.length) {
        studentsBody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="ic"><i class="bi bi-search"></i></div><h4>No students found</h4></div></td></tr>`;
        return;
      }

      // Group by course category, so admin sees students organized by the
      // course track they applied for rather than one flat list.
      const groups = {};
      rows.forEach(s => { (groups[s.courseCategory] = groups[s.courseCategory] || []).push(s); });

      studentsBody.innerHTML = Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([category, students]) => `
        <tr class="group-header-row"><td colspan="9" style="background:var(--paper-2);padding:12px 16px;"><b style="font-size:12.5px;text-transform:uppercase;letter-spacing:0.04em;color:var(--green-700);"><i class="bi bi-collection"></i> ${category}</b> <span class="muted" style="font-size:12px;">(${students.length})</span></td></tr>
        ${students.map(s => `
        <tr>
          <td><div class="td-person"><img src="${s.profileImage ? resolveUploadUrl(s.profileImage) : FALLBACK_IMG}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';"><div><b>${s.name}</b><span>${s.email}</span></div></div></td>
          <td>${s.course}</td>
          <td><span class="pill ${s.deliveryMode === 'physical' ? 'pill-amber' : 'pill-sky'}" style="font-size:11px;"><i class="bi bi-${s.deliveryMode === 'physical' ? 'building' : 'laptop'}"></i> ${s.deliveryMode === 'physical' ? 'Physical' : 'Online'}</span></td>
          <td>${new Date(s.createdAt).toLocaleDateString()}</td>
          <td>₦${s.courseCost.toLocaleString()}</td>
          <td style="color:var(--green-700);">₦${s.amountPaid.toLocaleString()}</td>
          <td style="color:${s.balanceDue > 0 ? 'var(--coral)' : 'var(--green-700)'};">₦${s.balanceDue.toLocaleString()}</td>
          <td>${timeRemainingLabel(s.enrolledAt, s.courseDuration)}</td>
          <td class="row-actions"><button class="icon-btn" data-view-student="${s._id}"><i class="bi bi-eye"></i></button></td>
        </tr>`).join('')}`).join('');

      studentsBody.querySelectorAll('[data-view-student]').forEach(btn => btn.addEventListener('click', () => openStudentDetail(btn.dataset.viewStudent)));
    } else {
      studentsBody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Students could not be loaded</h4><p class="muted">Please refresh the page.</p></div></td></tr>`;
    }
  }

  function openStudentDetail(id) {
    const s = liveStudents.find(x => x._id === id);
    const body = document.querySelector('#studentDetailBody');
    const photoUrl = s.profileImage ? resolveUploadUrl(s.profileImage) : (s.passportPhotoUrl ? resolveUploadUrl(s.passportPhotoUrl) : FALLBACK_IMG);
    body.innerHTML = `
      <div class="flex items-center gap-16" style="margin-bottom:20px;">
        <img src="${photoUrl}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" style="width:64px;height:64px;border-radius:14px;object-fit:cover;border:2px solid var(--line);cursor:zoom-in;" alt="" data-enlarge-photo title="Click to enlarge">
        <div><h3 style="margin-bottom:2px;">${s.name}</h3><span class="muted" style="font-size:13px;">${s.email}</span></div>
      </div>
      <div class="grid grid-2" style="gap:14px;margin-bottom:20px;">
        <div><span class="muted" style="font-size:11.5px;text-transform:uppercase;">Course</span><b style="display:block;font-size:14px;">${s.course}</b></div>
        <div><span class="muted" style="font-size:11.5px;text-transform:uppercase;">Training Mode</span><b style="display:block;font-size:14px;"><span class="pill ${s.deliveryMode === 'physical' ? 'pill-amber' : 'pill-sky'}" style="font-size:11px;"><i class="bi bi-${s.deliveryMode === 'physical' ? 'building' : 'laptop'}"></i> ${s.deliveryMode === 'physical' ? 'Physical' : 'Online'}</span></b></div>
        <div><span class="muted" style="font-size:11.5px;text-transform:uppercase;">Enrollment</span><b style="display:block;font-size:14px;">${s.enrollmentType === 'old' ? 'Returning Student' : 'New Student'}</b></div>
        <div><span class="muted" style="font-size:11.5px;text-transform:uppercase;">Phone</span><b style="display:block;font-size:14px;">${s.phone || '—'}</b></div>
        <div><span class="muted" style="font-size:11.5px;text-transform:uppercase;">Time Remaining</span><b style="display:block;font-size:14px;">${timeRemainingLabel(s.enrolledAt, s.courseDuration).replace(/<[^>]+>/g, '')}</b></div>
        ${s.currentStage ? `<div><span class="muted" style="font-size:11.5px;text-transform:uppercase;">Current Stage</span><b style="display:block;font-size:14px;">${s.currentStage}</b></div>` : ''}
      </div>
      <div class="stat-strip" style="margin-bottom:20px;">
        <div class="stat-block" style="flex:1;text-align:center;"><b>₦${s.courseCost.toLocaleString()}</b><span>Course Cost</span></div>
        <div class="stat-block" style="flex:1;text-align:center;"><b style="color:var(--green-700);">₦${s.amountPaid.toLocaleString()}</b><span>Paid</span></div>
        <div class="stat-block" style="flex:1;text-align:center;"><b style="color:${s.balanceDue > 0 ? 'var(--coral)' : 'var(--green-700)'};">₦${s.balanceDue.toLocaleString()}</b><span>Balance</span></div>
      </div>
      <p class="eyebrow">PAYMENT HISTORY</p>
      ${s.payments.length ? s.payments.map(p => `
        <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-cash"></i></div>
        <div class="body"><b>₦${p.amount.toLocaleString()}</b><span>${p.method === 'cash' ? 'Cash' : 'Flutterwave'}</span></div><div class="meta">${new Date(p.date).toLocaleDateString()}</div></div>`).join('')
        : '<p class="muted" style="font-size:13.5px;">No payments recorded yet.</p>'}
      <p class="eyebrow" style="margin-top:20px;">GRADE &amp; EXAMS</p>
      <div id="studentGradeHost"><p class="muted" style="font-size:13.5px;">${s.applicationId ? 'Loading…' : 'No application on file.'}</p></div>`;
    document.querySelector('#studentDetailModal').classList.add('open');
    if (s.applicationId) {
      PGCC_AUTH.apiFetch(`/exams/grades/${s.applicationId}`)
        .then(r => { const host = document.querySelector('#studentGradeHost'); if (host) host.innerHTML = PGCC_UI.gradeBreakdown(r.grade); })
        .catch(err => { const host = document.querySelector('#studentGradeHost'); if (host) host.innerHTML = `<p class="muted">${escHtml(err.message)}</p>`; });
    }
  }

  document.querySelectorAll('.chip[data-student-filter]').forEach(chip => chip.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-student-filter]').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    activeStudentFilter = chip.dataset.studentFilter;
    renderAdminStudents(document.querySelector('#adminStudentSearch')?.value || '');
  }));
  document.querySelector('#adminStudentSearch')?.addEventListener('input', (e) => renderAdminStudents(e.target.value));

  /* ---------- Manual / cash registration ---------- */
  NATIONALITIES.forEach(n => document.querySelector('#manualNationalitySelect').insertAdjacentHTML('beforeend', `<option ${n==='Nigerian'?'selected':''}>${n}</option>`));
  NIGERIA_STATES.forEach(s => document.querySelector('#manualStateSelect').insertAdjacentHTML('beforeend', `<option>${s}</option>`));

  let enrollmentType = 'new';
  document.querySelectorAll('.enrollment-type-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.enrollment-type-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    enrollmentType = btn.dataset.type;
    const hint = document.querySelector('#enrollmentTypeHint');
    const cashField = document.querySelector('#cashAmountField');
    const stageField = document.querySelector('#currentStageField');
    if (enrollmentType === 'old') {
      hint.textContent = 'An existing student being added to the system — payment fields are optional, and you can record where they left off.';
      cashField.style.display = 'none';
      stageField.style.display = 'block';
    } else {
      hint.textContent = 'A fresh cash enrollment — records a payment and creates full login credentials.';
      cashField.style.display = 'block';
      stageField.style.display = 'none';
    }
  }));

  function updateManualBalance() {
    const cost = Number(document.querySelector('#manualCourseCostInput').value) || 0;
    const paid = Number(document.querySelector('#manualAmountPaidInput').value) || 0;
    const balance = Math.max(0, cost - paid);
    const display = document.querySelector('#manualBalanceDisplay');
    display.textContent = `₦${balance.toLocaleString()}`;
    display.style.color = balance > 0 ? 'var(--coral)' : 'var(--green-700)';
  }
  document.querySelector('#manualCourseCostInput')?.addEventListener('input', updateManualBalance);
  document.querySelector('#manualAmountPaidInput')?.addEventListener('input', updateManualBalance);
  // pre-fill course cost from the catalog when a course is picked, if the admin hasn't typed one yet
  document.querySelector('#addStudentCourseSelect')?.addEventListener('change', (e) => {
    const costInput = document.querySelector('#manualCourseCostInput');
    if (costInput.value) return;
    const course = (liveCourses || []).find(c => c.title === e.target.value);
    if (course?.price) { costInput.value = parseInt(String(course.price).replace(/[^\d]/g, ''), 10) || ''; updateManualBalance(); }
  });

  document.querySelector('#generateManualPasskeyBtn')?.addEventListener('click', () => {
    document.querySelector('#manualPasskeyInput').value = generatePasskeyClientSide();
  });
  document.querySelector('#addStudentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.querySelector('#addStudentMsg');
    msg.style.display = 'none';
    const fd = new FormData(e.target);
    fd.set('enrollmentType', enrollmentType);

    const btn = e.target.querySelector('button[type="submit"]');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Registering…';
    try {
      const token = PGCC_AUTH.token();
      const res = await fetch(`${API_BASE_URL}/admin/students/manual`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Registration failed.');
      PGCC_UI.toast(`${[fd.get('firstName'), fd.get('middleName'), fd.get('surname')].map(s => String(s || '').trim()).filter(Boolean).join(' ')} registered successfully`, 'bi-person-check');
      e.target.closest('.d-modal-overlay').classList.remove('open');
      e.target.reset();
      updateManualBalance();
      loadStudents(); loadOverview();
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     MANAGE INSTRUCTORS — real accounts (department/rating fields
     aren't tracked yet, shown as "—" until that's built out)
     ========================================================= */
  const instBody = document.querySelector('#adminInstructorsBody');
  let tutorChat = null; // the Tutor Chat box, set up at boot
  let liveInstructors = [];
  async function loadInstructors() {
    try {
      liveInstructors = await PGCC_AUTH.apiFetch('/admin/instructors');
      if (!instBody) return;
      if (!liveStudents) { try { liveStudents = await PGCC_AUTH.apiFetch('/admin/students'); } catch (e) { /* counts show 0 */ } }
      const studentsIn = title => (liveStudents || []).filter(st => st.course === title).length;
      instBody.innerHTML = liveInstructors.map(i => {
        const courses = i.assignedCourses || [];
        const paused = i.status === 'suspended';
        return `
        <tr style="${paused ? 'opacity:.72;' : ''}"><td><div class="td-person"><img src="${i.profileImage ? resolveUploadUrl(i.profileImage) : FALLBACK_IMG}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';"><div><b>${escHtml(i.name)}</b><span>${escHtml(i.email)}</span><span style="display:block;font-size:11.5px;color:${i.department ? 'var(--green-700)' : 'var(--ink-soft)'};">${i.department ? '<i class="bi bi-diagram-3"></i> ' + escHtml(i.department) : 'No department set'}</span></div></div></td>
        <td>${courses.length ? courses.map(c => `<span class="pill pill-outline" style="font-size:11px;margin:2px;">${escHtml(c)}</span>`).join('') : '<span class="pill pill-amber" style="font-size:11px;">No course assigned</span>'}</td>
        <td>${courses.reduce((t, c) => t + studentsIn(c), 0)}</td>
        <td>${paused ? `<span class="pill pill-coral" title="Paused ${i.suspendedAt ? new Date(i.suspendedAt).toLocaleDateString() : ''}"><i class="bi bi-pause-circle"></i> Paused</span>` : '<span class="pill pill-green">Active</span>'}<br><span class="muted" style="font-size:11px;">Joined ${new Date(i.createdAt).toLocaleDateString()}</span></td>
        <td class="row-actions" style="white-space:nowrap;">
          <button class="btn btn-outline btn-sm" data-message-tutor="${i._id}" title="${paused ? 'Resume this tutor to message them' : 'Open a private chat with this tutor'}" ${paused ? 'disabled' : ''}><i class="bi bi-chat-dots"></i> Message</button>
          <button class="btn btn-outline btn-sm" data-assign-tutor="${i._id}" title="Change department, phone and courses"><i class="bi bi-pencil-square"></i> Edit</button>
          <button class="btn btn-outline btn-sm" data-pause-tutor="${i._id}" title="${paused ? 'Let this tutor log in again' : 'Stop this tutor logging in (can be undone)'}"><i class="bi bi-${paused ? 'play-circle' : 'pause-circle'}"></i> ${paused ? 'Resume' : 'Pause'}</button>
          <button class="icon-btn" data-delete-tutor="${i._id}" title="Delete tutor permanently"><i class="bi bi-trash3"></i></button>
        </td></tr>`;
      }).join('') ||
        `<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-person-workspace"></i></div><h4>No tutors yet</h4></div></td></tr>`;
      instBody.querySelectorAll('[data-assign-tutor]').forEach(b => b.addEventListener('click', () => openAssignTutor(b.dataset.assignTutor)));
      // Department suggestions: ones already in use + course categories.
      const depts = [...new Set([...liveInstructors.map(i => i.department), ...(liveCourses || []).map(c => c.category)].filter(Boolean))].sort();
      const dl = document.querySelector('#tutorDeptList');
      if (dl) dl.innerHTML = depts.map(d => `<option value="${escHtml(d)}">`).join('');
      instBody.querySelectorAll('[data-pause-tutor]').forEach(b => b.addEventListener('click', () => toggleTutorPause(b.dataset.pauseTutor)));
      instBody.querySelectorAll('[data-delete-tutor]').forEach(b => b.addEventListener('click', () => deleteTutor(b.dataset.deleteTutor)));
      instBody.querySelectorAll('[data-message-tutor]').forEach(b => b.addEventListener('click', () => {
        document.querySelector('.side-link[data-section="tutor-chat"]')?.click();
        tutorChat?.openWith(b.dataset.messageTutor);
      }));
    } catch (err) {
      console.warn('Could not load instructors:', err.message);
      if (instBody) instBody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-exclamation-triangle"></i></div><h4>Could not load — is the backend running?</h4></div></td></tr>`;
    }
  }

  async function toggleTutorPause(id) {
    const t = liveInstructors.find(x => x._id === id);
    if (!t) return;
    const pausing = t.status !== 'suspended';
    if (pausing && !confirm(`Pause ${t.name}?\n\nThey will be logged out and cannot log in until you resume them. Their courses, grades and messages are kept.`)) return;
    try {
      await PGCC_AUTH.apiFetch(`/admin/instructors/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: pausing ? 'suspended' : 'active' }) });
      PGCC_UI.toast(pausing ? `${t.name} paused — they can no longer log in` : `${t.name} can log in again`, pausing ? 'bi-pause-circle' : 'bi-play-circle');
      loadInstructors();
    } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
  }
  async function deleteTutor(id) {
    const t = liveInstructors.find(x => x._id === id);
    if (!t) return;
    if (!confirm(`Delete ${t.name} permanently?\n\nTheir login and their private chats with students are deleted and cannot be recovered. Lessons, grades and attendance they recorded are kept.\n\nTip: use "Pause" instead if they might come back.`)) return;
    try {
      const r = await PGCC_AUTH.apiFetch(`/admin/instructors/${id}`, { method: 'DELETE' });
      PGCC_UI.toast(`${t.name} deleted${r.removedConversations ? ` (${r.removedConversations} chat${r.removedConversations === 1 ? '' : 's'} removed)` : ''}`, 'bi-trash3');
      loadInstructors(); loadOverview();
    } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
  }

  // Course checkboxes, shared by "Add Instructor" and "Assign courses".
  function courseCheckboxes(selected = []) {
    const titles = (liveCourses || []).map(c => c.title);
    if (!titles.length) return '<p class="muted" style="font-size:13px;">Create a course first.</p>';
    return titles.map(t => `<label class="flex items-center gap-8" style="padding:6px 0;cursor:pointer;font-weight:500;"><input type="checkbox" value="${escHtml(t)}" ${selected.includes(t) ? 'checked' : ''}> ${escHtml(t)}</label>`).join('');
  }
  function openAssignTutor(id) {
    const tutor = liveInstructors.find(x => x._id === id);
    if (!tutor) return;
    document.querySelector('#assignTutorTitle').textContent = `Edit ${tutor.name}`;
    document.querySelector('#editTutorDept').value = tutor.department || '';
    document.querySelector('#editTutorPhone').value = tutor.phone || '';
    document.querySelector('#assignTutorCourses').innerHTML = courseCheckboxes(tutor.assignedCourses || []); // tick as many as they teach
    document.querySelector('#assignTutorMsg').style.display = 'none';
    const btn = document.querySelector('#assignTutorSave');
    btn.onclick = async () => {
      const assignedCourses = [...document.querySelectorAll('#assignTutorCourses input:checked')].map(i => i.value);
      const original = btn.innerHTML;
      btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
      try {
        const department = document.querySelector('#editTutorDept').value.trim();
        const phone = document.querySelector('#editTutorPhone').value.trim();
        await PGCC_AUTH.apiFetch(`/admin/instructors/${id}`, { method: 'PUT', body: JSON.stringify({ assignedCourses, department, phone }) });
        PGCC_UI.toast(`${tutor.name} saved — ${department || 'no department'} · ${assignedCourses.length ? assignedCourses.join(', ') : 'no courses'}`, 'bi-check2-circle');
        document.querySelector('#assignTutorModal').classList.remove('open');
        loadInstructors();
      } catch (err) {
        const msg = document.querySelector('#assignTutorMsg');
        msg.textContent = err.message; msg.style.display = 'block';
      }
      btn.disabled = false; btn.innerHTML = original;
    };
    document.querySelector('#assignTutorModal').classList.add('open');
  }
  document.querySelector('[data-modal-open="addInstructorModal"]')?.addEventListener('click', () => {
    const host = document.querySelector('#addInstructorCourses');
    if (host) host.innerHTML = courseCheckboxes([]);
  });

  document.querySelector('#generateInstructorPasskeyBtn')?.addEventListener('click', () => {
    document.querySelector('#instructorPasskeyInput').value = generatePasskeyClientSide();
  });
  document.querySelector('#addInstructorForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.querySelector('#addInstructorMsg');
    msg.style.display = 'none';
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    payload.assignedCourses = [...document.querySelectorAll('#addInstructorCourses input:checked')].map(i => i.value);

    const btn = e.target.querySelector('button[type="submit"]');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Adding…';
    try {
      const created = await PGCC_AUTH.apiFetch('/admin/instructors', { method: 'POST', body: JSON.stringify(payload) });
      if (created?.passkey) alert(`Tutor login created.\n\nEmail: ${created.officialEmail}\nPasskey: ${created.passkey}\n\nShare these with ${payload.name} privately — the passkey is not shown again.`);
      PGCC_UI.toast(`${payload.name} added — login created`, 'bi-person-check');
      e.target.closest('.d-modal-overlay').classList.remove('open');
      e.target.reset();
      loadInstructors(); loadOverview();
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     MANAGE PAYMENTS — real payment log
     ========================================================= */
  async function loadPayments() {
    try {
      livePayments = await PGCC_AUTH.apiFetch('/payments');
    } catch (err) {
      console.warn('Could not load payments:', err.message);
      livePayments = null;
    }
    renderPayments();
  }
  function renderPayments() {
    const payBody = document.querySelector('#adminPaymentsBody');
    const payTotals = document.querySelector('#paymentTotals');
    if (!payBody) return;
    if (Array.isArray(livePayments)) {
      payBody.innerHTML = livePayments.map(p => `
        <tr><td>${p.studentName}</td><td>${p.course || '—'}</td><td><b>₦${p.amount.toLocaleString()}</b></td>
        <td><span class="pill ${p.method === 'cash' ? 'pill-amber' : 'pill-green'}">${p.method === 'cash' ? 'Cash' : 'Flutterwave'}</span></td>
        <td>${new Date(p.date).toLocaleDateString()}</td>
        <td class="row-actions"><button class="icon-btn"><i class="bi bi-receipt"></i></button></td></tr>`).join('') ||
        `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-cash-stack"></i></div><h4>No payments yet</h4></div></td></tr>`;
      if (payTotals) {
        const cashTotal = livePayments.filter(p => p.method === 'cash').reduce((s, p) => s + p.amount, 0);
        const onlineTotal = livePayments.filter(p => p.method === 'flutterwave').reduce((s, p) => s + p.amount, 0);
        const total = livePayments.reduce((s, p) => s + p.amount, 0);
        payTotals.innerHTML = `
          <div class="stat-block" style="flex:1;text-align:center;"><b style="color:var(--green-700);">₦${total.toLocaleString()}</b><span>Total Amount Collected</span></div>
          <div class="stat-block" style="flex:1;text-align:center;"><b style="color:var(--sky);">₦${onlineTotal.toLocaleString()}</b><span>Online Payments</span></div>
          <div class="stat-block" style="flex:1;text-align:center;"><b style="color:var(--amber-ink);">₦${cashTotal.toLocaleString()}</b><span>Cash Payments</span></div>`;
      }
    } else {
      payBody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Payments could not be loaded</h4><p class="muted">Please refresh the page.</p></div></td></tr>`;
      if (payTotals) payTotals.innerHTML = '';
    }
  }

  /* =========================================================
     APPROVE ADMISSIONS
     ========================================================= */
  const admBody = document.querySelector('#admissionsBody');

  async function loadApplications() {
    try {
      liveApplications = await PGCC_AUTH.apiFetch('/applications');
    } catch (err) {
      console.warn('Could not load applications:', err.message);
      liveApplications = null;
    }
    renderAdmissions();
  }

  function renderAdmissions() {
    if (!admBody) return;
    const usingLive = Array.isArray(liveApplications);
    if (!usingLive) {
      admBody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Applications could not be loaded</h4><p class="muted">Please refresh the page.</p></div></td></tr>`;
      document.querySelector('#admCount').style.display = 'none';
      return;
    }
    const rows = liveApplications.map(a => ({ id: a._id, name: a.fullName, course: a.course, deliveryMode: a.deliveryMode, date: new Date(a.submittedAt).toLocaleDateString(), status: a.status }));

    const pendingCount = rows.filter(r => r.status === 'pending').length;
    document.querySelector('#admCount').textContent = pendingCount;
    document.querySelector('#admCount').style.display = pendingCount ? '' : 'none';

    admBody.innerHTML = rows.map(r => `
      <tr><td><b>${r.name}</b></td><td>${r.course}</td>
      <td>${r.deliveryMode ? `<span class="pill ${r.deliveryMode === 'physical' ? 'pill-amber' : 'pill-sky'}" style="font-size:11px;"><i class="bi bi-${r.deliveryMode === 'physical' ? 'building' : 'laptop'}"></i> ${r.deliveryMode === 'physical' ? 'Physical' : 'Online'}</span>` : '—'}</td>
      <td>${r.date}</td>
      <td>${statusPill(r.status)}</td>
      <td class="row-actions">
        ${r.status === 'pending' ? `<button class="btn btn-primary btn-sm" data-review="${r.id}"><i class="bi bi-eye"></i> Review</button>` : ''}
        ${usingLive && r.status === 'approved' ? `<button class="btn btn-outline btn-sm" data-record-pay="${r.id}" title="Applicant paid at the office"><i class="bi bi-cash-coin"></i> Record Payment</button>` : ''}
        <button class="icon-btn" data-edit-app="${r.id}" title="Edit"><i class="bi bi-pencil"></i></button>
      </td></tr>`).join('') || `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-inbox"></i></div><h4>No applications yet</h4></div></td></tr>`;

    admBody.querySelectorAll('[data-review]').forEach(btn => btn.addEventListener('click', () => openReviewModal(btn.dataset.review, usingLive)));
    admBody.querySelectorAll('[data-edit-app]').forEach(btn => btn.addEventListener('click', () => openEditModal(btn.dataset.editApp, usingLive)));
    admBody.querySelectorAll('[data-record-pay]').forEach(btn => btn.addEventListener('click', () => openRecordPaymentModal(btn.dataset.recordPay)));
  }
  function statusPill(status) {
    const map = { pending: 'pill-amber', approved: 'pill-sky', enrolled: 'pill-green', rejected: 'pill-coral' };
    return `<span class="pill ${map[status] || 'pill-outline'}">${status}</span>`;
  }

  function credentialFieldsHTML() {
    return `
      <hr style="border:none;border-top:1px solid var(--line);margin:20px 0;">
      <p class="eyebrow">ASSIGN LOGIN CREDENTIALS</p>
      <div class="form-field"><label>Official Email</label><input class="form-control" id="officialEmailInput" placeholder="e.g. precious@pgcc.edu.ng"></div>
      <div class="form-field">
        <label>Passkey <span class="muted" style="font-weight:400;">(leave blank to auto-generate)</span></label>
        <div class="flex gap-8"><input class="form-control" id="passkeyInput" placeholder="e.g. 2468-44-5GF-81TP">
        <button type="button" class="btn btn-outline btn-sm" id="generatePasskeyBtn"><i class="bi bi-shuffle"></i> Generate</button></div>
      </div>
      <div class="flex gap-8" style="margin-top:20px;">
        <button class="btn btn-primary" id="confirmApproveBtn" style="flex:1;"><i class="bi bi-check2-circle"></i> Approve & Send Payment Link</button>
        <button class="btn btn-outline" id="confirmRejectBtn"><i class="bi bi-x-lg"></i> Reject</button>
      </div>`;
  }

  function openReviewModal(id, usingLive) {
    const body = document.querySelector('#reviewApplicationBody');
    if (usingLive) {
      const app = liveApplications.find(x => x._id === id);
      const photoUrl = app.passportPhotoUrl ? resolveUploadUrl(app.passportPhotoUrl) : FALLBACK_IMG;
      body.innerHTML = `
        <div class="flex items-center gap-16" style="margin-bottom:20px;">
          <img src="${photoUrl}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="" data-enlarge-photo style="width:64px;height:64px;border-radius:14px;object-fit:cover;border:2px solid var(--line);flex-shrink:0;cursor:zoom-in;" title="Click to enlarge">
          <div><h3 style="margin-bottom:2px;">${app.fullName}</h3><span class="muted" style="font-size:13px;">${app.course}</span></div>
        </div>
        <div class="grid grid-2" style="gap:14px;margin-bottom:20px;">
          ${app.surname ? detailRow('First Name', escHtml(app.firstName)) + detailRow('Middle Name', escHtml(app.middleName || '—')) + detailRow('Surname', escHtml(app.surname)) : ''}
          ${detailRow('Training Mode', app.deliveryMode === 'physical' ? 'Physical Training' : 'Online Training')}
          ${detailRow('Gender', app.gender)}${detailRow('Date of Birth', app.dob)}
          ${detailRow('Nationality', app.nationality)}${detailRow('State of Origin', app.state)}
          ${detailRow('LGA', app.lga)}${detailRow('Phone', app.phone)}
          ${detailRow('Email', app.email)}${detailRow('NIN', app.nin)}
          ${detailRow('Course Cost', app.courseCost ? `₦${app.courseCost.toLocaleString()}` : '—')}${detailRow('Qualification', app.qualification)}
        </div>
        <div class="form-field"><label>Address</label><p class="muted" style="margin:0;">${app.address || '—'}</p></div>
        <div class="form-field"><label>Goal</label><p class="muted" style="margin:0;">${app.goal || '—'}</p></div>
        ${credentialFieldsHTML()}`;
      document.querySelector('[data-enlarge-photo]')?.addEventListener('click', () => PGCC_UI.openImageLightbox(photoUrl));
      document.querySelector('#generatePasskeyBtn').addEventListener('click', () => { document.querySelector('#passkeyInput').value = generatePasskeyClientSide(); });
      document.querySelector('#confirmApproveBtn').addEventListener('click', () => approveLive(id));
      document.querySelector('#confirmRejectBtn').addEventListener('click', () => rejectLive(id));
    }
    document.querySelector('#reviewApplicationModal').classList.add('open');
  }

  /* ---------- Edit applicant details (any status) ---------- */
  function openEditModal(id, usingLive) {
    const body = document.querySelector('#editApplicationBody');
    const app = liveApplications.find(x => x._id === id);

    const editField = (label, key, value) => `<div class="form-field"><label>${label}</label><input class="form-control" id="edit_${key}" value="${escHtml(value ?? '')}"></div>`;
    // Older applications only have one full name: first word, middle words, last word.
    const words = String(app.fullName || '').trim().split(/\s+/).filter(Boolean);
    const hasParts = !!(app.firstName || app.surname);
    const nm = {
      first: hasParts ? app.firstName : words[0] || '',
      middle: hasParts ? app.middleName : words.slice(1, -1).join(' '),
      surname: hasParts ? app.surname : (words.length > 1 ? words[words.length - 1] : '')
    };

    body.innerHTML = `
      ${app.passportPhotoUrl ? `<div class="text-center" style="margin-bottom:16px;"><img src="${resolveUploadUrl(app.passportPhotoUrl)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" style="width:64px;height:64px;border-radius:14px;object-fit:cover;border:2px solid var(--line);" alt=""></div>` : ''}
      <div class="form-row cols-3">${editField('First Name *', 'firstName', nm.first)}${editField('Middle Name', 'middleName', nm.middle)}${editField('Surname *', 'surname', nm.surname)}</div>
      <div class="form-row">${editField('Email', 'email', app.email)}${editField('Phone', 'phone', app.phone)}</div>
      <div class="form-row">${editField('Course', 'course', app.course)}</div>
      <div class="form-row">
        <div class="form-field"><label>Training Mode</label>
          <select class="form-control" id="edit_deliveryMode">
            <option value="online" ${app.deliveryMode !== 'physical' ? 'selected' : ''}>Online Training</option>
            <option value="physical" ${app.deliveryMode === 'physical' ? 'selected' : ''}>Physical Training</option>
          </select>
        </div>
        ${editField('Gender', 'gender', app.gender)}
      </div>
      <div class="form-row">${editField('Nationality', 'nationality', app.nationality)}${editField('State of Origin', 'state', app.state)}</div>
      <div class="form-row">${editField('LGA', 'lga', app.lga)}${editField('NIN', 'nin', app.nin)}</div>
      <div class="form-row">${editField('Qualification', 'qualification', app.qualification)}${editField('Course Cost (₦)', 'courseCost', app.courseCost)}</div>
      <div class="form-row">${editField('Current Learning Stage', 'currentStage', app.currentStage)}</div>
      ${editField('Address', 'address', app.address)}
      <div id="editApplicationMsg" class="pill pill-coral" style="display:none;width:100%;box-sizing:border-box;padding:12px 16px;margin-bottom:16px;"></div>
      <button class="btn btn-primary btn-block" id="saveEditBtn"><i class="bi bi-check2-circle"></i> Save Changes</button>`;

    document.querySelector('#saveEditBtn').addEventListener('click', async () => {
      const fields = ['firstName', 'middleName', 'surname', 'email', 'phone', 'course', 'deliveryMode', 'gender', 'nationality', 'state', 'lga', 'nin', 'qualification', 'address', 'courseCost', 'currentStage'];
      const payload = {};
      fields.forEach(f => payload[f] = document.querySelector(`#edit_${f}`).value);

      const btn = document.querySelector('#saveEditBtn');
      btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
      try {
        await PGCC_AUTH.apiFetch(`/applications/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
        PGCC_UI.toast('Applicant details updated', 'bi-check2-circle');
        document.querySelector('#editApplicationModal').classList.remove('open');
        loadApplications();
      } catch (err) {
        document.querySelector('#editApplicationMsg').textContent = err.message;
        document.querySelector('#editApplicationMsg').style.display = 'block';
      }
      btn.disabled = false; btn.innerHTML = '<i class="bi bi-check2-circle"></i> Save Changes';
    });

    document.querySelector('#editApplicationModal').classList.add('open');
  }

  function detailRow(label, value) {
    return `<div><span class="muted" style="font-size:11.5px;text-transform:uppercase;letter-spacing:0.04em;display:block;margin-bottom:2px;">${label}</span><b style="font-size:14px;">${value || '—'}</b></div>`;
  }
  function generatePasskeyClientSide() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rnd = len => Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    return `${rnd(4)}-${rnd(2)}-${rnd(3)}-${rnd(4)}`;
  }

  async function approveLive(applicationId) {
    const officialEmail = document.querySelector('#officialEmailInput').value.trim();
    const passkey = document.querySelector('#passkeyInput').value.trim();
    if (!officialEmail) { PGCC_UI.toast('Enter an official email first', 'bi-exclamation-circle'); return; }
    const btn = document.querySelector('#confirmApproveBtn');
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Approving…';
    try {
      await PGCC_AUTH.apiFetch(`/applications/${applicationId}/approve`, { method: 'POST', body: JSON.stringify({ officialEmail, passkey: passkey || undefined }) });
      PGCC_UI.toast('Approved — payment link emailed to the applicant', 'bi-check2-circle');
      document.querySelector('#reviewApplicationModal').classList.remove('open');
      loadApplications(); loadOverview();
    } catch (err) {
      PGCC_UI.toast('Approval failed: ' + err.message, 'bi-exclamation-triangle');
      btn.disabled = false; btn.innerHTML = '<i class="bi bi-check2-circle"></i> Approve & Send Payment Link';
    }
  }
  async function rejectLive(applicationId) {
    try {
      await PGCC_AUTH.apiFetch(`/applications/${applicationId}/reject`, { method: 'POST' });
      PGCC_UI.toast('Application declined', 'bi-x-circle');
      document.querySelector('#reviewApplicationModal').classList.remove('open');
      loadApplications();
    } catch (err) {
      PGCC_UI.toast('Could not update: ' + err.message, 'bi-exclamation-triangle');
    }
  }

  /* =========================================================
     MANAGE COURSES + COURSE EDITOR (modules/lessons)
     ========================================================= */
  let currentEditingCourseId = null;
  let lessonQuill = null;
  let currentLessonTarget = null; // { moduleId, lessonId|null }

  async function loadCourses() {
    try {
      liveCourses = await PGCC_AUTH.apiFetch('/courses/admin/all');
    } catch (err) {
      console.warn('Could not load courses:', err.message);
      liveCourses = null;
    }
    renderCoursesGrid();
    loadExams(); // the Exams list shows each course's module count
  }

  let activeCourseFilter = 'all';
  const courseModeOf = c => (c.deliveryMode === 'physical' || c.deliveryMode === 'both' ? c.deliveryMode : 'online');
  function renderCoursesGrid() {
    const grid = document.querySelector('#adminCoursesGrid');
    if (!grid) return;
    if (!Array.isArray(liveCourses)) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Courses could not be loaded</h4><p class="muted">Please refresh the page.</p></div>';
      return;
    }
    const allCourses = liveCourses;
    const isLive = Array.isArray(liveCourses);
    // Online / Physical also list the courses offered both ways.
    const courses = allCourses.filter(c => activeCourseFilter === 'all' || courseModeOf(c) === activeCourseFilter || (courseModeOf(c) === 'both' && activeCourseFilter !== 'both'));
    grid.innerHTML = courses.map(c => `
      <div class="card">
        <div class="thumb" style="aspect-ratio:16/10;overflow:hidden;position:relative;">
          <img src="${resolveImg(c.image || c.img)}" onerror="${ONERR}" style="width:100%;height:100%;object-fit:cover;" alt="">
          ${isLive ? `<span class="pill ${c.status === 'published' ? 'pill-green' : 'pill-amber'}" style="position:absolute;top:10px;left:10px;">${c.status === 'published' ? 'Published' : (c.lastEditedBy?.role === 'instructor' ? 'Tutor change — Pending Approval' : 'Draft — Pending Approval')}</span>` : ''}
          <span class="pill ${{ physical: 'pill-amber', both: 'pill-green' }[courseModeOf(c)] || 'pill-sky'}" style="position:absolute;top:10px;right:10px;">${{ physical: '<i class="bi bi-building"></i> Physical', both: '<i class="bi bi-laptop"></i><i class="bi bi-building"></i> Online &amp; Physical' }[courseModeOf(c)] || '<i class="bi bi-laptop"></i> Online'}</span>
        </div>
        <div class="course-body">
          <span class="course-cat">${c.category || c.cat || '—'}</span>
          <h3 style="font-size:16px;">${c.title}</h3>
          <p class="muted" style="font-size:13px;">${c.duration || '—'} · ${c.price || '—'}</p>
          <div class="row-actions" style="flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" data-edit-course="${c._id || c.id}" ${isLive ? '' : 'disabled title="Connect the backend to edit"'}><i class="bi bi-pencil"></i> Edit</button>
            ${isLive ? (c.status === 'published'
              ? `<button class="btn btn-outline btn-sm" data-unpublish-course="${c._id}"><i class="bi bi-eye-slash"></i> Unpublish</button>`
              : `<button class="btn btn-primary btn-sm" data-publish-course="${c._id}"><i class="bi bi-check2-circle"></i> Approve &amp; Publish</button>`) : ''}
            <button class="icon-btn" data-delete-course="${c._id || c.id}" ${isLive ? '' : 'disabled'}><i class="bi bi-trash3"></i></button>
          </div>
        </div>
      </div>`).join('');

    grid.querySelectorAll('[data-edit-course]').forEach(btn => btn.addEventListener('click', () => openCourseEditor(btn.dataset.editCourse)));
    grid.querySelectorAll('[data-publish-course]').forEach(btn => btn.addEventListener('click', async () => {
      try {
        await PGCC_AUTH.apiFetch(`/courses/${btn.dataset.publishCourse}/publish`, { method: 'POST' });
        PGCC_UI.toast('Course approved and published — now visible to students and the public site', 'bi-check2-circle');
        loadCourses();
      } catch (err) { PGCC_UI.toast('Could not publish: ' + err.message, 'bi-exclamation-triangle'); }
    }));
    grid.querySelectorAll('[data-unpublish-course]').forEach(btn => btn.addEventListener('click', async () => {
      try {
        await PGCC_AUTH.apiFetch(`/courses/${btn.dataset.unpublishCourse}/unpublish`, { method: 'POST' });
        PGCC_UI.toast('Course unpublished', 'bi-eye-slash');
        loadCourses();
      } catch (err) { PGCC_UI.toast('Could not unpublish: ' + err.message, 'bi-exclamation-triangle'); }
    }));
    grid.querySelectorAll('[data-delete-course]').forEach(btn => btn.addEventListener('click', async () => {
      if (!confirm('Delete this course? This cannot be undone.')) return;
      try {
        await PGCC_AUTH.apiFetch(`/courses/${btn.dataset.deleteCourse}`, { method: 'DELETE' });
        PGCC_UI.toast('Course deleted', 'bi-trash3');
        loadCourses();
      } catch (err) { PGCC_UI.toast('Could not delete: ' + err.message, 'bi-exclamation-triangle'); }
    }));

    populateManualCourseSelect();
  }

  // Keeps the walk-in registration course list in sync with the catalog, and
  // filtered to the chosen training mode so physical/online students can't
  // accidentally be enrolled into the wrong kind of course.
  function populateManualCourseSelect() {
    const sel = document.querySelector('#addStudentCourseSelect');
    if (!sel) return;
    const mode = document.querySelector('#addStudentDeliveryModeSelect')?.value || 'online';
    const previous = sel.value;
    // Only live courses: a student put on a draft course would find nothing in their portal.
    const all = (liveCourses || []).filter(c => c.status === 'published');
    const matching = all.filter(c => courseModeOf(c) === mode || courseModeOf(c) === 'both');
    sel.innerHTML = (matching.length ? matching : all).map(c => `<option>${c.title}</option>`).join('');
    if (matching.some(c => c.title === previous)) sel.value = previous;
  }
  document.querySelector('#addStudentDeliveryModeSelect')?.addEventListener('change', populateManualCourseSelect);
  function resolveImg(src) {
    if (!src) return FALLBACK_IMG;
    if (src.startsWith('/uploads/')) return API_BASE_URL.replace('/api', '') + src;
    return src;
  }

  document.querySelectorAll('.chip[data-course-filter]').forEach(chip => chip.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-course-filter]').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    activeCourseFilter = chip.dataset.courseFilter;
    renderCoursesGrid();
  }));

  document.querySelector('#addCourseBtn')?.addEventListener('click', () => openCourseEditor(null));

  function openCourseEditor(id) {
    currentEditingCourseId = id;
    const isNew = !id;
    document.querySelector('#courseEditorTitle').textContent = isNew ? 'Add Course' : 'Edit Course';
    document.querySelector('#courseStructureWrap').style.display = isNew ? 'none' : 'block';

    if (isNew) {
      ['courseTitleInput', 'courseCategoryInput', 'courseDurationInput', 'coursePriceInput', 'courseDescriptionInput'].forEach(fid => document.querySelector(`#${fid}`).value = '');
      document.querySelector('#courseLevelInput').value = 'Beginner';
      document.querySelector('#courseDeliveryModeInput').value = 'online';
      document.querySelector('#courseCodingInput').checked = false;
      document.querySelector('#courseWeightModulesInput').value = 30;
      document.querySelector('#courseWeightModuleExamsInput').value = 40;
      document.querySelector('#courseWeightFinalInput').value = 30;
      document.querySelector('#courseStatusBanner').style.display = 'none';
    } else {
      const course = liveCourses.find(c => c._id === id);
      document.querySelector('#courseTitleInput').value = course.title || '';
      document.querySelector('#courseCategoryInput').value = course.category || '';
      document.querySelector('#courseDurationInput').value = course.duration || '';
      document.querySelector('#coursePriceInput').value = course.price || '';
      document.querySelector('#courseLevelInput').value = course.level || 'Beginner';
      document.querySelector('#courseDeliveryModeInput').value = course.deliveryMode || 'online';
      document.querySelector('#courseCodingInput').checked = !!course.codingCourse;
      document.querySelector('#courseDescriptionInput').value = course.description || '';
      document.querySelector('#courseWeightModulesInput').value = course.gradeWeights?.modules ?? 30;
      document.querySelector('#courseWeightModuleExamsInput').value = course.gradeWeights?.moduleExams ?? 40;
      document.querySelector('#courseWeightFinalInput').value = course.gradeWeights?.finalExam ?? 30;
      renderModules(course);
      renderCourseStatusBanner(course);
    }
    document.querySelectorAll('.dash-section').forEach(s => s.classList.toggle('active', s.id === 'course-editor'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCourseStatusBanner(course) {
    const banner = document.querySelector('#courseStatusBanner');
    banner.style.display = 'block';
    if (course.status === 'published') {
      banner.innerHTML = `<div class="flex items-center justify-between" style="flex-wrap:wrap;gap:12px;"><span class="pill pill-green"><i class="bi bi-check2-circle"></i> Published — visible to students and the public site</span><button class="btn btn-outline btn-sm" id="bannerUnpublishBtn"><i class="bi bi-eye-slash"></i> Unpublish</button></div>`;
      document.querySelector('#bannerUnpublishBtn').addEventListener('click', async () => {
        await PGCC_AUTH.apiFetch(`/courses/${course._id}/unpublish`, { method: 'POST' });
        PGCC_UI.toast('Course unpublished', 'bi-eye-slash');
        loadCourses(); openCourseEditor(course._id);
      });
    } else {
      const ed = course.lastEditedBy;
      const byTutor = ed && ed.role === 'instructor';
      banner.innerHTML = `<div class="flex items-center justify-between" style="flex-wrap:wrap;gap:12px;"><span class="pill pill-amber"><i class="bi bi-hourglass-split"></i> Draft — not visible to students or the public site yet</span><button class="btn btn-primary btn-sm" id="bannerPublishBtn"><i class="bi bi-check2-circle"></i> Approve &amp; Publish</button></div>${ed?.name ? `<p style="margin:10px 0 0;font-size:13px;" class="${byTutor ? '' : 'muted'}">${byTutor ? '<i class="bi bi-person-workspace"></i> <b>Changed by tutor ' + escHtml(ed.name) + '</b>' : 'Last changed by ' + escHtml(ed.name)} on ${new Date(ed.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.${byTutor ? ' Review the modules and lessons below, then approve.' : ''}</p>` : ''}`;
      document.querySelector('#bannerPublishBtn').addEventListener('click', async () => {
        await PGCC_AUTH.apiFetch(`/courses/${course._id}/publish`, { method: 'POST' });
        PGCC_UI.toast('Course approved and published', 'bi-check2-circle');
        loadCourses(); openCourseEditor(course._id);
      });
    }
  }

  document.querySelector('#courseDetailsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('title', document.querySelector('#courseTitleInput').value);
    fd.append('category', document.querySelector('#courseCategoryInput').value);
    fd.append('deliveryMode', document.querySelector('#courseDeliveryModeInput').value);
    fd.append('codingCourse', document.querySelector('#courseCodingInput').checked ? 'true' : 'false');
    fd.append('duration', document.querySelector('#courseDurationInput').value);
    fd.append('price', document.querySelector('#coursePriceInput').value);
    fd.append('level', document.querySelector('#courseLevelInput').value);
    fd.append('description', document.querySelector('#courseDescriptionInput').value);
    fd.append('weightModules', document.querySelector('#courseWeightModulesInput').value);
    fd.append('weightModuleExams', document.querySelector('#courseWeightModuleExamsInput').value);
    fd.append('weightFinalExam', document.querySelector('#courseWeightFinalInput').value);
    const imageFile = document.querySelector('#courseImageInput').files[0];
    if (imageFile) fd.append('image', imageFile);

    const btn = document.querySelector('#saveCourseDetailsBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const token = PGCC_AUTH.token();
      const isNew = !currentEditingCourseId;
      const url = isNew ? `${API_BASE_URL}/courses` : `${API_BASE_URL}/courses/${currentEditingCourseId}`;
      const res = await fetch(url, { method: isNew ? 'POST' : 'PUT', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const course = await res.json();
      if (!res.ok) throw new Error(course.error || 'Save failed.');

      currentEditingCourseId = course._id;
      PGCC_UI.toast('Course details saved as a draft — approve & publish when ready', 'bi-check2-circle');
      document.querySelector('#courseEditorTitle').textContent = 'Edit Course';
      document.querySelector('#courseStructureWrap').style.display = 'block';
      renderModules(course);
      renderCourseStatusBanner(course);
      loadCourses();
    } catch (err) {
      PGCC_UI.toast('Could not save: ' + err.message, 'bi-exclamation-triangle');
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  function renderModules(course) {
    const host = document.querySelector('#modulesList');
    const rmBtn = document.querySelector('#reorderModulesBtn');
    if (rmBtn) {
      rmBtn.style.display = (course.modules || []).length > 1 ? '' : 'none';
      rmBtn.onclick = () => PGCC_BULK_LESSONS.reorderModules({
        courseId: course._id, modules: course.modules,
        onDone: (updated) => {
          liveCourses = (liveCourses || []).map(c => c._id === updated._id ? updated : c);
          renderModules(updated); renderCourseStatusBanner(updated); loadCourses();
        }
      });
    }
    if (!course.modules || !course.modules.length) {
      host.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-collection"></i></div><h4>No modules yet</h4><p class="muted">Add your first module to start building this course.</p></div>`;
      return;
    }
    host.innerHTML = course.modules.map(m => `
      <div class="panel" style="background:var(--paper-2);margin-bottom:14px;">
        <div class="flex justify-between items-center" style="margin-bottom:8px;flex-wrap:wrap;gap:8px;">
          <div class="flex items-center gap-8" style="flex-wrap:wrap;">
            <b>${m.title}</b>
            <span class="pill pill-outline" style="font-size:11px;"><i class="bi bi-calendar-week"></i> Week ${m.unlockWeek || 1}</span>
            ${m.quiz?.enabled
              ? `<span class="pill pill-green" style="font-size:11px;"><i class="bi bi-patch-question"></i> Quiz: ${m.quiz.questionPool?.length || 0} questions · Pass ${m.quiz.passScore || 80}%</span>`
              : `<span class="pill pill-outline" style="font-size:11px;"><i class="bi bi-patch-question"></i> No quiz</span>`}
          </div>
          <div class="row-actions">
            <button class="icon-btn" data-edit-module="${m._id}" title="Edit module"><i class="bi bi-pencil"></i></button>
            <button class="icon-btn" data-quiz-module="${m._id}" title="Manage quiz"><i class="bi bi-patch-question"></i></button>
            ${m.lessons.length > 1 ? `<button class="btn btn-outline btn-sm" data-reorder-lessons="${m._id}" title="Change the order of this module's lessons"><i class="bi bi-sort-numeric-down"></i> Reorder</button>` : ''}
            <button class="btn btn-outline btn-sm" data-bulk-lessons="${m._id}" title="Upload several lesson files at once"><i class="bi bi-files"></i> Upload many</button>
            <button class="icon-btn" data-add-lesson="${m._id}" title="Add lesson"><i class="bi bi-plus-lg"></i></button>
            <button class="icon-btn" data-delete-module="${m._id}" title="Delete module"><i class="bi bi-trash3"></i></button>
          </div>
        </div>
        ${m.lessons.length ? m.lessons.map(l => `
          <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-${iconForType(l.contentType)}"></i></div>
          <div class="body"><b>${l.title}</b><span>${isWordLessonClient(l) ? 'Word document' : l.contentType}${l.processedAt ? ' · <span class="pill pill-sky" style="font-size:10.5px;padding:2px 8px;"><i class="bi bi-pencil-square"></i> edited</span>' : ''}</span></div>
          <div class="row-actions">${isWordLessonClient(l) ? `<button class="btn btn-outline btn-sm" data-doc-lesson="${m._id}|${l._id}" title="See it as students do, and edit the content"><i class="bi bi-eye"></i> Preview &amp; Edit</button>` : ''}<button class="icon-btn" data-edit-lesson="${m._id}|${l._id}" title="Lesson settings / replace file"><i class="bi bi-pencil"></i></button><button class="icon-btn" data-delete-lesson="${m._id}|${l._id}"><i class="bi bi-trash3"></i></button></div></div>`).join('')
          : '<p class="muted" style="font-size:13px;">No lessons in this module yet.</p>'}
      </div>`).join('');

    host.querySelectorAll('[data-add-lesson]').forEach(btn => btn.addEventListener('click', () => openLessonEditor(btn.dataset.addLesson, null)));
    host.querySelectorAll('[data-reorder-lessons]').forEach(btn => btn.addEventListener('click', () => {
      const mod = course.modules.find(x => x._id === btn.dataset.reorderLessons);
      PGCC_BULK_LESSONS.reorder({
        courseId: currentEditingCourseId, moduleId: mod._id, moduleTitle: mod.title, lessons: mod.lessons,
        onDone: (updated) => {
          liveCourses = (liveCourses || []).map(c => c._id === updated._id ? updated : c);
          renderModules(updated); renderCourseStatusBanner(updated); loadCourses();
        }
      });
    }));
    host.querySelectorAll('[data-bulk-lessons]').forEach(btn => btn.addEventListener('click', () => {
      const mod = course.modules.find(x => x._id === btn.dataset.bulkLessons);
      PGCC_BULK_LESSONS.open({
        courseId: currentEditingCourseId, moduleId: mod._id, moduleTitle: mod.title,
        onDone: (updated) => {
          liveCourses = (liveCourses || []).map(c => c._id === updated._id ? updated : c);
          renderModules(updated); renderCourseStatusBanner(updated); loadCourses();
        }
      });
    }));
    host.querySelectorAll('[data-edit-lesson]').forEach(btn => btn.addEventListener('click', () => {
      const [moduleId, lessonId] = btn.dataset.editLesson.split('|');
      openLessonEditor(moduleId, lessonId);
    }));
    host.querySelectorAll('[data-doc-lesson]').forEach(btn => btn.addEventListener('click', () => {
      const [moduleId, lessonId] = btn.dataset.docLesson.split('|');
      const lesson = course.modules.find(x => x._id === moduleId)?.lessons.find(x => x._id === lessonId);
      if (!lesson) return;
      PGCC_DOC_EDITOR.open({
        courseId: currentEditingCourseId, moduleId, lesson,
        onSaved: (updated) => {
          if (!updated) return;
          liveCourses = (liveCourses || []).map(c => c._id === updated._id ? updated : c);
          renderModules(updated); renderCourseStatusBanner(updated); loadCourses();
        }
      });
    }));
    host.querySelectorAll('[data-edit-module]').forEach(btn => btn.addEventListener('click', () => openModuleEditor(btn.dataset.editModule)));
    host.querySelectorAll('[data-quiz-module]').forEach(btn => btn.addEventListener('click', () => openModuleQuiz(btn.dataset.quizModule)));
    host.querySelectorAll('[data-delete-module]').forEach(btn => btn.addEventListener('click', async () => {
      if (!confirm('Delete this module and all its lessons?')) return;
      const course = await PGCC_AUTH.apiFetch(`/courses/${currentEditingCourseId}/modules/${btn.dataset.deleteModule}`, { method: 'DELETE' });
      renderModules(course); renderCourseStatusBanner(course); loadCourses();
    }));
    host.querySelectorAll('[data-delete-lesson]').forEach(btn => btn.addEventListener('click', async () => {
      const [moduleId, lessonId] = btn.dataset.deleteLesson.split('|');
      if (!confirm('Delete this lesson?')) return;
      const course = await PGCC_AUTH.apiFetch(`/courses/${currentEditingCourseId}/modules/${moduleId}/lessons/${lessonId}`, { method: 'DELETE' });
      renderModules(course); renderCourseStatusBanner(course); loadCourses();
    }));
  }
  function iconForType(t) {
    return { text: 'file-text', video: 'play-circle', pdf: 'file-earmark-pdf', doc: 'file-earmark-word', zip: 'file-earmark-zip', ppt: 'file-earmark-slides' }[t] || 'file-text';
  }
  // Same rule as the server: a "doc" lesson, or any lesson whose file is a .docx.
  function isWordLessonClient(l) {
    return !!l.fileUrl && (l.contentType === 'doc' || /\.docx(?:$|\?)/i.test(l.fileName || '') || /\.docx(?:$|\?)/i.test(l.fileUrl || ''));
  }

  /* ---------- Add / Edit Module (title + drip unlock week) ---------- */
  let currentModuleTarget = null; // moduleId, or null for a new module
  document.querySelector('#addModuleBtn')?.addEventListener('click', () => openModuleEditor(null));

  function openModuleEditor(moduleId) {
    currentModuleTarget = moduleId;
    const isNew = !moduleId;
    document.querySelector('#moduleFormMsg').style.display = 'none';
    document.querySelector('#moduleEditTitle').textContent = isNew ? 'Add Module' : 'Edit Module';
    if (isNew) {
      document.querySelector('#moduleTitleInput').value = '';
      document.querySelector('#moduleUnlockWeekInput').value = 1;
    } else {
      const course = liveCourses.find(c => c._id === currentEditingCourseId);
      const mod = course.modules.find(m => m._id === moduleId);
      document.querySelector('#moduleTitleInput').value = mod.title;
      document.querySelector('#moduleUnlockWeekInput').value = mod.unlockWeek || 1;
    }
    document.querySelector('#moduleEditModal').classList.add('open');
  }

  document.querySelector('#saveModuleBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#moduleFormMsg');
    msg.style.display = 'none';
    const title = document.querySelector('#moduleTitleInput').value.trim();
    if (!title) { msg.textContent = 'A module title is required.'; msg.style.display = 'block'; return; }
    const unlockWeek = document.querySelector('#moduleUnlockWeekInput').value;

    const btn = document.querySelector('#saveModuleBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const isNew = !currentModuleTarget;
      const url = isNew
        ? `/courses/${currentEditingCourseId}/modules`
        : `/courses/${currentEditingCourseId}/modules/${currentModuleTarget}`;
      const course = await PGCC_AUTH.apiFetch(url, { method: isNew ? 'POST' : 'PUT', body: JSON.stringify({ title, unlockWeek }) });
      liveCourses = liveCourses.map(c => c._id === course._id ? course : c);
      renderModules(course); renderCourseStatusBanner(course); loadCourses();
      document.querySelector('#moduleEditModal').classList.remove('open');
      PGCC_UI.toast('Module saved', 'bi-check2-circle');
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* ---------- Module Quiz (question pool, shuffled per attempt) ---------- */
  let currentQuizModuleId = null;
  let quizQuestions = [];

  async function openModuleQuiz(moduleId) {
    currentQuizModuleId = moduleId;
    document.querySelector('#quizFormMsg').style.display = 'none';
    try {
      const quiz = await PGCC_AUTH.apiFetch(`/courses/${currentEditingCourseId}/modules/${moduleId}/quiz`);
      document.querySelector('#quizEnabledInput').checked = !!quiz.enabled;
      document.querySelector('#quizQuestionsPerAttemptInput').value = quiz.questionsPerAttempt || 10;
      document.querySelector('#quizPassScoreInput').value = quiz.passScore || 80;
      quizQuestions = (quiz.questionPool || []).map(q => ({ questionText: q.questionText, options: [...q.options], correctIndex: q.correctIndex }));
      renderQuizQuestions();
      document.querySelector('#moduleQuizModal').classList.add('open');
    } catch (err) {
      PGCC_UI.toast('Could not load quiz: ' + err.message, 'bi-exclamation-triangle');
    }
  }

  function renderQuizQuestions() {
    const host = document.querySelector('#quizQuestionsList');
    if (!quizQuestions.length) {
      host.innerHTML = `<p class="muted" style="font-size:13px;">No questions yet — add at least one before enabling the quiz.</p>`;
      return;
    }
    host.innerHTML = quizQuestions.map((q, i) => `
      <div class="panel" style="background:var(--paper-2);margin-bottom:12px;">
        <div class="flex justify-between items-center" style="margin-bottom:10px;">
          <b style="font-size:13px;">Question ${i + 1}</b>
          <button type="button" class="icon-btn" data-remove-q="${i}"><i class="bi bi-trash3"></i></button>
        </div>
        <div class="form-field"><textarea class="form-control" rows="2" data-q-text="${i}" placeholder="Question text">${q.questionText || ''}</textarea></div>
        <div class="grid grid-2" style="gap:10px;">
          ${[0, 1, 2, 3].map(oi => `
            <div class="flex items-center gap-8">
              <input type="radio" name="correct_${i}" data-q-correct="${i}" value="${oi}" ${Number(q.correctIndex) === oi ? 'checked' : ''}>
              <input class="form-control" data-q-opt="${i}|${oi}" placeholder="Option ${oi + 1}" value="${(q.options && q.options[oi]) || ''}" style="flex:1;">
            </div>`).join('')}
        </div>
      </div>`).join('');

    host.querySelectorAll('[data-remove-q]').forEach(btn => btn.addEventListener('click', () => {
      quizQuestions.splice(Number(btn.dataset.removeQ), 1);
      renderQuizQuestions();
    }));
    host.querySelectorAll('[data-q-text]').forEach(el => el.addEventListener('input', () => {
      quizQuestions[Number(el.dataset.qText)].questionText = el.value;
    }));
    host.querySelectorAll('[data-q-correct]').forEach(el => el.addEventListener('change', () => {
      quizQuestions[Number(el.dataset.qCorrect)].correctIndex = Number(el.value);
    }));
    host.querySelectorAll('[data-q-opt]').forEach(el => el.addEventListener('input', () => {
      const [qi, oi] = el.dataset.qOpt.split('|').map(Number);
      if (!quizQuestions[qi].options) quizQuestions[qi].options = ['', '', '', ''];
      quizQuestions[qi].options[oi] = el.value;
    }));
  }

  document.querySelector('#addQuizQuestionBtn')?.addEventListener('click', () => {
    quizQuestions.push({ questionText: '', options: ['', '', '', ''], correctIndex: 0 });
    renderQuizQuestions();
  });

  document.querySelector('#saveQuizBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#quizFormMsg');
    msg.style.display = 'none';
    const enabled = document.querySelector('#quizEnabledInput').checked;
    const incomplete = quizQuestions.some(q => !q.questionText?.trim() || !q.options || q.options.length !== 4 || q.options.some(o => !o?.trim()) || q.correctIndex === undefined || q.correctIndex === null);
    if (enabled && (!quizQuestions.length || incomplete)) {
      msg.textContent = 'Every question needs text, all 4 options filled in, and a marked correct answer before the quiz can be enabled.';
      msg.style.display = 'block';
      return;
    }

    const btn = document.querySelector('#saveQuizBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      await PGCC_AUTH.apiFetch(`/courses/${currentEditingCourseId}/modules/${currentQuizModuleId}/quiz`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled,
          questionPool: quizQuestions,
          questionsPerAttempt: Number(document.querySelector('#quizQuestionsPerAttemptInput').value) || 10,
          passScore: Number(document.querySelector('#quizPassScoreInput').value) || 80
        })
      });
      const course = await PGCC_AUTH.apiFetch(`/courses/${currentEditingCourseId}`);
      liveCourses = liveCourses.map(c => c._id === course._id ? course : c);
      renderModules(course);
      document.querySelector('#moduleQuizModal').classList.remove('open');
      PGCC_UI.toast('Quiz saved', 'bi-check2-circle');
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  let lessonPractice = null; // practice editor fields of the lesson form (coding courses)
  function openLessonEditor(moduleId, lessonId) {
    currentLessonTarget = { moduleId, lessonId };
    const isNew = !lessonId;
    document.querySelector('#lessonEditorTitle').textContent = isNew ? 'Add Lesson' : 'Edit Lesson';
    document.querySelector('#lessonTitleInput').value = '';
    document.querySelector('#lessonTypeSelect').value = 'text';
    document.querySelector('#lessonVideoInput').value = '';
    document.querySelector('#lessonFileHint').textContent = '';
    toggleLessonTypeFields('text');

    if (!lessonQuill) lessonQuill = initRichEditor('#lessonQuillEditor');
    lessonQuill.root.innerHTML = '';

    // Coding courses: practice editor fields (task + starter code).
    const editingCourse = liveCourses.find(c => c._id === currentEditingCourseId);
    if (!lessonPractice) lessonPractice = PGCC_PRACTICE.lessonFields(document.querySelector('#lessonPracticeHost'));
    lessonPractice.show(!!editingCourse?.codingCourse);
    lessonPractice.set({});

    if (!isNew) {
      const course = editingCourse;
      const mod = course.modules.find(m => m._id === moduleId);
      const lesson = mod.lessons.find(l => l._id === lessonId);
      document.querySelector('#lessonTitleInput').value = lesson.title;
      document.querySelector('#lessonTypeSelect').value = lesson.contentType;
      toggleLessonTypeFields(lesson.contentType);
      if (lesson.contentType === 'text') lessonQuill.root.innerHTML = lesson.richTextHtml || '';
      if (lesson.contentType === 'video') document.querySelector('#lessonVideoInput').value = lesson.videoUrl || '';
      lessonPractice.set(lesson.practice || {});
      if (lesson.fileName) document.querySelector('#lessonFileHint').textContent = `Current file: ${lesson.fileName}${lesson.processedAt ? ' — this lesson has been edited; uploading a new file replaces the edited version' : ''}`;
    }
    document.querySelector('#lessonEditorModal').classList.add('open');
  }

  document.querySelector('#lessonTypeSelect')?.addEventListener('change', (e) => toggleLessonTypeFields(e.target.value));
  function toggleLessonTypeFields(type) {
    document.querySelector('#lessonTextWrap').style.display = type === 'text' ? 'block' : 'none';
    document.querySelector('#lessonVideoWrap').style.display = type === 'video' ? 'block' : 'none';
    document.querySelector('#lessonFileWrap').style.display = ['pdf', 'doc', 'zip', 'ppt'].includes(type) ? 'block' : 'none';
    const input = document.querySelector('#lessonFileInput');
    const hint = document.querySelector('#lessonFileHint');
    const accept = { pdf: '.pdf,application/pdf', doc: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: '.zip', ppt: '.ppt,.pptx' };
    if (input) input.accept = accept[type] || '';
    const DOC_HINT = 'Students read it inside their portal with the same fonts, colours and images — they cannot download, copy or print it. Must be .docx (in Word: File → Save As → Word Document).';
    if (hint && type === 'doc' && !hint.textContent.startsWith('Current file')) hint.textContent = DOC_HINT;
    else if (hint && type !== 'doc' && hint.textContent === DOC_HINT) hint.textContent = '';
  }

  document.querySelector('#saveLessonBtn')?.addEventListener('click', async () => {
    const { moduleId, lessonId } = currentLessonTarget;
    const type = document.querySelector('#lessonTypeSelect').value;
    const fd = new FormData();
    fd.append('title', document.querySelector('#lessonTitleInput').value);
    fd.append('contentType', type);
    if (type === 'text') fd.append('richTextHtml', lessonQuill.root.innerHTML);
    if (type === 'video') fd.append('videoUrl', document.querySelector('#lessonVideoInput').value);
    const file = document.querySelector('#lessonFileInput').files[0];
    if (file) fd.append('file', file);
    if (liveCourses.find(c => c._id === currentEditingCourseId)?.codingCourse) lessonPractice.appendTo(fd);

    const btn = document.querySelector('#saveLessonBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const token = PGCC_AUTH.token();
      const isNew = !lessonId;
      const url = isNew
        ? `${API_BASE_URL}/courses/${currentEditingCourseId}/modules/${moduleId}/lessons`
        : `${API_BASE_URL}/courses/${currentEditingCourseId}/modules/${moduleId}/lessons/${lessonId}`;
      const res = await fetch(url, { method: isNew ? 'POST' : 'PUT', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const course = await res.json();
      if (!res.ok) throw new Error(course.error || 'Save failed.');
      liveCourses = liveCourses.map(c => c._id === course._id ? course : c);
      renderModules(course);
      renderCourseStatusBanner(course);
      loadCourses();
      document.querySelector('#lessonEditorModal').classList.remove('open');
      PGCC_UI.toast('Lesson saved', 'bi-check2-circle');
    } catch (err) {
      PGCC_UI.toast('Could not save lesson: ' + err.message, 'bi-exclamation-triangle');
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     ANNOUNCEMENTS / NEWS
     ========================================================= */
  let newsQuill = null;
  let editingNewsId = null;

  async function loadAnnouncements() {
    try {
      liveAnnouncements = await fetch(`${API_BASE_URL}/announcements`).then(r => r.json());
    } catch (err) {
      console.warn('Could not load announcements:', err.message);
      liveAnnouncements = null;
    }
    renderAdminNews();
  }
  function renderAdminNews() {
    const grid = document.querySelector('#adminNewsGrid');
    if (!grid) return;
    const isLive = Array.isArray(liveAnnouncements);
    const items = liveAnnouncements || [];
    if (!items.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-${isLive ? 'newspaper' : 'wifi-off'}"></i></div><h4>${isLive ? 'No news posted yet' : 'News could not be loaded'}</h4><p class="muted">${isLive ? 'Articles you add appear on the News page and in every student\'s Announcements.' : 'Please refresh the page.'}</p></div>`;
      return;
    }
    grid.innerHTML = items.map((n, i) => `
      <div class="card">
        <div class="thumb" style="aspect-ratio:16/10;overflow:hidden;"><img src="${resolveImg(n.image || n.img)}" onerror="${ONERR}" style="width:100%;height:100%;object-fit:cover;" alt=""></div>
        <div class="course-body">
          <span class="course-cat">${n.category || n.cat} · ${isLive ? new Date(n.createdAt).toLocaleDateString() : n.date}</span>
          <h3 style="font-size:16px;">${n.title}</h3>
          <p class="muted" style="font-size:13px;">${n.excerpt}</p>
          <div class="row-actions">
            <button class="icon-btn" data-edit-news="${isLive ? n._id : i}" ${isLive ? '' : 'disabled'}><i class="bi bi-pencil"></i></button>
            <button class="icon-btn" data-del-news="${isLive ? n._id : i}"><i class="bi bi-trash3"></i></button>
          </div>
        </div>
      </div>`).join('');

    grid.querySelectorAll('[data-edit-news]').forEach(btn => btn.addEventListener('click', () => openNewsModal(btn.dataset.editNews)));
    grid.querySelectorAll('[data-del-news]').forEach(btn => btn.addEventListener('click', async () => {
      if (!confirm('Delete this article?')) return;
      try {
        await PGCC_AUTH.apiFetch(`/announcements/${btn.dataset.delNews}`, { method: 'DELETE' });
        PGCC_UI.toast('Article removed', 'bi-trash3');
        loadAnnouncements();
      } catch (err) { PGCC_UI.toast('Could not delete: ' + err.message, 'bi-exclamation-triangle'); }
    }));
  }

  document.querySelector('#newArticleBtn')?.addEventListener('click', () => openNewsModal(null));

  function openNewsModal(id) {
    editingNewsId = id;
    document.querySelector('#newsModalTitle').textContent = id ? 'Edit Article' : 'New Article';
    document.querySelector('#newsTitleInput').value = '';
    document.querySelector('#newsExcerptInput').value = '';
    document.querySelector('#newsCategoryInput').value = 'Notice';
    document.querySelector('#newsFormMsg').style.display = 'none';
    if (!newsQuill) newsQuill = initRichEditor('#newsQuillEditor');
    newsQuill.root.innerHTML = '';

    if (id && Array.isArray(liveAnnouncements)) {
      const a = liveAnnouncements.find(x => x._id === id);
      document.querySelector('#newsTitleInput').value = a.title;
      document.querySelector('#newsExcerptInput').value = a.excerpt || '';
      document.querySelector('#newsCategoryInput').value = a.category || 'Notice';
      newsQuill.root.innerHTML = a.bodyHtml || '';
    }
    document.querySelector('#addNewsModal').classList.add('open');
  }

  document.querySelector('#saveNewsBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#newsFormMsg');
    msg.style.display = 'none';
    const title = document.querySelector('#newsTitleInput').value.trim();
    if (!title) { msg.textContent = 'Title is required.'; msg.style.display = 'block'; return; }

    const fd = new FormData();
    fd.append('title', title);
    fd.append('excerpt', document.querySelector('#newsExcerptInput').value);
    fd.append('category', document.querySelector('#newsCategoryInput').value);
    fd.append('bodyHtml', newsQuill.root.innerHTML);
    const imageFile = document.querySelector('#newsImageInput').files[0];
    if (imageFile) fd.append('image', imageFile);
    const attachmentFile = document.querySelector('#newsAttachmentInput').files[0];
    if (attachmentFile) fd.append('attachment', attachmentFile);

    const btn = document.querySelector('#saveNewsBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Publishing…';
    try {
      const token = PGCC_AUTH.token();
      const url = editingNewsId ? `${API_BASE_URL}/announcements/${editingNewsId}` : `${API_BASE_URL}/announcements`;
      const res = await fetch(url, { method: editingNewsId ? 'PUT' : 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Publish failed.');
      PGCC_UI.toast('Article published', 'bi-newspaper');
      document.querySelector('#addNewsModal').classList.remove('open');
      loadAnnouncements();
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     MY PROFILE
     ========================================================= */
  document.querySelector('#profileNameInput').value = PGCC_UI.user.name || '';
  document.querySelector('#profileEmailInput').value = PGCC_AUTH.session()?.email || '';
  document.querySelector('#profileImagePreview').src = PGCC_UI.user.avatar || FALLBACK_IMG;
  document.querySelector('#profileImagePreview').setAttribute('data-user-avatar', ''); // keeps this in sync automatically once the real photo loads
  document.querySelector('#profileImagePreview').onerror = function () { this.onerror = null; this.src = FALLBACK_IMG; };

  document.querySelector('#profileImageBtn')?.addEventListener('click', () => document.querySelector('#profileImageInput').click());
  document.querySelector('#profileImageInput')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    document.querySelector('#profileImagePreview').src = URL.createObjectURL(file);
  });
  document.querySelector('#profileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.querySelector('#profileFormMsg');
    msg.style.display = 'none';
    const fd = new FormData();
    fd.append('name', document.querySelector('#profileNameInput').value);
    const file = document.querySelector('#profileImageInput').files[0];
    if (file) fd.append('image', file);

    const btn = e.target.querySelector('button[type="submit"]');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const token = PGCC_AUTH.token();
      const res = await fetch(`${API_BASE_URL}/admin/profile`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const admin = await res.json();
      if (!res.ok) throw new Error(admin.error || 'Save failed.');

      // Update everywhere this could be shown, right now, without needing a reload.
      PGCC_UI.user.name = admin.name;
      if (admin.profileImage) PGCC_UI.user.avatar = resolveUploadUrl(admin.profileImage);
      const s = PGCC_AUTH.session();
      s.name = admin.name;
      s.profileImage = admin.profileImage || '';
      localStorage.setItem(PGCC_AUTH.activeKey, JSON.stringify(s));
      PGCC_UI.fillUser();
      document.querySelector('#profileImagePreview').src = PGCC_UI.user.avatar || FALLBACK_IMG;

      msg.className = 'pill pill-green';
      msg.textContent = 'Profile updated successfully.';
      msg.style.display = 'block';
    } catch (err) {
      msg.className = 'pill pill-coral';
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     WEBSITE SETTINGS
     ========================================================= */
  document.querySelectorAll('.settings-tabs button').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.settings-tabs button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.settings-pane').forEach(p => p.style.display = p.id === btn.dataset.pane ? 'block' : 'none');
    // The test account card has its own buttons.
    const isTest = btn.dataset.pane === 'paneTest';
    document.querySelector('#saveSettingsBtn').style.display = isTest ? 'none' : '';
    document.querySelector('#settingsMsg').style.display = 'none';
  }));

  async function loadSettings() {
    try {
      const s = await PGCC_AUTH.apiFetch('/admin/settings');
      document.querySelector('#setSchoolName').value = s.schoolName || '';
      document.querySelector('#setShortName').value = s.shortName || '';
      document.querySelector('#setAddress').value = s.address || '';
      document.querySelector('#setPhone').value = s.phone || '';
      document.querySelector('#setEmail').value = s.email || '';
      document.querySelector('#setPrimaryColor').value = s.primaryColor || '#17a34a';
      if (s.logoUrl) document.querySelector('#setLogoPreview').src = resolveUploadUrl(s.logoUrl);
      document.querySelector('#setEmailNotif').checked = !!s.emailNotifications;
      document.querySelector('#setSmsAlerts').checked = !!s.smsAlerts;
      document.querySelector('#setWeeklyDigest').checked = !!s.weeklyDigest;
      document.querySelector('#setTwoFactor').checked = !!s.twoFactorRequired;
      document.querySelector('#setAutoLogout').value = s.autoLogoutMinutes ?? 30;
    } catch (err) {
      console.warn('Could not load settings, form will use blank defaults until saved:', err.message);
    }
  }
  document.querySelector('#setLogoBtn')?.addEventListener('click', () => document.querySelector('#setLogoInput').click());
  document.querySelector('#setLogoInput')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) document.querySelector('#setLogoPreview').src = URL.createObjectURL(file);
  });
  document.querySelector('#settingsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.querySelector('#settingsMsg');
    msg.style.display = 'none';
    const fd = new FormData();
    fd.append('schoolName', document.querySelector('#setSchoolName').value);
    fd.append('shortName', document.querySelector('#setShortName').value);
    fd.append('address', document.querySelector('#setAddress').value);
    fd.append('phone', document.querySelector('#setPhone').value);
    fd.append('email', document.querySelector('#setEmail').value);
    fd.append('primaryColor', document.querySelector('#setPrimaryColor').value);
    fd.append('emailNotifications', document.querySelector('#setEmailNotif').checked);
    fd.append('smsAlerts', document.querySelector('#setSmsAlerts').checked);
    fd.append('weeklyDigest', document.querySelector('#setWeeklyDigest').checked);
    fd.append('twoFactorRequired', document.querySelector('#setTwoFactor').checked);
    fd.append('autoLogoutMinutes', document.querySelector('#setAutoLogout').value);
    const logoFile = document.querySelector('#setLogoInput').files[0];
    if (logoFile) fd.append('logo', logoFile);

    const btn = document.querySelector('#saveSettingsBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const token = PGCC_AUTH.token();
      const res = await fetch(`${API_BASE_URL}/admin/settings`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed.');
      msg.className = 'pill pill-green';
      msg.textContent = 'Settings saved successfully.';
      msg.style.display = 'block';
      PGCC_UI.toast('Settings saved', 'bi-check2-circle');
    } catch (err) {
      msg.className = 'pill pill-coral';
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });
  loadSettings();

  /* ---------- Test student account (Settings → Test Account) ---------- */
  const testEls = id => document.querySelector('#testStudent' + id);
  function showTestStudent(t) {
    const state = testEls('State');
    if (!state) return;
    if (t.exists) {
      state.className = 'pill pill-green';
      state.innerHTML = `<i class="bi bi-check-circle"></i> Test account ready — log in on the student login page as <b>${escHtml(t.email)}</b>. Currently viewing: <b>${escHtml(t.course || 'no course yet')}</b> (it can switch course from its dashboard).`;
      testEls('Name').value = t.name || '';
      testEls('Email').value = t.email || '';
      testEls('PassLabel').textContent = 'New password (leave blank to keep the current one)';
      testEls('Pass').required = false;
      testEls('Save').querySelector('span').textContent = 'Save changes';
      testEls('Delete').hidden = false;
    } else {
      state.className = 'pill pill-outline';
      state.textContent = 'No test account yet. Fill in the form to make one — you choose the password.';
      testEls('PassLabel').textContent = 'Password (at least 8 characters)';
      testEls('Pass').required = true;
      testEls('Save').querySelector('span').textContent = 'Create test account';
      testEls('Delete').hidden = true;
    }
    testEls('Pass').value = '';
  }
  async function loadTestStudent() {
    try { showTestStudent(await PGCC_AUTH.apiFetch('/admin/test-student')); }
    catch (err) { const s = testEls('State'); if (s) s.textContent = 'Could not load the test account: ' + err.message; }
  }
  testEls('Form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = testEls('Err'), btn = testEls('Save');
    err.style.display = 'none';
    btn.disabled = true;
    try {
      const t = await PGCC_AUTH.apiFetch('/admin/test-student', {
        method: 'PUT',
        body: JSON.stringify({ name: testEls('Name').value.trim(), email: testEls('Email').value.trim(), password: testEls('Pass').value })
      });
      showTestStudent(t);
      PGCC_UI.toast('Test account saved', 'bi-check-circle');
    } catch (ex) {
      err.textContent = ex.message; err.style.display = 'block';
    } finally { btn.disabled = false; }
  });
  testEls('Delete')?.addEventListener('click', async () => {
    if (!confirm('Remove the test account?\n\nIts login stops working, and everything it did (exam attempts, quiz attempts, assignment submissions, practice code) is deleted. This cannot be undone.')) return;
    try { showTestStudent(await PGCC_AUTH.apiFetch('/admin/test-student', { method: 'DELETE' })); PGCC_UI.toast('Test account removed', 'bi-trash3'); }
    catch (ex) { PGCC_UI.toast(ex.message, 'bi-exclamation-triangle'); }
  });
  loadTestStudent();

  /* =========================================================
     REPORTS + ANALYTICS — both driven by real computed data.
     Anything with no real tracking system yet (completion rate,
     satisfaction scores) has been removed rather than faked.
     ========================================================= */
  async function loadAnalytics() {
    let a = null;
    try {
      a = await PGCC_AUTH.apiFetch('/admin/analytics');
    } catch (err) {
      console.warn('Could not load analytics, showing zeros instead of fake numbers:', err.message);
    }
    renderReports(a);
    renderAnalyticsSummary(a);
  }

  function renderReports(a) {
    const reportHost = document.querySelector('#adminReportsGrid');
    if (reportHost) {
      if (a) {
        reportHost.innerHTML = `
          <div class="stat-card"><div class="top"><div class="ic g"><i class="bi bi-cash-stack"></i></div></div><b class="num">₦${a.totalRevenue.toLocaleString()}</b><span class="label">Total Revenue</span></div>
          <div class="stat-card"><div class="top"><div class="ic s"><i class="bi bi-credit-card"></i></div></div><b class="num">₦${a.onlineTotal.toLocaleString()}</b><span class="label">Online Payments</span></div>
          <div class="stat-card"><div class="top"><div class="ic a"><i class="bi bi-cash"></i></div></div><b class="num">₦${a.cashTotal.toLocaleString()}</b><span class="label">Cash Payments</span></div>`;
      } else {
        reportHost.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-bar-chart"></i></div><h4>Analytics unavailable</h4><p class="muted">Connect the backend to see real numbers here.</p></div>`;
      }
    }

    const revenueChart = document.querySelector('#revenueBars');
    if (revenueChart) {
      const months = a ? Object.entries(a.revenueByMonth) : [];
      if (!months.length) {
        revenueChart.innerHTML = `<p class="muted" style="font-size:13.5px;">No payments recorded yet.</p>`;
        return;
      }
      const max = Math.max(...months.map(([, v]) => v), 1);
      revenueChart.innerHTML = months.map(([label, val], i) => `
        <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:8px;">
          <div style="width:100%;height:160px;display:flex;align-items:flex-end;">
            <div title="₦${val.toLocaleString()}" style="width:100%;background:linear-gradient(180deg,var(--green-400),var(--green-700));border-radius:6px 6px 0 0;height:0%;transition:height 1s cubic-bezier(.22,1,.36,1) ${i*0.06}s;" data-h="${Math.round((val/max)*100)}"></div>
          </div>
          <span class="muted" style="font-size:11px;">${label}</span>
        </div>`).join('');
      requestAnimationFrame(() => { revenueChart.querySelectorAll('[data-h]').forEach(bar => bar.style.height = bar.dataset.h + '%'); });
    }
  }

  function renderAnalyticsSummary(a) {
    const analyticsHost = document.querySelector('#analyticsSummary');
    if (analyticsHost) {
      if (a) {
        analyticsHost.innerHTML = `
          <div class="stat-block"><b>${a.totalStudents.toLocaleString()}</b><span>Total Students</span></div>
          <div class="stat-block"><b>${a.totalInstructors}</b><span>Instructors</span></div>
          <div class="stat-block"><b>${a.totalCourses}</b><span>Active Courses</span></div>
          <div class="stat-block"><b>₦${a.totalRevenue.toLocaleString()}</b><span>Total Revenue</span></div>`;
      } else {
        analyticsHost.innerHTML = `<div class="stat-block"><b>—</b><span>Connect the backend for real numbers</span></div>`;
      }
    }
    const catHost = document.querySelector('#analyticsCategoryList');
    if (catHost) {
      const entries = a ? Object.entries(a.enrollmentByCourse) : [];
      catHost.innerHTML = entries.length ? entries.map(([course, count]) => `
        <div class="list-row"><div class="body"><b>${course}</b><span>${count} student${count === 1 ? '' : 's'}</span></div>
        <div class="meta" style="width:120px;"><div class="vine-bar"><div class="vine-bar-fill" data-target="${Math.min(100, count * 10)}"></div></div></div></div>`).join('')
        : '<p class="muted" style="font-size:13.5px;">No enrollments yet.</p>';
      PGCC_UI.animateVinesOnLoad();
    }
    const modeHost = document.querySelector('#analyticsModeList');
    if (modeHost) {
      const modes = a ? a.enrollmentByDeliveryMode : null;
      const total = modes ? modes.online + modes.physical : 0;
      modeHost.innerHTML = total ? `
        <div class="list-row"><div class="ic" style="background:#e4f2fb;color:#1f5f85;"><i class="bi bi-laptop"></i></div><div class="body"><b>Online Training</b><span>${modes.online} student${modes.online === 1 ? '' : 's'}</span></div>
        <div class="meta" style="width:120px;"><div class="vine-bar"><div class="vine-bar-fill" data-target="${Math.round((modes.online / total) * 100)}"></div></div></div></div>
        <div class="list-row"><div class="ic" style="background:#fdf1dc;color:var(--amber-ink);"><i class="bi bi-building"></i></div><div class="body"><b>Physical Training</b><span>${modes.physical} student${modes.physical === 1 ? '' : 's'}</span></div>
        <div class="meta" style="width:120px;"><div class="vine-bar"><div class="vine-bar-fill" data-target="${Math.round((modes.physical / total) * 100)}"></div></div></div></div>`
        : '<p class="muted" style="font-size:13.5px;">No enrollments yet.</p>';
      PGCC_UI.animateVinesOnLoad();
    }
    const ringHost = document.querySelector('#analyticsRing');
    if (ringHost) {
      if (a && a.totalStudents > 0) {
        const pctPaid = a.totalRevenue > 0 ? 100 : 0; // placeholder-free: just shows revenue exists or not
        ringHost.innerHTML = `<p class="muted" style="font-size:13px;">Completion-rate tracking isn't built yet — this will show real progress data once lesson completion is tracked per student.</p>`;
      } else {
        ringHost.innerHTML = `<p class="muted" style="font-size:13px;">No data yet.</p>`;
      }
    }
  }

  /* =========================================================
     CERTIFICATES (dummy data cleared — real issuance is a future phase)
     ========================================================= */
  const certAdminBody = document.querySelector('#adminCertificatesBody');
  if (certAdminBody) certAdminBody.innerHTML = `<tr><td colspan="4"><div class="empty-state"><div class="ic"><i class="bi bi-patch-check"></i></div><h4>No certificates issued yet</h4><p class="muted">Certificate issuance isn't wired up yet — this will populate once that system is built.</p></div></td></tr>`;

  /* ---------------- helpers ---------------- */
  function statusBadge(status) {
    const map = { active: ['on', 'Active'], graduated: ['on', 'Graduated'], suspended: ['off', 'Suspended'] };
    const [dot, label] = map[status] || ['wait', status];
    return `<span class="status-dot ${dot}"></span>${label}`;
  }

  /* =========================================================
     EXAMS (admin) — create/edit via paste-parsing, CSV/text import,
     or manual entry. Questions stay editable right up to save.
     ========================================================= */
  let currentExamId = null;
  let currentQuestions = [];

  const MODULE_EXAM_QUESTIONS = 20; // must match the server: a module exam's bank needs at least this many
  const QUESTIONS_SHOWN = 20;       // each student gets this many, picked at random (server/utils/examQuestions.js)
  /** "Each student gets 20 of 35, picked at random" — or all of them when the bank is small. */
  const bankNote = n => !n ? '' : n > QUESTIONS_SHOWN
    ? `Each student gets ${QUESTIONS_SHOWN} of these ${n}, picked at random and shuffled.`
    : `Each student gets all ${n}, in a shuffled order. Add more and each student gets a different ${QUESTIONS_SHOWN}.`;
  function examTypeCell(e) {
    if (e.kind === 'final') return '<span class="pill pill-sky" style="font-size:11px;"><i class="bi bi-trophy"></i> Final exam</span><br><span class="muted" style="font-size:11.5px;">After all modules</span>';
    if (e.moduleLabel) return `<span class="pill pill-outline" style="font-size:11px;">Module exam</span><br><span class="muted" style="font-size:11.5px;">After ${escHtml(e.moduleLabel)}</span>`;
    return `<span class="pill pill-amber" style="font-size:11px;">No module set</span><br><span class="muted" style="font-size:11.5px;">Edit to choose its module</span>`;
  }
  /** e.g. "5 of 20 module exams · final exam ✓" for a course's group header. */
  function examCoverage(courseTitle, list) {
    const course = (liveCourses || []).find(c => c.title === courseTitle);
    const withExam = list.filter(e => e.kind !== 'final' && e.moduleLabel).length;
    const hasFinal = list.some(e => e.kind === 'final');
    const modulePart = course ? `${withExam} of ${course.modules.length} module exam${course.modules.length === 1 ? '' : 's'}` : `${withExam} module exam${withExam === 1 ? '' : 's'}`;
    return `· ${modulePart} · ${hasFinal ? 'final exam ✓' : 'no final exam yet'}`;
  }
  async function loadExams() {
    const body = document.querySelector('#adminExamsBody');
    if (!body) return;
    try {
      const exams = await PGCC_AUTH.apiFetch('/exams');
      if (!exams.length) {
        body.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-pencil-square"></i></div><h4>No exams yet</h4></div></td></tr>`;
        return;
      }
      // Grouped by course (server already sorts this way) so exams read as
      // organized sections rather than one scattered flat list.
      const groups = {};
      exams.forEach(e => { (groups[e.course] = groups[e.course] || []).push(e); });

      body.innerHTML = Object.entries(groups).map(([course, list]) => `
        <tr class="group-header-row"><td colspan="6" style="background:var(--paper-2);padding:12px 16px;"><b style="font-size:12.5px;text-transform:uppercase;letter-spacing:0.04em;color:var(--green-700);"><i class="bi bi-collection"></i> ${escHtml(course)}</b> <span class="muted" style="font-size:12px;">${examCoverage(course, list)}</span></td></tr>
        ${list.map(e => `
        <tr><td><b>${escHtml(e.title)}</b><br>${e.status === 'draft' ? `<span class="pill pill-amber" style="font-size:10.5px;">Awaiting approval${e.lastEditedBy?.name ? ' · by ' + escHtml(e.lastEditedBy.name) : ''}</span>` : '<span class="pill pill-green" style="font-size:10.5px;">Live</span>'}</td><td>${escHtml(e.course)}</td><td>${e.durationMinutes} min</td><td>${e.questionCount}${e.questionCount > QUESTIONS_SHOWN ? `<br><span class="muted" style="font-size:11.5px;">${QUESTIONS_SHOWN} per student</span>` : ''}</td>
        <td>${examTypeCell(e)}</td>
        <td class="row-actions">${e.status === 'draft' ? `<button class="btn btn-primary btn-sm" data-approve-exam="${e._id}" title="Make this exam visible to students"><i class="bi bi-check2-circle"></i> Approve</button>` : ''}<button class="icon-btn" data-edit-exam="${e._id}" title="Review / edit"><i class="bi bi-pencil"></i></button><button class="icon-btn" data-delete-exam="${e._id}"><i class="bi bi-trash3"></i></button></td></tr>`).join('')}`).join('');
      body.querySelectorAll('[data-approve-exam]').forEach(btn => btn.addEventListener('click', async () => {
        try {
          await PGCC_AUTH.apiFetch(`/exams/${btn.dataset.approveExam}/publish`, { method: 'POST' });
          PGCC_UI.toast('Exam approved — students can see it now', 'bi-check2-circle');
          loadExams();
        } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
      }));

      body.querySelectorAll('[data-edit-exam]').forEach(btn => btn.addEventListener('click', () => openExamEditor(btn.dataset.editExam)));
      body.querySelectorAll('[data-delete-exam]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Delete this exam? All student attempts for it will be removed too.')) return;
        await PGCC_AUTH.apiFetch(`/exams/${btn.dataset.deleteExam}`, { method: 'DELETE' });
        PGCC_UI.toast('Exam deleted', 'bi-trash3');
        loadExams();
      }));
    } catch (err) {
      body.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-exclamation-triangle"></i></div><h4>Could not load — is the backend running?</h4></div></td></tr>`;
    }
  }

  async function openExamEditor(id) {
    currentExamId = id;
    currentQuestions = [];
    document.querySelector('#examEditorTitle').textContent = id ? 'Edit Exam' : 'Create Exam';
    document.querySelector('#examTitleInput').value = '';
    document.querySelector('#examDurationInput').value = 30;
    document.querySelector('#examKindInput').value = 'module';
    document.querySelector('#examPasteInput').value = '';
    document.querySelector('#examEditorMsg').style.display = 'none';

    const courseSel = document.querySelector('#examCourseSelectInput');
    courseSel.innerHTML = (liveCourses || []).map(c => `<option>${escHtml(c.title)}</option>`).join('');
    let selectedModuleId = '';

    if (id) {
      try {
        const exam = await PGCC_AUTH.apiFetch(`/exams/${id}`);
        document.querySelector('#examTitleInput').value = exam.title;
        document.querySelector('#examDurationInput').value = exam.durationMinutes;
        document.querySelector('#examKindInput').value = exam.kind === 'final' ? 'final' : 'module';
        selectedModuleId = exam.moduleId || '';
        courseSel.value = exam.course;
        currentQuestions = exam.questions.map(q => ({ ...q }));
      } catch (err) {
        PGCC_UI.toast('Could not load exam: ' + err.message, 'bi-exclamation-triangle');
      }
    }
    await fillExamModules(selectedModuleId);
    document.querySelectorAll('.dash-section').forEach(s => s.classList.toggle('active', s.id === 'exam-editor'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.querySelector('#addExamBtn')?.addEventListener('click', () => openExamEditor(null));

  /* Module list for the chosen course; modules that already have an exam are marked. */
  let examListCache = [];
  async function fillExamModules(selectedId = document.querySelector('#examModuleInput').value) {
    const title = document.querySelector('#examCourseSelectInput').value;
    const course = (liveCourses || []).find(c => c.title === title);
    const modules = course?.modules || [];
    try { examListCache = await PGCC_AUTH.apiFetch('/exams'); } catch (e) { /* keep the last list */ }
    const kindSel = document.querySelector('#examKindInput');
    const finalExists = examListCache.some(e => e.course === title && e.kind === 'final' && String(e._id) !== String(currentExamId));
    const finalOpt = kindSel.querySelector('option[value="final"]');
    finalOpt.textContent = finalExists ? 'Final exam — this course already has one' : 'Final exam — opens when every module is finished';
    finalOpt.disabled = finalExists;
    if (finalExists && kindSel.value === 'final') kindSel.value = 'module';
    const kind = kindSel.value;
    document.querySelector('#examModuleField').style.display = kind === 'final' ? 'none' : '';
    const taken = new Map(examListCache.filter(e => e.course === title && e.kind !== 'final' && e.moduleId && String(e._id) !== String(currentExamId)).map(e => [String(e.moduleId), e.title]));
    const sel = document.querySelector('#examModuleInput');
    sel.innerHTML = modules.length
      ? `<option value="">Choose a module…</option>` + modules.map((m, i) => `<option value="${m._id}" ${taken.has(String(m._id)) ? 'disabled' : ''}>Module ${i + 1}: ${escHtml(m.title)}${taken.has(String(m._id)) ? ' — has an exam' : ''}</option>`).join('')
      : '<option value="">This course has no modules yet</option>';
    if (selectedId && modules.some(m => String(m._id) === String(selectedId))) sel.value = selectedId;
    document.querySelector('#examModuleHint').textContent = modules.length ? `${taken.size} of ${modules.length} modules already have an exam.` : '';
    renderQuestionBank();
  }
  document.querySelector('#examCourseSelectInput')?.addEventListener('change', () => fillExamModules(''));
  document.querySelector('#examKindInput')?.addEventListener('change', () => fillExamModules());

  /* ---------- Parsing: numbered "1. Question / A. / B. / C. / D. / Correct Answer: X" format ---------- */
  function parseNumberedFormat(text) {
    const blocks = text.split(/\n(?=\s*\d+[.)])/).map(b => b.trim()).filter(Boolean);
    const parsed = [];
    blocks.forEach(block => {
      const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
      if (!lines.length) return;
      const questionText = lines[0].replace(/^\d+[.)]\s*/, '');
      const options = [];
      let correctIndex = -1;
      lines.slice(1).forEach(line => {
        const optMatch = line.match(/^([A-D])[.)]\s*(.+)$/i);
        if (optMatch) { options.push(optMatch[2].trim()); return; }
        const ansMatch = line.match(/correct\s*answer\s*:?\s*([A-D])/i);
        if (ansMatch) correctIndex = 'ABCD'.indexOf(ansMatch[1].toUpperCase());
      });
      if (questionText && options.length === 4 && correctIndex >= 0) {
        parsed.push({ questionText, options, correctIndex, imageUrl: '' });
      }
    });
    return parsed;
  }

  /* ---------- Parsing: pipe-delimited "Question | A | B | C | D | CorrectLetter" format ---------- */
  function parseDelimitedFormat(text) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const parsed = [];
    lines.forEach(line => {
      const parts = line.split('|').map(p => p.trim());
      if (parts.length < 6) return;
      const [questionText, a, b, c, d, answer] = parts;
      let correctIndex = 'ABCD'.indexOf(answer.toUpperCase());
      if (correctIndex === -1) correctIndex = [a, b, c, d].findIndex(o => o.toLowerCase() === answer.toLowerCase());
      if (questionText && correctIndex >= 0) parsed.push({ questionText, options: [a, b, c, d], correctIndex, imageUrl: '' });
    });
    return parsed;
  }

  document.querySelector('#parsePastedBtn')?.addEventListener('click', () => {
    const text = document.querySelector('#examPasteInput').value.trim();
    if (!text) return;
    const parsed = /correct\s*answer/i.test(text) ? parseNumberedFormat(text) : parseDelimitedFormat(text);
    if (!parsed.length) { PGCC_UI.toast('Could not parse any questions — check the format matches the example', 'bi-exclamation-triangle'); return; }
    currentQuestions = currentQuestions.concat(parsed);
    document.querySelector('#examPasteInput').value = '';
    renderQuestionBank();
    PGCC_UI.toast(`${parsed.length} question(s) parsed and added`, 'bi-check2-circle');
  });

  document.querySelector('#examFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseDelimitedFormat(String(reader.result));
      if (!parsed.length) { PGCC_UI.toast('No valid rows found in that file', 'bi-exclamation-triangle'); return; }
      currentQuestions = currentQuestions.concat(parsed);
      renderQuestionBank();
      PGCC_UI.toast(`${parsed.length} question(s) imported`, 'bi-check2-circle');
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.querySelector('#addQuestionManualBtn')?.addEventListener('click', () => {
    currentQuestions.push({ questionText: '', options: ['', '', '', ''], correctIndex: 0, imageUrl: '' });
    renderQuestionBank();
  });

  function renderQuestionBank() {
    document.querySelector('#questionCount').textContent = currentQuestions.length;
    const isModuleExam = document.querySelector('#examKindInput')?.value !== 'final';
    const target = document.querySelector('#questionTarget');
    if (target) {
      const n = currentQuestions.length, ok = !isModuleExam || n >= MODULE_EXAM_QUESTIONS;
      target.innerHTML = (isModuleExam ? ` <span class="pill ${ok ? 'pill-green' : 'pill-amber'}" style="font-size:11px;vertical-align:middle;">${ok ? 'Ready' : `${MODULE_EXAM_QUESTIONS - n} more needed`}</span>` : '')
        + (n ? `<span class="muted" style="display:block;font-size:12.5px;font-weight:400;margin-top:2px;">${bankNote(n)}</span>` : '');
    }
    const host = document.querySelector('#questionBankList');
    if (!currentQuestions.length) {
      host.innerHTML = `<p class="muted" style="font-size:13.5px;">No questions yet — paste formatted text above, import a file, or add one manually.</p>`;
      return;
    }
    host.innerHTML = currentQuestions.map((q, i) => `
      <div class="panel" style="background:var(--paper-2);margin-bottom:14px;">
        <div class="flex justify-between items-center" style="margin-bottom:10px;"><b>Question ${i + 1}</b><button type="button" class="icon-btn" data-remove-q="${i}"><i class="bi bi-trash3"></i></button></div>
        <div class="form-field"><input class="form-control" data-q="${i}" data-field="questionText" value="${escapeAttr(q.questionText)}" placeholder="Question text"></div>
        <div class="form-row">
          ${[0, 1].map(oi => `<div class="form-field"><label class="flex items-center gap-8" style="font-size:12.5px;"><input type="radio" name="correct-${i}" data-q="${i}" data-correct="${oi}" ${q.correctIndex === oi ? 'checked' : ''}> Option ${'ABCD'[oi]}${oi===q.correctIndex?' (correct)':''}</label><input class="form-control" data-q="${i}" data-field="opt${oi}" value="${escapeAttr(q.options[oi] || '')}" placeholder="Option ${'ABCD'[oi]}"></div>`).join('')}
        </div>
        <div class="form-row">
          ${[2, 3].map(oi => `<div class="form-field"><label class="flex items-center gap-8" style="font-size:12.5px;"><input type="radio" name="correct-${i}" data-q="${i}" data-correct="${oi}" ${q.correctIndex === oi ? 'checked' : ''}> Option ${'ABCD'[oi]}${oi===q.correctIndex?' (correct)':''}</label><input class="form-control" data-q="${i}" data-field="opt${oi}" value="${escapeAttr(q.options[oi] || '')}" placeholder="Option ${'ABCD'[oi]}"></div>`).join('')}
        </div>
      </div>`).join('');

    host.querySelectorAll('input[data-field]').forEach(inp => inp.addEventListener('input', () => {
      const qi = parseInt(inp.dataset.q);
      const field = inp.dataset.field;
      if (field === 'questionText') currentQuestions[qi].questionText = inp.value;
      else currentQuestions[qi].options[parseInt(field.replace('opt', ''))] = inp.value;
    }));
    host.querySelectorAll('input[data-correct]').forEach(radio => radio.addEventListener('change', () => {
      currentQuestions[parseInt(radio.dataset.q)].correctIndex = parseInt(radio.dataset.correct);
    }));
    host.querySelectorAll('[data-remove-q]').forEach(btn => btn.addEventListener('click', () => {
      currentQuestions.splice(parseInt(btn.dataset.removeQ), 1);
      renderQuestionBank();
    }));
  }
  function escapeAttr(s) { return String(s || '').replace(/"/g, '&quot;'); }

  document.querySelector('#saveExamBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#examEditorMsg');
    msg.style.display = 'none';
    const title = document.querySelector('#examTitleInput').value.trim();
    const course = document.querySelector('#examCourseSelectInput').value;
    const durationMinutes = Number(document.querySelector('#examDurationInput').value) || 30;
    const kind = document.querySelector('#examKindInput').value;
    const moduleId = kind === 'final' ? '' : document.querySelector('#examModuleInput').value;

    if (!title || !course) { msg.textContent = 'Title and course are required.'; msg.style.display = 'block'; return; }
    if (kind !== 'final' && !moduleId) { msg.textContent = 'Choose which module this exam is for.'; msg.style.display = 'block'; return; }
    if (kind !== 'final' && currentQuestions.length < MODULE_EXAM_QUESTIONS) { msg.textContent = `A module exam needs at least ${MODULE_EXAM_QUESTIONS} questions — this one has ${currentQuestions.length}.`; msg.style.display = 'block'; return; }
    if (!currentQuestions.length) { msg.textContent = 'Add at least one question first.'; msg.style.display = 'block'; return; }
    const invalid = currentQuestions.some(q => !q.questionText || q.options.some(o => !o));
    if (invalid) { msg.textContent = 'Every question needs text and all 4 options filled in.'; msg.style.display = 'block'; return; }

    const btn = document.querySelector('#saveExamBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const payload = { title, course, durationMinutes, kind, moduleId, questions: currentQuestions };
      if (currentExamId) await PGCC_AUTH.apiFetch(`/exams/${currentExamId}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await PGCC_AUTH.apiFetch('/exams', { method: 'POST', body: JSON.stringify(payload) });
      PGCC_UI.toast('Exam saved', 'bi-check2-circle');
      document.querySelector('.side-link[data-section="manage-exams"]')?.click();
      loadExams();
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     BROADCAST HUB
     ========================================================= */
  let broadcastQuill = null;
  let broadcastChannel = 'both';
  let broadcastAudience = 'all';

  document.querySelectorAll('.broadcast-channel-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.broadcast-channel-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    broadcastChannel = btn.dataset.channel;
  }));
  document.querySelectorAll('.broadcast-audience-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.broadcast-audience-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    broadcastAudience = btn.dataset.audience;
    document.querySelector('#broadcastCategoryWrap').style.display = broadcastAudience === 'category' ? 'block' : 'none';
    document.querySelector('#broadcastIndividualWrap').style.display = broadcastAudience === 'individual' ? 'block' : 'none';
  }));

  async function loadBroadcastForm() {
    if (!broadcastQuill) broadcastQuill = initRichEditor('#broadcastQuillEditor');
    try {
      const categories = await PGCC_AUTH.apiFetch('/admin/broadcast/categories');
      document.querySelector('#broadcastCategorySelect').innerHTML = categories.map(c => `<option value="${c.category}">${c.category} (${c.studentCount})</option>`).join('') || '<option value="">No categories yet</option>';
    } catch (err) { console.warn('Could not load broadcast categories:', err.message); }

    if (Array.isArray(liveStudents)) {
      document.querySelector('#broadcastStudentSelect').innerHTML = liveStudents.map(s => `<option value="${s._id}">${s.name} — ${s.email}</option>`).join('');
    }
  }

  document.querySelector('#sendBroadcastBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#broadcastMsg');
    msg.style.display = 'none';
    const title = document.querySelector('#broadcastTitleInput').value.trim();
    const bodyHtml = broadcastQuill.root.innerHTML;
    if (!title || broadcastQuill.getText().trim().length < 2) { msg.textContent = 'Add a subject and a message.'; msg.style.display = 'block'; return; }

    const payload = { title, bodyHtml, channel: broadcastChannel, recipientType: broadcastAudience };
    if (broadcastAudience === 'category') payload.category = document.querySelector('#broadcastCategorySelect').value;
    if (broadcastAudience === 'individual') payload.userIds = Array.from(document.querySelector('#broadcastStudentSelect').selectedOptions).map(o => o.value);

    const btn = document.querySelector('#sendBroadcastBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Sending…';
    try {
      const result = await PGCC_AUTH.apiFetch('/admin/broadcast', { method: 'POST', body: JSON.stringify(payload) });
      PGCC_UI.toast(`Sent to ${result.recipientCount} student(s)${payload.channel !== 'notification' ? ` (${result.emailsSent} emails delivered${result.emailsFailed ? `, ${result.emailsFailed} failed` : ''})` : ''}`, 'bi-check2-circle');
      document.querySelector('#broadcastTitleInput').value = '';
      broadcastQuill.setText('');
      loadBroadcastHistory();
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  async function loadBroadcastHistory() {
    const host = document.querySelector('#broadcastHistory');
    if (!host) return;
    try {
      const history = await PGCC_AUTH.apiFetch('/admin/broadcast/history');
      host.innerHTML = history.length ? history.map(h => `
        <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-${h.channel === 'email' ? 'envelope' : h.channel === 'notification' ? 'bell' : 'envelope-check'}"></i></div>
        <div class="body"><b>${h.title}</b><span>${h.recipientType === 'all' ? 'All students' : h.recipientType === 'category' ? `Category: ${h.category}` : 'Selected students'} · ${h.recipientCount} recipient(s)</span></div>
        <div class="meta">${new Date(h.createdAt).toLocaleDateString()}</div></div>`).join('')
        : '<p class="muted" style="font-size:13.5px;">No broadcasts sent yet.</p>';
    } catch (err) {
      host.innerHTML = `<p class="muted" style="font-size:13.5px;">Could not load history.</p>`;
    }
  }

  /* ---------------- Assignments ---------------- */
  let currentAssignmentTarget = null; // assignment id, or null for a new one

  async function loadAssignments() {
    const body = document.querySelector('#adminAssignmentsBody');
    if (!body) return;
    try {
      const assignments = await PGCC_AUTH.apiFetch('/assignments');
      if (!assignments.length) {
        body.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-list-check"></i></div><h4>No assignments yet</h4></div></td></tr>`;
        return;
      }
      const groups = {};
      assignments.forEach(a => { (groups[a.course] = groups[a.course] || []).push(a); });

      body.innerHTML = Object.entries(groups).map(([course, list]) => `
        <tr class="group-header-row"><td colspan="5" style="background:var(--paper-2);padding:12px 16px;"><b style="font-size:12.5px;text-transform:uppercase;letter-spacing:0.04em;color:var(--green-700);"><i class="bi bi-collection"></i> ${course}</b> <span class="muted" style="font-size:12px;">(${list.length})</span></td></tr>
        ${list.map(a => `
        <tr>
          <td><b>${a.title}</b>${a.attachmentUrl ? `<br><span class="muted" style="font-size:11.5px;"><i class="bi bi-paperclip"></i> ${a.attachmentName}</span>` : ''}</td>
          <td>${a.course}</td>
          <td>${a.dueDate ? new Date(a.dueDate).toLocaleDateString() : '—'}</td>
          <td>${a.submittedCount} submitted${a.submittedCount ? ` · ${a.gradedCount} graded` : ''}</td>
          <td class="row-actions">
            <button class="btn btn-outline btn-sm" data-view-submissions="${a._id}"><i class="bi bi-inbox"></i> Submissions</button>
            <button class="icon-btn" data-edit-assignment="${a._id}"><i class="bi bi-pencil"></i></button>
            <button class="icon-btn" data-delete-assignment="${a._id}"><i class="bi bi-trash3"></i></button>
          </td>
        </tr>`).join('')}`).join('');

      body.querySelectorAll('[data-edit-assignment]').forEach(btn => btn.addEventListener('click', () => openAssignmentEditor(btn.dataset.editAssignment)));
      body.querySelectorAll('[data-view-submissions]').forEach(btn => btn.addEventListener('click', () => openSubmissionsModal(btn.dataset.viewSubmissions)));
      body.querySelectorAll('[data-delete-assignment]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Delete this assignment and every student submission for it?')) return;
        await PGCC_AUTH.apiFetch(`/assignments/${btn.dataset.deleteAssignment}`, { method: 'DELETE' });
        PGCC_UI.toast('Assignment deleted', 'bi-trash3');
        loadAssignments();
      }));
    } catch (err) {
      body.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-exclamation-triangle"></i></div><h4>Could not load — is the backend running?</h4></div></td></tr>`;
    }
  }

  document.querySelector('#addAssignmentBtn')?.addEventListener('click', () => openAssignmentEditor(null));

  async function openAssignmentEditor(id) {
    currentAssignmentTarget = id;
    const msg = document.querySelector('#assignmentFormMsg');
    msg.style.display = 'none';
    document.querySelector('#assignmentEditorTitle').textContent = id ? 'Edit Assignment' : 'Create Assignment';
    document.querySelector('#assignmentAttachmentInput').value = '';

    const courseSel = document.querySelector('#assignmentCourseSelectInput');
    courseSel.innerHTML = (liveCourses || []).map(c => `<option>${c.title}</option>`).join('');

    if (!id) {
      document.querySelector('#assignmentTitleInput').value = '';
      document.querySelector('#assignmentInstructionsInput').value = '';
      document.querySelector('#assignmentDueDateInput').value = '';
      document.querySelector('#assignmentMaxScoreInput').value = 100;
      document.querySelector('#assignmentExistingAttachment').textContent = '';
    } else {
      try {
        const a = await PGCC_AUTH.apiFetch(`/assignments/${id}`);
        document.querySelector('#assignmentTitleInput').value = a.title;
        courseSel.value = a.course;
        document.querySelector('#assignmentInstructionsInput').value = a.instructions || '';
        document.querySelector('#assignmentDueDateInput').value = a.dueDate ? new Date(a.dueDate).toISOString().slice(0, 10) : '';
        document.querySelector('#assignmentMaxScoreInput').value = a.maxScore || 100;
        document.querySelector('#assignmentExistingAttachment').textContent = a.attachmentName ? `Currently attached: ${a.attachmentName}` : '';
      } catch (err) {
        PGCC_UI.toast('Could not load assignment: ' + err.message, 'bi-exclamation-triangle');
        return;
      }
    }
    document.querySelector('#assignmentEditorModal').classList.add('open');
  }

  document.querySelector('#saveAssignmentBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#assignmentFormMsg');
    msg.style.display = 'none';
    const title = document.querySelector('#assignmentTitleInput').value.trim();
    const course = document.querySelector('#assignmentCourseSelectInput').value;
    if (!title || !course) { msg.textContent = 'Title and course are required.'; msg.style.display = 'block'; return; }

    const fd = new FormData();
    fd.append('title', title);
    fd.append('course', course);
    fd.append('instructions', document.querySelector('#assignmentInstructionsInput').value);
    fd.append('dueDate', document.querySelector('#assignmentDueDateInput').value);
    fd.append('maxScore', document.querySelector('#assignmentMaxScoreInput').value);
    const file = document.querySelector('#assignmentAttachmentInput').files[0];
    if (file) fd.append('attachment', file);

    const btn = document.querySelector('#saveAssignmentBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      const token = PGCC_AUTH.token();
      const isNew = !currentAssignmentTarget;
      const url = isNew ? `${API_BASE_URL}/assignments` : `${API_BASE_URL}/assignments/${currentAssignmentTarget}`;
      const res = await fetch(url, { method: isNew ? 'POST' : 'PUT', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Save failed.');

      document.querySelector('#assignmentEditorModal').classList.remove('open');
      PGCC_UI.toast('Assignment saved', 'bi-check2-circle');
      loadAssignments();
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  async function openSubmissionsModal(assignmentId) {
    document.querySelector('#assignmentSubmissionsModal').classList.add('open');
    const host = document.querySelector('#assignmentSubmissionsList');
    host.innerHTML = `<p class="muted" style="padding:20px 0;">Loading…</p>`;
    try {
      const subs = await PGCC_AUTH.apiFetch(`/assignments/${assignmentId}/submissions`);
      if (!subs.length) {
        host.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-inbox"></i></div><h4>No submissions yet</h4></div>`;
        return;
      }
      host.innerHTML = subs.map(s => `
        <div class="panel" style="background:var(--paper-2);margin-bottom:12px;">
          <div class="flex justify-between items-center" style="margin-bottom:8px;flex-wrap:wrap;gap:8px;">
            <div><b>${s.student}</b><span class="muted" style="font-size:12px;display:block;">${s.email} · ${new Date(s.submittedAt).toLocaleString()}</span></div>
            ${s.status === 'graded' ? `<span class="pill pill-green">Graded: ${s.score}</span>` : `<span class="pill pill-outline">Ungraded</span>`}
          </div>
          ${s.fileUrl ? `<a href="${resolveUploadUrl(s.fileUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm" style="margin-bottom:10px;"><i class="bi bi-download"></i> ${s.fileName}</a>` : ''}
          ${s.textAnswer ? `<p style="font-size:13.5px;white-space:pre-wrap;margin-bottom:10px;">${s.textAnswer}</p>` : ''}
          <div class="form-row">
            <div class="form-field" style="max-width:140px;"><label>Score</label><input type="number" class="form-control" data-grade-score="${s._id}" value="${s.score ?? ''}"></div>
            <div class="form-field"><label>Feedback</label><input class="form-control" data-grade-feedback="${s._id}" value="${s.feedback || ''}"></div>
          </div>
          <button class="btn btn-primary btn-sm" data-save-grade="${s._id}"><i class="bi bi-check2-circle"></i> Save Grade</button>
        </div>`).join('');

      host.querySelectorAll('[data-save-grade]').forEach(btn => btn.addEventListener('click', async () => {
        const id = btn.dataset.saveGrade;
        const score = host.querySelector(`[data-grade-score="${id}"]`).value;
        const feedback = host.querySelector(`[data-grade-feedback="${id}"]`).value;
        if (score === '' || isNaN(Number(score))) { PGCC_UI.toast('Enter a numeric score first', 'bi-exclamation-triangle'); return; }
        const original = btn.innerHTML;
        btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
        try {
          await PGCC_AUTH.apiFetch(`/assignments/submissions/${id}/grade`, { method: 'PUT', body: JSON.stringify({ score, feedback }) });
          PGCC_UI.toast('Grade saved — student notified', 'bi-check2-circle');
          openSubmissionsModal(assignmentId);
          loadAssignments();
        } catch (err) {
          PGCC_UI.toast('Could not save grade: ' + err.message, 'bi-exclamation-triangle');
          btn.disabled = false; btn.innerHTML = original;
        }
      }));
    } catch (err) {
      host.innerHTML = `<p class="muted">Could not load submissions: ${err.message}</p>`;
    }
  }

  /* =========================================================
     RECORD OFFICE PAYMENT — approved applicant paid cash/transfer
     ========================================================= */
  function openRecordPaymentModal(id) {
    const app = (liveApplications || []).find(x => x._id === id);
    if (!app) return;
    const body = document.querySelector('#recordPaymentBody');
    body.innerHTML = `
      <p class="muted" style="font-size:13.5px;margin-bottom:16px;">Use this when <b>${escHtml(app.fullName)}</b> paid at the office instead of online. They will be marked <b>enrolled</b> and their login details emailed to <b>${escHtml(app.email)}</b>.</p>
      <div class="grid grid-2" style="gap:14px;margin-bottom:16px;">
        ${detailRow('Course', app.course)}
        ${detailRow('Course Fee', app.courseCost ? `₦${app.courseCost.toLocaleString()}` : '—')}
      </div>
      <form id="recordPaymentForm">
        <div class="form-field"><label>Amount Received (₦) *</label><input class="form-control" type="number" min="1" step="1" name="amount" required value="${app.courseCost || ''}"></div>
        <div class="form-field"><label>Paid By</label>
          <select class="form-control" name="method"><option value="cash">Cash</option><option value="transfer">Bank Transfer</option></select>
        </div>
        <div class="form-field"><label>Note <span class="muted" style="font-weight:400;">(optional — e.g. receipt number)</span></label><input class="form-control" name="note" maxlength="200"></div>
        <p class="form-error" id="recordPaymentError" style="display:none;color:var(--coral);font-size:13px;"></p>
        <button type="submit" class="btn btn-primary btn-block"><i class="bi bi-check2-circle"></i> Confirm Payment & Enroll</button>
      </form>`;
    document.querySelector('#recordPaymentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.querySelector('#recordPaymentError');
      errBox.style.display = 'none';
      const payload = Object.fromEntries(new FormData(e.target).entries());
      payload.amount = Number(payload.amount);
      const btn = e.target.querySelector('button[type="submit"]');
      const original = btn.innerHTML;
      btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
      try {
        const result = await PGCC_AUTH.apiFetch(`/applications/${id}/record-payment`, { method: 'POST', body: JSON.stringify(payload) });
        PGCC_UI.toast(result.emailed ? `${app.fullName} enrolled — login details emailed` : `${app.fullName} enrolled — email failed, share login manually`, 'bi-check2-circle');
        document.querySelector('#recordPaymentModal').classList.remove('open');
        loadApplications(); loadPayments(); loadOverview();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.style.display = 'block';
      }
      btn.disabled = false; btn.innerHTML = original;
    });
    document.querySelector('#recordPaymentModal').classList.add('open');
  }

  /* =========================================================
     CONTACT MESSAGES — inbox for the public Contact page
     ========================================================= */
  let liveMessages = [];
  const msgBody = document.querySelector('#messagesBody');
  const msgFilter = document.querySelector('#msgFilter');

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function msgStatusPill(status) {
    const map = { new: 'pill-amber', read: 'pill-outline', replied: 'pill-green' };
    return `<span class="pill ${map[status] || 'pill-outline'}">${status}</span>`;
  }
  function updateMsgCount() {
    const el = document.querySelector('#msgCount');
    if (!el) return;
    const unread = liveMessages.filter(m => m.status === 'new').length;
    el.textContent = unread;
    el.style.display = unread ? '' : 'none';
  }

  async function loadMessages() {
    if (!msgBody) return;
    try {
      liveMessages = await PGCC_AUTH.apiFetch('/contact');
      renderMessages();
    } catch (err) {
      msgBody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Could not load messages</h4><p class="muted">${escHtml(err.message)}</p></div></td></tr>`;
    }
    updateMsgCount();
  }

  function renderMessages() {
    const filter = msgFilter ? msgFilter.value : 'all';
    const rows = liveMessages.filter(m => filter === 'all' || m.status === filter);
    msgBody.innerHTML = rows.map(m => `
      <tr style="${m.status === 'new' ? 'font-weight:600;' : ''}">
        <td><b>${escHtml(m.name)}</b><br><span class="muted" style="font-size:11.5px;font-weight:400;">${escHtml(m.email)}</span></td>
        <td>${escHtml(m.subject)}</td>
        <td style="max-width:280px;"><span class="muted" style="font-size:12.5px;font-weight:400;">${escHtml(m.message.length > 90 ? m.message.slice(0, 90) + '…' : m.message)}</span></td>
        <td style="white-space:nowrap;">${new Date(m.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
        <td>${msgStatusPill(m.status)}</td>
        <td class="row-actions">
          <button class="btn btn-primary btn-sm" data-open-msg="${m._id}"><i class="bi bi-envelope-open"></i> Open</button>
          <button class="icon-btn" data-delete-msg="${m._id}" title="Delete"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`).join('') || `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-inbox"></i></div><h4>${filter === 'all' ? 'No messages yet' : 'No ' + filter + ' messages'}</h4><p class="muted">Messages from the Contact page will appear here.</p></div></td></tr>`;

    msgBody.querySelectorAll('[data-open-msg]').forEach(btn => btn.addEventListener('click', () => openMessage(btn.dataset.openMsg)));
    msgBody.querySelectorAll('[data-delete-msg]').forEach(btn => btn.addEventListener('click', () => deleteMessage(btn.dataset.deleteMsg)));
  }

  async function setMessageStatus(id, status) {
    const updated = await PGCC_AUTH.apiFetch(`/contact/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    const i = liveMessages.findIndex(m => m._id === id);
    if (i >= 0) liveMessages[i] = updated;
    renderMessages(); updateMsgCount();
  }

  async function openMessage(id) {
    const m = liveMessages.find(x => x._id === id);
    if (!m) return;
    if (m.status === 'new') {
      setMessageStatus(id, 'read').catch(err => console.warn('Could not mark as read:', err.message));
    }
    const body = document.querySelector('#messageViewBody');
    const replies = (m.replies || []).map(r => `
      <div style="background:var(--paper-2);border-radius:var(--r-md);padding:12px 14px;margin-bottom:10px;">
        <div class="muted" style="font-size:11.5px;margin-bottom:6px;"><i class="bi bi-reply"></i> Replied by ${escHtml(r.sentByAdminName || 'Admin')} · ${new Date(r.sentAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</div>
        <div style="white-space:pre-wrap;font-size:13.5px;">${escHtml(r.body)}</div>
      </div>`).join('');
    body.innerHTML = `
      <div class="grid grid-2" style="gap:14px;margin-bottom:16px;">
        ${detailRow('Name', escHtml(m.name))}
        ${detailRow('Subject', escHtml(m.subject))}
        ${detailRow('Email', `<a href="mailto:${escHtml(m.email)}">${escHtml(m.email)}</a>`)}
        ${detailRow('Phone', m.phone ? `<a href="tel:${escHtml(m.phone)}">${escHtml(m.phone)}</a>` : '—')}
      </div>
      <p class="eyebrow">MESSAGE · ${new Date(m.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
      <div style="white-space:pre-wrap;border-left:3px solid var(--green-700);padding:4px 0 4px 14px;margin-bottom:20px;font-size:14px;line-height:1.7;">${escHtml(m.message)}</div>
      ${replies ? `<p class="eyebrow">YOUR REPLIES</p>${replies}` : ''}
      <form id="msgReplyForm" style="margin-top:12px;">
        <div class="form-field"><label>Reply by email to ${escHtml(m.email)}</label>
          <textarea class="form-control" name="body" rows="5" required placeholder="Type your reply…"></textarea>
        </div>
        <p id="msgReplyError" style="display:none;color:var(--coral);font-size:13px;"></p>
        <div class="flex gap-8" style="flex-wrap:wrap;">
          <button type="submit" class="btn btn-primary" style="flex:1;"><i class="bi bi-send"></i> Send Reply</button>
          <button type="button" class="btn btn-outline" id="msgMarkUnreadBtn"><i class="bi bi-envelope"></i> Mark as unread</button>
        </div>
      </form>`;

    document.querySelector('#msgMarkUnreadBtn').addEventListener('click', async () => {
      try {
        await setMessageStatus(id, 'new');
        document.querySelector('#messageViewModal').classList.remove('open');
      } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
    });
    document.querySelector('#msgReplyForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = e.target.body.value.trim();
      const errBox = document.querySelector('#msgReplyError');
      errBox.style.display = 'none';
      if (!text) return;
      const btn = e.target.querySelector('button[type="submit"]');
      const original = btn.innerHTML;
      btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Sending…';
      try {
        const updated = await PGCC_AUTH.apiFetch(`/contact/${id}/reply`, { method: 'POST', body: JSON.stringify({ body: text }) });
        const i = liveMessages.findIndex(x => x._id === id);
        if (i >= 0) liveMessages[i] = updated;
        renderMessages(); updateMsgCount();
        PGCC_UI.toast(`Reply sent to ${m.email}`, 'bi-send-check');
        document.querySelector('#messageViewModal').classList.remove('open');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.style.display = 'block';
      }
      btn.disabled = false; btn.innerHTML = original;
    });
    document.querySelector('#messageViewModal').classList.add('open');
  }

  async function deleteMessage(id) {
    const m = liveMessages.find(x => x._id === id);
    if (!m || !confirm(`Delete the message from ${m.name}? This cannot be undone.`)) return;
    try {
      await PGCC_AUTH.apiFetch(`/contact/${id}`, { method: 'DELETE' });
      liveMessages = liveMessages.filter(x => x._id !== id);
      renderMessages(); updateMsgCount();
      PGCC_UI.toast('Message deleted', 'bi-trash');
    } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
  }

  msgFilter?.addEventListener('change', renderMessages);
  document.querySelector('#msgRefreshBtn')?.addEventListener('click', loadMessages);

  /* =========================================================
     CAREERS & IT PLACEMENT — positions + applicants
     ========================================================= */
  let livePositions = [];
  let liveJobApps = [];
  const JA_STATUSES = ['new', 'reviewed', 'shortlisted', 'hired', 'rejected'];
  const jaStatusPill = st => {
    const map = { new: 'pill-amber', reviewed: 'pill-outline', shortlisted: 'pill-sky', hired: 'pill-green', rejected: 'pill-coral' };
    return `<span class="pill ${map[st] || 'pill-outline'}">${st}</span>`;
  };
  const typePill = t => t === 'it'
    ? '<span class="pill pill-sky" style="font-size:11px;"><i class="bi bi-mortarboard"></i> IT / SIWES</span>'
    : '<span class="pill pill-green" style="font-size:11px;"><i class="bi bi-briefcase"></i> Job</span>';
  const fmtDay = d => d ? new Date(d).toLocaleDateString([], { dateStyle: 'medium' }) : '—';

  document.querySelectorAll('[data-careers-tab]').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('[data-careers-tab]').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('[data-careers-pane]').forEach(p => { p.style.display = p.dataset.careersPane === btn.dataset.careersTab ? '' : 'none'; });
  }));

  async function loadCareers() {
    try {
      [livePositions, liveJobApps] = await Promise.all([
        PGCC_AUTH.apiFetch('/careers/positions/all'),
        PGCC_AUTH.apiFetch('/careers/applications')
      ]);
      renderPositionsAdmin();
      renderJobApps();
    } catch (err) {
      const msg = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Could not load careers data</h4><p class="muted">${escHtml(err.message)}</p></div></td></tr>`;
      document.querySelector('#positionsBody').innerHTML = msg;
      document.querySelector('#jobAppsBody').innerHTML = msg;
    }
    const el = document.querySelector('#careersCount');
    const fresh = liveJobApps.filter(a => a.status === 'new').length;
    if (el) { el.textContent = fresh; el.style.display = fresh ? '' : 'none'; }
  }

  /* ---------- Positions ---------- */
  function renderPositionsAdmin() {
    const body = document.querySelector('#positionsBody');
    const sel = document.querySelector('#jaPositionFilter');
    const current = sel.value;
    sel.innerHTML = '<option value="">All positions</option>' + livePositions.map(p => `<option value="${p._id}">${escHtml(p.title)}</option>`).join('');
    sel.value = livePositions.some(p => p._id === current) ? current : '';

    body.innerHTML = livePositions.map(p => {
      const statusHtml = p.status === 'closed'
        ? '<span class="pill pill-outline">closed</span>'
        : p.accepting ? '<span class="pill pill-green">open</span>' : '<span class="pill pill-amber" title="Deadline has passed — hidden from the home page">deadline passed</span>';
      return `<tr>
        <td><b>${escHtml(p.title)}</b>${p.department || p.employmentType ? `<br><span class="muted" style="font-size:11.5px;">${escHtml([p.department, p.employmentType].filter(Boolean).join(' · '))}</span>` : ''}</td>
        <td>${typePill(p.type)}</td>
        <td>${fmtDay(p.deadline)}</td>
        <td><a href="#" data-view-applicants="${p._id}" style="font-weight:700;color:var(--green-700);">${p.applicants}</a>${p.newApplicants ? ` <span class="pill pill-amber" style="font-size:10.5px;">${p.newApplicants} new</span>` : ''}</td>
        <td>${statusHtml}</td>
        <td class="row-actions">
          ${p.status === 'open' && p.accepting ? `<button class="icon-btn" data-share-position="${p._id}" title="Share this opening (link to it on the home page)"><i class="bi bi-share"></i></button>` : ''}
          <button class="btn btn-outline btn-sm" data-toggle-position="${p._id}">${p.status === 'open' ? '<i class="bi bi-pause-circle"></i> Close' : '<i class="bi bi-play-circle"></i> Reopen'}</button>
          <button class="icon-btn" data-edit-position="${p._id}" title="Edit"><i class="bi bi-pencil"></i></button>
          <button class="icon-btn" data-delete-position="${p._id}" title="Delete"><i class="bi bi-trash"></i></button>
        </td></tr>`;
    }).join('') || `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-briefcase"></i></div><h4>No positions yet</h4><p class="muted">Click <b>Add Position</b> to post a job or IT placement on the home page.</p></div></td></tr>`;

    body.querySelectorAll('[data-edit-position]').forEach(b => b.addEventListener('click', () => openPositionModal(b.dataset.editPosition)));
    // The same link visitors get from the Share button on the home page.
    body.querySelectorAll('[data-share-position]').forEach(b => b.addEventListener('click', () => {
      const p = livePositions.find(x => x._id === b.dataset.sharePosition);
      PGCC_SHARE.open({
        title: `${p.title} — PGCC Institute`,
        text: `${p.type === 'it' ? 'IT / SIWES placement' : 'Job opening'} at PGCC Institute, Benin City: ${p.title}. See the details and apply here:`,
        url: new URL(`../index.html#job-${p._id}`, location.href).href
      });
    }));
    body.querySelectorAll('[data-toggle-position]').forEach(b => b.addEventListener('click', () => togglePosition(b.dataset.togglePosition)));
    body.querySelectorAll('[data-delete-position]').forEach(b => b.addEventListener('click', () => deletePosition(b.dataset.deletePosition)));
    body.querySelectorAll('[data-view-applicants]').forEach(a => a.addEventListener('click', (e) => {
      e.preventDefault();
      sel.value = a.dataset.viewApplicants;
      document.querySelector('[data-careers-tab="applicants"]').click();
      renderJobApps();
    }));
  }

  let editingPositionId = null;
  function openPositionModal(id) {
    editingPositionId = id || null;
    const f = document.querySelector('#positionForm');
    f.reset();
    document.querySelector('#positionFormError').style.display = 'none';
    document.querySelector('#positionEditTitle').textContent = id ? 'Edit Position' : 'Add Position';
    if (id) {
      const p = livePositions.find(x => x._id === id);
      ['title', 'type', 'status', 'department', 'location', 'employmentType', 'description', 'requirements'].forEach(k => { f.elements[k].value = p[k] || ''; }); // .elements: form.title is the form's own attribute
      f.deadline.value = p.deadline ? new Date(p.deadline).toISOString().slice(0, 10) : '';
    } else {
      f.location.value = 'Benin City';
    }
    document.querySelector('#positionEditModal').classList.add('open');
  }
  document.querySelector('#addPositionBtn')?.addEventListener('click', () => openPositionModal(null));

  document.querySelector('#positionForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.querySelector('#positionFormError');
    errBox.style.display = 'none';
    const payload = Object.fromEntries(new FormData(e.target).entries());
    const btn = e.target.querySelector('button[type="submit"]');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try {
      await PGCC_AUTH.apiFetch(editingPositionId ? `/careers/positions/${editingPositionId}` : '/careers/positions', {
        method: editingPositionId ? 'PUT' : 'POST', body: JSON.stringify(payload)
      });
      PGCC_UI.toast(editingPositionId ? 'Position updated' : `"${payload.title}" posted${payload.status === 'open' ? ' on the home page' : ''}`, 'bi-briefcase');
      document.querySelector('#positionEditModal').classList.remove('open');
      document.querySelector('[data-careers-tab="positions"]').click();
      loadCareers();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  async function togglePosition(id) {
    const p = livePositions.find(x => x._id === id);
    try {
      await PGCC_AUTH.apiFetch(`/careers/positions/${id}`, { method: 'PUT', body: JSON.stringify({ status: p.status === 'open' ? 'closed' : 'open' }) });
      PGCC_UI.toast(p.status === 'open' ? `"${p.title}" closed — hidden from the home page` : `"${p.title}" reopened`, 'bi-briefcase');
      loadCareers();
    } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
  }

  async function deletePosition(id) {
    const p = livePositions.find(x => x._id === id);
    if (p.applicants) {
      alert(`"${p.title}" has ${p.applicants} applicant(s), so it can't be deleted. Close it instead to hide it from the home page.`);
      return;
    }
    if (!confirm(`Delete the position "${p.title}"? This cannot be undone.`)) return;
    try {
      await PGCC_AUTH.apiFetch(`/careers/positions/${id}`, { method: 'DELETE' });
      PGCC_UI.toast('Position deleted', 'bi-trash');
      loadCareers();
    } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
  }

  /* ---------- Applicants ---------- */
  function renderJobApps() {
    const body = document.querySelector('#jobAppsBody');
    const pos = document.querySelector('#jaPositionFilter').value;
    const type = document.querySelector('#jaTypeFilter').value;
    const st = document.querySelector('#jaStatusFilter').value;
    const rows = liveJobApps.filter(a => (!pos || a.positionId === pos) && (!type || a.applicantType === type) && (!st || a.status === st));
    body.innerHTML = rows.map(a => `
      <tr style="${a.status === 'new' ? 'font-weight:600;' : ''}">
        <td><div class="flex items-center gap-8">
          <img src="${escHtml(resolveUploadUrl(a.passportUrl))}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="" style="width:36px;height:36px;border-radius:10px;object-fit:cover;flex-shrink:0;">
          <div><b>${escHtml(a.fullName)}</b><br><span class="muted" style="font-size:11.5px;font-weight:400;">${escHtml(a.email)}</span></div>
        </div></td>
        <td>${escHtml(a.positionTitle)}</td>
        <td>${typePill(a.applicantType)}</td>
        <td style="white-space:nowrap;">${fmtDay(a.createdAt)}</td>
        <td>${jaStatusPill(a.status)}</td>
        <td class="row-actions"><button class="btn btn-primary btn-sm" data-open-ja="${a._id}"><i class="bi bi-eye"></i> View</button></td>
      </tr>`).join('') || `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-inbox"></i></div><h4>No applications ${pos || type || st ? 'match these filters' : 'yet'}</h4><p class="muted">Applications from the home page Careers section appear here.</p></div></td></tr>`;
    body.querySelectorAll('[data-open-ja]').forEach(b => b.addEventListener('click', () => openJobApp(b.dataset.openJa)));
  }
  ['#jaPositionFilter', '#jaTypeFilter', '#jaStatusFilter'].forEach(sel => document.querySelector(sel)?.addEventListener('change', renderJobApps));
  document.querySelector('#jaRefreshBtn')?.addEventListener('click', loadCareers);

  async function updateJobApp(id, patch) {
    const updated = await PGCC_AUTH.apiFetch(`/careers/applications/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    const i = liveJobApps.findIndex(a => a._id === id);
    if (i >= 0) liveJobApps[i] = updated;
    renderJobApps();
    const fresh = liveJobApps.filter(a => a.status === 'new').length;
    const el = document.querySelector('#careersCount');
    if (el) { el.textContent = fresh; el.style.display = fresh ? '' : 'none'; }
    return updated;
  }

  function openJobApp(id) {
    let a = liveJobApps.find(x => x._id === id);
    if (!a) return;
    if (a.status === 'new') updateJobApp(id, { status: 'reviewed' }).then(u => { a = u; const s = document.querySelector('#jaStatusSelect'); if (s) s.value = u.status; }).catch(() => {});
    const isIt = a.applicantType === 'it';
    const photo = resolveUploadUrl(a.passportUrl);
    const docBtn = (url, label, icon) => url ? `<a class="btn btn-outline btn-sm" href="${escHtml(resolveUploadUrl(url))}" target="_blank" rel="noopener"><i class="bi ${icon}"></i> ${label}</a>` : '';
    const d = (label, v) => detailRow(label, escHtml(v));
    document.querySelector('#jobAppViewBody').innerHTML = `
      <div class="flex items-center gap-16" style="margin-bottom:18px;">
        <img src="${escHtml(photo)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="Passport" data-enlarge-ja style="width:84px;height:96px;border-radius:12px;object-fit:cover;border:2px solid var(--line);cursor:zoom-in;flex-shrink:0;" title="Click to enlarge">
        <div>
          <h3 style="margin-bottom:4px;">${escHtml(a.fullName)}</h3>
          <div class="muted" style="font-size:13px;margin-bottom:6px;">${escHtml(a.positionTitle)}</div>
          ${typePill(a.applicantType)} <span class="muted" style="font-size:12px;">Applied ${fmtDay(a.createdAt)}</span>
        </div>
      </div>
      <div class="flex gap-8" style="flex-wrap:wrap;margin-bottom:18px;">
        ${docBtn(a.cvUrl, 'Open CV', 'bi-file-earmark-person')}
        ${docBtn(a.letterUrl, 'Open Application Letter', 'bi-file-earmark-text')}
        <a class="btn btn-outline btn-sm" href="mailto:${escHtml(a.email)}"><i class="bi bi-envelope"></i> Email</a>
        <a class="btn btn-outline btn-sm" href="tel:${escHtml(a.phone)}"><i class="bi bi-telephone"></i> Call</a>
      </div>
      <p class="eyebrow">PERSONAL INFORMATION</p>
      <div class="grid grid-2" style="gap:14px;margin-bottom:18px;">
        ${a.surname ? d('First Name', a.firstName) + d('Middle Name', a.middleName || '—') + d('Surname', a.surname) : ''}
        ${d('Email', a.email)}${d('Phone', a.phone)}${d('Gender', a.gender)}${d('Date of Birth', a.dob)}
        ${d('State of Origin', a.stateOfOrigin)}${d('Address', a.address)}
      </div>
      <p class="eyebrow">${isIt ? 'SCHOOL & IT DETAILS' : 'QUALIFICATION & EXPERIENCE'}</p>
      <div class="grid grid-2" style="gap:14px;margin-bottom:18px;">
        ${isIt
          ? d('Institution', a.institution) + d('Course of Study', a.courseOfStudy) + d('Level', a.level) + d('IT Duration', a.itDuration) + d('Preferred Start', a.startDate)
          : d('Highest Qualification', a.qualification) + d('Years of Experience', a.yearsExperience)}
      </div>
      ${a.letterText ? `<p class="eyebrow">APPLICATION LETTER</p><div style="white-space:pre-wrap;border-left:3px solid var(--green-700);padding:4px 0 4px 14px;margin-bottom:18px;font-size:14px;line-height:1.7;">${escHtml(a.letterText)}</div>` : ''}
      <hr style="border:none;border-top:1px solid var(--line);margin:18px 0;">
      <div class="form-row">
        <div class="form-field"><label>Status</label>
          <select class="form-control" id="jaStatusSelect">${JA_STATUSES.map(s => `<option value="${s}" ${a.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-field"><label>Private note <span class="muted" style="font-weight:400;">(only admins see this)</span></label>
        <textarea class="form-control" id="jaNote" maxlength="2000" style="min-height:80px;">${escHtml(a.adminNote || '')}</textarea>
      </div>
      <div class="flex gap-8" style="flex-wrap:wrap;">
        <button class="btn btn-primary" id="jaSaveBtn" style="flex:1;"><i class="bi bi-check2"></i> Save</button>
        <button class="btn btn-outline" id="jaDeleteBtn"><i class="bi bi-trash"></i> Delete</button>
      </div>`;

    document.querySelector('[data-enlarge-ja]')?.addEventListener('click', () => PGCC_UI.openImageLightbox(photo));
    document.querySelector('#jaSaveBtn').addEventListener('click', async () => {
      try {
        await updateJobApp(id, { status: document.querySelector('#jaStatusSelect').value, adminNote: document.querySelector('#jaNote').value });
        PGCC_UI.toast('Application updated', 'bi-check2-circle');
        document.querySelector('#jobAppViewModal').classList.remove('open');
      } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
    });
    document.querySelector('#jaDeleteBtn').addEventListener('click', async () => {
      if (!confirm(`Delete ${a.fullName}'s application? This cannot be undone.`)) return;
      try {
        await PGCC_AUTH.apiFetch(`/careers/applications/${id}`, { method: 'DELETE' });
        document.querySelector('#jobAppViewModal').classList.remove('open');
        PGCC_UI.toast('Application deleted', 'bi-trash');
        loadCareers();
      } catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
    });
    document.querySelector('#jobAppViewModal').classList.add('open');
  }

  /* =========================================================
     GALLERY — photos shown on the public Gallery, Home and About pages
     ========================================================= */
  const galleryGrid = document.querySelector('#adminGalleryGrid');
  async function loadGallery() {
    if (!galleryGrid) return;
    try {
      const photos = await PGCC_AUTH.apiFetch('/site/gallery');
      galleryGrid.innerHTML = photos.length ? photos.map(p => `
        <div class="card"><div style="aspect-ratio:4/3;overflow:hidden;"><img src="${escHtml(resolveUploadUrl(p.imageUrl))}" onerror="${ONERR}" style="width:100%;height:100%;object-fit:cover;" loading="lazy" alt=""></div>
        <div class="flex justify-between items-center" style="padding:10px 14px;gap:8px;"><span class="muted" style="font-size:13px;">${escHtml(p.caption || 'No caption')}</span><button class="icon-btn" data-del-photo="${p._id}" title="Remove photo"><i class="bi bi-trash3"></i></button></div></div>`).join('')
        : '<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-images"></i></div><h4>No photos yet</h4><p class="muted">Until you upload photos, the website shows stock pictures that are not of your school.</p></div>';
      galleryGrid.querySelectorAll('[data-del-photo]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Remove this photo from the website?')) return;
        try { await PGCC_AUTH.apiFetch(`/site/gallery/${b.dataset.delPhoto}`, { method: 'DELETE' }); PGCC_UI.toast('Photo removed', 'bi-trash3'); loadGallery(); }
        catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
      }));
    } catch (err) { galleryGrid.innerHTML = `<p class="muted">Could not load photos: ${escHtml(err.message)}</p>`; }
  }
  document.querySelector('#galleryForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, files = [...document.querySelector('#galleryInput').files];
    const msg = document.querySelector('#galleryMsg');
    msg.style.display = 'none';
    if (!files.length) { msg.textContent = 'Choose at least one photo.'; msg.style.display = 'block'; return; }
    const fd = new FormData();
    files.forEach(f => fd.append('photos', f));
    fd.append('caption', document.querySelector('#galleryCaption').value);
    const btn = form.querySelector('button[type="submit"]'), original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Uploading…';
    try {
      const res = await fetch(`${API_BASE_URL}/site/gallery`, { method: 'POST', headers: { Authorization: `Bearer ${PGCC_AUTH.token()}` }, body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Upload failed.');
      form.reset();
      PGCC_UI.toast(`${json.length} photo${json.length === 1 ? '' : 's'} added to the website`, 'bi-images');
      loadGallery();
    } catch (err) { msg.textContent = err.message; msg.style.display = 'block'; }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* =========================================================
     SUBSCRIBERS — emails left on the News page
     ========================================================= */
  async function loadSubscribers() {
    const body = document.querySelector('#subscribersBody');
    if (!body) return;
    try {
      const subs = await PGCC_AUTH.apiFetch('/site/subscribers');
      body.innerHTML = subs.map(s => `<tr><td>${escHtml(s.email)}</td><td>${new Date(s.createdAt).toLocaleDateString()}</td><td class="row-actions"><button class="icon-btn" data-del-sub="${s._id}" title="Remove"><i class="bi bi-trash3"></i></button></td></tr>`).join('')
        || '<tr><td colspan="3"><div class="empty-state"><div class="ic"><i class="bi bi-envelope-heart"></i></div><h4>No subscribers yet</h4></div></td></tr>';
      const copy = document.querySelector('#copySubscribersBtn');
      copy.style.display = subs.length ? '' : 'none';
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(subs.map(s => s.email).join(', ')); PGCC_UI.toast(`${subs.length} email${subs.length === 1 ? '' : 's'} copied`, 'bi-clipboard-check'); }
        catch (e) { PGCC_UI.toast('Could not copy — select the emails and copy them by hand', 'bi-exclamation-triangle'); }
      };
      body.querySelectorAll('[data-del-sub]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Remove this subscriber?')) return;
        try { await PGCC_AUTH.apiFetch(`/site/subscribers/${b.dataset.delSub}`, { method: 'DELETE' }); loadSubscribers(); }
        catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
      }));
    } catch (err) { body.innerHTML = `<tr><td colspan="3" class="muted">Could not load subscribers: ${escHtml(err.message)}</td></tr>`; }
  }

  /* =========================================================
     RATINGS & COMMENTS
     ========================================================= */
  async function loadReviews() {
    const body = document.querySelector('#reviewsBody');
    if (!body) return;
    try {
      const { rating, reviews } = await PGCC_AUTH.apiFetch('/reviews/all');
      document.querySelector('#reviewsAverage').textContent = rating === null ? 'No student ratings yet' : `${rating} out of 5`;
      body.innerHTML = reviews.map(r => `
        <tr><td><b>${escHtml(r.name)}</b><br><span class="muted" style="font-size:12px;">${r.role === 'instructor' ? 'Tutor' : 'Student'}${r.detail ? ' · ' + escHtml(r.detail) : ''}</span></td>
        <td style="white-space:nowrap;"><i class="bi bi-star-fill" style="color:var(--amber);"></i> ${r.rating}</td>
        <td style="white-space:pre-wrap;min-width:220px;">${escHtml(r.comment)}</td>
        <td><span class="pill ${r.hidden ? 'pill-amber' : 'pill-green'}">${r.hidden ? 'Hidden' : 'On website'}</span></td>
        <td class="row-actions" style="white-space:nowrap;"><button class="btn btn-outline btn-sm" data-hide-review="${r._id}" data-hidden="${r.hidden}">${r.hidden ? 'Show' : 'Hide'}</button><button class="icon-btn" data-del-review="${r._id}" title="Delete"><i class="bi bi-trash3"></i></button></td></tr>`).join('')
        || '<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-star"></i></div><h4>No comments yet</h4><p class="muted">The website keeps its sample testimonials until the first one is posted.</p></div></td></tr>';
      body.querySelectorAll('[data-hide-review]').forEach(b => b.addEventListener('click', async () => {
        try { await PGCC_AUTH.apiFetch(`/reviews/${b.dataset.hideReview}`, { method: 'PATCH', body: JSON.stringify({ hidden: b.dataset.hidden !== 'true' }) }); loadReviews(); }
        catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
      }));
      body.querySelectorAll('[data-del-review]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Delete this rating and comment permanently?')) return;
        try { await PGCC_AUTH.apiFetch(`/reviews/${b.dataset.delReview}`, { method: 'DELETE' }); loadReviews(); }
        catch (err) { PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
      }));
    } catch (err) { body.innerHTML = `<tr><td colspan="5" class="muted">Could not load comments: ${escHtml(err.message)}</td></tr>`; }
  }

  /* ---------------- boot ---------------- */
  loadReviews();
  loadGallery();
  loadSubscribers();
  loadOverview();
  loadStudents();
  loadPayments();
  loadApplications();
  loadCourses();
  loadAnnouncements();
  loadAnalytics();
  loadInstructors();
  loadExams();
  loadAssignments();
  loadBroadcastForm();
  loadBroadcastHistory();
  loadMessages();
  loadCareers();
  // Student ↔ school-office chats (shared by all admins)
  if (typeof PGCC_CHAT !== 'undefined') PGCC_CHAT.init({
    listSel: '#adminChatList', mainSel: '#adminChatMain', sectionId: 'student-chat', badgeSel: '#studentChatUnread',
    role: 'admin', emptyText: 'No enrolled students yet.', contactLabel: 'Students', scope: 'students'
  });
  // Tutor ↔ school-office chats (shared by all admins)
  tutorChat = typeof PGCC_CHAT !== 'undefined' ? PGCC_CHAT.init({
    listSel: '#adminTutorChatList', mainSel: '#adminTutorChatMain', sectionId: 'tutor-chat', badgeSel: '#tutorChatUnread',
    role: 'admin', emptyText: 'No tutors yet. Add one under Manage Tutors.', contactLabel: 'Tutors', scope: 'tutors'
  }) : null;
  PGCC_UI.animateVinesOnLoad();
});
