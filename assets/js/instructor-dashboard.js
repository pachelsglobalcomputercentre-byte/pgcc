/* =========================================================
   PGCC INSTITUTE — TUTOR (INSTRUCTOR) DASHBOARD
   Everything here is real data, limited to the courses an
   admin assigned to this tutor. Course content and CBT exam
   changes are sent to the admin for approval; assignments,
   grading, attendance and messages take effect immediately.
   ========================================================= */
document.addEventListener('DOMContentLoaded', () => {
  PGCC_UI.init('instructor');

  /* ---------- helpers ---------- */
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (p, o) => PGCC_AUTH.apiFetch(p, o);
  const toastErr = err => PGCC_UI.toast(err.message || String(err), 'bi-exclamation-triangle');
  const fmtDate = d => (d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const fmtDateTime = d => (d ? new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const pctText = v => (v === null || v === undefined ? '—' : `${v}%`);
  const ago = d => {
    if (!d) return 'Never';
    const days = Math.floor((Date.now() - new Date(d)) / 86400000);
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
  };
  const avatar = (p, alt) => p ? resolveUploadUrl(p) : (alt ? resolveUploadUrl(alt) : FALLBACK_IMG);
  const imgTag = (src, size = 34) => `<img src="${esc(src)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'" alt="" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex-shrink:0;">`;
  const empty = (icon, title, text = '') => `<div class="empty-state"><div class="ic"><i class="bi ${icon}"></i></div><h4>${title}</h4>${text ? `<p class="muted">${text}</p>` : ''}</div>`;
  const emptyRow = (cols, icon, title, text) => `<tr><td colspan="${cols}">${empty(icon, title, text)}</td></tr>`;
  function showFormError(scope, msg) {
    const el = scope.querySelector('.tutor-form-error');
    if (!el) return toastErr(new Error(msg));
    el.textContent = msg; el.style.display = msg ? 'block' : 'none';
  }
  async function busy(btn, fn) {
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Saving…';
    try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = original; }
  }
  // Multipart requests (files) can't go through apiFetch's JSON headers.
  async function formFetch(path, method, fd) {
    const res = await fetch(`${API_BASE_URL}${path}`, { method, headers: { Authorization: `Bearer ${PGCC_AUTH.token()}` }, body: fd });
    if (res.status === 401) { PGCC_AUTH.logout(); throw new Error('Session expired — please log in again.'); }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Request failed.');
    return json;
  }
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  /* ---------- state ---------- */
  let summary = null;
  let myCourses = [];       // full course docs
  let students = [];        // metrics rows
  let assignments = [];
  let exams = [];

  document.addEventListener('pgcc:profile-loaded', e => { $('#welcomeName').textContent = (e.detail?.name || 'Tutor').split(' ')[0]; });
  $('#welcomeName').textContent = (PGCC_AUTH.session()?.name || 'Tutor').split(' ')[0];

  function fillCourseSelects() {
    const titles = summary?.assignedCourses || [];
    $$('.tutor-course-select').forEach(sel => {
      const keep = sel.value;
      const all = sel.dataset.all ? `<option value="">${esc(sel.dataset.all)}</option>` : '';
      sel.innerHTML = all + titles.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
      if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    });
  }

  /* =========================================================
     OVERVIEW
     ========================================================= */
  async function loadSummary() {
    try {
      summary = await api('/instructor/summary');
    } catch (err) {
      $('#instructorStatCards').innerHTML = `<p class="muted">Could not load your dashboard: ${esc(err.message)}</p>`;
      return;
    }
    fillCourseSelects();
    const none = !summary.assignedCourses.length;
    $('#noCoursesNotice').style.display = none ? '' : 'none';
    $('#welcomeCourses').textContent = none ? 'No courses are assigned to you yet.' : `Teaching: ${summary.assignedCourses.join(', ')}`;
    const s = summary;
    $('#instructorStatCards').innerHTML = `
      <div class="stat-card"><div class="top"><div class="ic g"><i class="bi bi-people"></i></div></div><b class="num">${s.students}</b><span class="label">My Students</span></div>
      <div class="stat-card"><div class="top"><div class="ic a"><i class="bi bi-clipboard-check"></i></div>${s.toGrade ? `<span class="trend up">${s.toGrade} new</span>` : ''}</div><b class="num">${s.toGrade}</b><span class="label">Assignments to Grade</span></div>
      <div class="stat-card"><div class="top"><div class="ic s"><i class="bi bi-graph-up"></i></div></div><b class="num">${pctText(s.averageProgress)}</b><span class="label">Average Progress</span></div>
      <div class="stat-card"><div class="top"><div class="ic c"><i class="bi bi-calendar-check"></i></div></div><b class="num">${s.attendanceToday.marked ? `${s.attendanceToday.present}/${s.attendanceToday.marked}` : '—'}</b><span class="label">Present Today</span></div>`;
    const gc = $('#gradeCount');
    gc.textContent = s.toGrade; gc.style.display = s.toGrade ? '' : 'none';

    $('#myCoursesPreview').innerHTML = s.courses.length ? s.courses.map(c => `
      <div class="list-row">
        <div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-journal-bookmark"></i></div>
        <div class="body"><b>${esc(c.title)}</b><span>${c.students} student${c.students === 1 ? '' : 's'} · ${c.modules} modules · ${c.lessons} lessons</span></div>
        ${c.status === 'draft' ? '<span class="pill pill-amber" title="Changes are waiting for admin approval">Awaiting approval</span>' : '<span class="pill pill-green">Live</span>'}
      </div>`).join('') : empty('bi-journal-x', 'No courses yet');

    $('#studentProgressPreview').innerHTML = s.progressPreview.length ? s.progressPreview.map(st => `
      <div class="list-row" style="cursor:pointer;" data-record="${st.applicationId}">
        ${imgTag(avatar(st.profileImage, st.passportPhotoUrl), 36)}
        <div class="body"><b>${esc(st.name)}</b><span>${esc(st.course)} · last active ${ago(st.lastActive).toLowerCase()}</span></div>
        <div style="min-width:110px;"><div class="t-mini-bar"><span style="width:${st.progress}%"></span></div><span class="muted" style="font-size:11.5px;">${st.progress}% done</span></div>
      </div>`).join('') : empty('bi-people', 'No students yet');
    $$('#studentProgressPreview [data-record]').forEach(el => el.addEventListener('click', () => openStudentRecord(el.dataset.record)));
  }

  async function loadGradingPreview() {
    try {
      const queue = await api('/instructor/grading-queue');
      $('#gradingQueuePreview').innerHTML = queue.length ? queue.slice(0, 4).map(g => `
        <div class="list-row">
          ${imgTag(avatar(g.profileImage), 36)}
          <div class="body"><b>${esc(g.student)}</b><span>${esc(g.assignmentTitle)} · ${esc(g.course)}</span></div>
          <span class="muted" style="font-size:12px;">${fmtDate(g.submittedAt)}${g.late ? ' · <b style="color:#b3261e;">late</b>' : ''}</span>
        </div>`).join('') : empty('bi-check2-all', 'All caught up', 'No submissions waiting for a grade.');
    } catch (err) { $('#gradingQueuePreview').innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }

  /* =========================================================
     COURSE CONTENT (changes need admin approval)
     ========================================================= */
  let lessonQuill = null;
  let lessonTarget = null; // { moduleId, lessonId|null }
  let moduleTarget = null;
  const currentCourse = () => myCourses.find(c => c.title === $('#contentCourseSelect').value) || myCourses[0];
  const iconFor = t => ({ text: 'file-text', video: 'play-circle', pdf: 'file-earmark-pdf', doc: 'file-earmark-word', zip: 'file-earmark-zip', ppt: 'file-earmark-slides' }[t] || 'file-text');
  const isWord = l => !!l.fileUrl && (l.contentType === 'doc' || /\.docx(?:$|\?)/i.test(l.fileName || '') || /\.docx(?:$|\?)/i.test(l.fileUrl || ''));

  async function loadCourses() {
    try { myCourses = await api('/instructor/courses'); }
    catch (err) { $('#contentModules').innerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
    renderContent();
  }
  function replaceCourse(updated) {
    if (!updated?._id) return;
    myCourses = myCourses.map(c => (c._id === updated._id ? updated : c));
    renderContent();
    loadSummary();
  }

  function renderContent() {
    const course = currentCourse();
    $('#addModuleBtn').disabled = !course;
    const rmBtn = $('#reorderModulesBtn');
    rmBtn.style.display = course && course.modules.length > 1 ? '' : 'none';
    rmBtn.onclick = () => PGCC_BULK_LESSONS.reorderModules({ courseId: course._id, modules: course.modules, onDone: replaceCourse });
    if (!course) {
      $('#contentStatusBanner').innerHTML = '';
      $('#contentModules').innerHTML = empty('bi-journal-x', 'No courses assigned yet', 'Ask the admin to assign your course to you.');
      return;
    }
    const ed = course.lastEditedBy;
    $('#contentStatusBanner').innerHTML = course.status === 'published'
      ? `<div class="t-banner live"><i class="bi bi-broadcast"></i><div><b>Live — students can see this course.</b><br>Any change you make here is hidden from students until the admin approves it.</div></div>`
      : `<div class="t-banner draft"><i class="bi bi-hourglass-split"></i><div><b>Waiting for admin approval.</b> Students can't open this course until the admin clicks "Approve &amp; Publish".${ed?.name ? `<br>Last change by ${esc(ed.name)}${ed.role === 'admin' ? ' (admin)' : ''} on ${fmtDateTime(ed.at)}.` : ''}</div></div>`;

    $('#contentModules').innerHTML = course.modules.length ? course.modules.map((m, mi) => `
      <div class="t-module">
        <div class="t-module-head">
          <div class="flex items-center gap-8" style="flex-wrap:wrap;">
            <b>Module ${mi + 1}: ${esc(m.title)}</b>
            <span class="pill pill-outline" style="font-size:11px;"><i class="bi bi-calendar-week"></i> Week ${m.unlockWeek || 1}</span>
            ${m.quiz?.enabled ? `<span class="pill pill-green" style="font-size:11px;" title="Module quizzes are managed by the admin"><i class="bi bi-patch-question"></i> Quiz: ${m.quiz.questionPool?.length || 0} questions</span>` : ''}
          </div>
          <div class="row-actions">
            <button class="icon-btn" data-edit-module="${m._id}" title="Edit module"><i class="bi bi-pencil"></i></button>
            ${m.lessons.length > 1 ? `<button class="btn btn-outline btn-sm" data-reorder-lessons="${m._id}" title="Change the order of this module's lessons"><i class="bi bi-sort-numeric-down"></i> Reorder</button>` : ''}
            <button class="btn btn-outline btn-sm" data-bulk-lessons="${m._id}" title="Upload several lesson files at once"><i class="bi bi-files"></i> Upload many</button>
            <button class="icon-btn" data-add-lesson="${m._id}" title="Add lesson"><i class="bi bi-plus-lg"></i></button>
            <button class="icon-btn" data-delete-module="${m._id}" title="Delete module"><i class="bi bi-trash3"></i></button>
          </div>
        </div>
        ${m.lessons.length ? m.lessons.map(l => `
          <div class="list-row">
            <div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-${iconFor(isWord(l) ? 'doc' : l.contentType)}"></i></div>
            <div class="body"><b>${esc(l.title)}</b><span>${isWord(l) ? 'Word document' : esc(l.contentType)}${l.processedAt ? ' · edited' : ''}</span></div>
            <div class="row-actions">
              ${isWord(l) ? `<button class="btn btn-outline btn-sm" data-doc-lesson="${m._id}|${l._id}"><i class="bi bi-eye"></i> Preview &amp; Edit</button>` : ''}
              <button class="icon-btn" data-edit-lesson="${m._id}|${l._id}" title="Lesson settings / replace file"><i class="bi bi-pencil"></i></button>
              <button class="icon-btn" data-delete-lesson="${m._id}|${l._id}" title="Delete lesson"><i class="bi bi-trash3"></i></button>
            </div>
          </div>`).join('') : '<p class="muted" style="font-size:13px;margin:4px 0;">No lessons yet — click + to add one.</p>'}
      </div>`).join('') : empty('bi-collection', 'No modules yet', 'Click "Add Module" to start building this course.');

    const host = $('#contentModules');
    host.querySelectorAll('[data-edit-module]').forEach(b => b.addEventListener('click', () => openModuleModal(b.dataset.editModule)));
    host.querySelectorAll('[data-add-lesson]').forEach(b => b.addEventListener('click', () => openLessonModal(b.dataset.addLesson, null)));
    host.querySelectorAll('[data-reorder-lessons]').forEach(b => b.addEventListener('click', () => {
      const mod = course.modules.find(x => x._id === b.dataset.reorderLessons);
      PGCC_BULK_LESSONS.reorder({ courseId: course._id, moduleId: mod._id, moduleTitle: mod.title, lessons: mod.lessons, onDone: replaceCourse });
    }));
    host.querySelectorAll('[data-bulk-lessons]').forEach(b => b.addEventListener('click', () => {
      const mod = course.modules.find(x => x._id === b.dataset.bulkLessons);
      PGCC_BULK_LESSONS.open({ courseId: course._id, moduleId: mod._id, moduleTitle: mod.title, onDone: replaceCourse });
    }));
    host.querySelectorAll('[data-edit-lesson]').forEach(b => b.addEventListener('click', () => { const [m, l] = b.dataset.editLesson.split('|'); openLessonModal(m, l); }));
    host.querySelectorAll('[data-delete-module]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Delete this module and all its lessons? Students lose it once the admin approves.')) return;
      try { replaceCourse(await api(`/courses/${course._id}/modules/${b.dataset.deleteModule}`, { method: 'DELETE' })); PGCC_UI.toast('Module deleted — waiting for admin approval', 'bi-trash'); }
      catch (err) { toastErr(err); }
    }));
    host.querySelectorAll('[data-delete-lesson]').forEach(b => b.addEventListener('click', async () => {
      const [m, l] = b.dataset.deleteLesson.split('|');
      if (!confirm('Delete this lesson?')) return;
      try { replaceCourse(await api(`/courses/${course._id}/modules/${m}/lessons/${l}`, { method: 'DELETE' })); PGCC_UI.toast('Lesson deleted — waiting for admin approval', 'bi-trash'); }
      catch (err) { toastErr(err); }
    }));
    host.querySelectorAll('[data-doc-lesson]').forEach(b => b.addEventListener('click', () => {
      const [mId, lId] = b.dataset.docLesson.split('|');
      const lesson = course.modules.find(x => x._id === mId)?.lessons.find(x => x._id === lId);
      if (lesson) PGCC_DOC_EDITOR.open({ courseId: course._id, moduleId: mId, lesson, onSaved: replaceCourse });
    }));
  }
  $('#contentCourseSelect').addEventListener('change', renderContent);

  // Module modal
  function openModuleModal(moduleId) {
    moduleTarget = moduleId;
    const f = $('#moduleForm');
    f.reset(); showFormError(f, '');
    $('#moduleModalTitle').textContent = moduleId ? 'Edit Module' : 'Add Module';
    if (moduleId) {
      const m = currentCourse().modules.find(x => x._id === moduleId);
      f.elements.title.value = m.title; f.elements.unlockWeek.value = m.unlockWeek || 1; // (form.title is the form's own attribute, so use .elements)
    }
    $('#moduleModal').classList.add('open');
  }
  $('#addModuleBtn').addEventListener('click', () => openModuleModal(null));
  $('#moduleForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, course = currentCourse();
    showFormError(f, '');
    try {
      await busy(f.querySelector('button[type=submit]'), async () => {
        const body = JSON.stringify({ title: f.elements.title.value.trim(), unlockWeek: Number(f.elements.unlockWeek.value) || 1 });
        const updated = moduleTarget
          ? await api(`/courses/${course._id}/modules/${moduleTarget}`, { method: 'PUT', body })
          : await api(`/courses/${course._id}/modules`, { method: 'POST', body });
        replaceCourse(updated);
        $('#moduleModal').classList.remove('open');
        PGCC_UI.toast('Module saved — waiting for admin approval', 'bi-hourglass-split');
      });
    } catch (err) { showFormError(f, err.message); }
  });

  // Lesson modal
  function toggleLessonFields(type) {
    $('#tLessonTextWrap').style.display = type === 'text' ? '' : 'none';
    $('#tLessonVideoWrap').style.display = type === 'video' ? '' : 'none';
    $('#tLessonFileWrap').style.display = ['pdf', 'doc', 'zip', 'ppt'].includes(type) ? '' : 'none';
    $('#tLessonFile').accept = { pdf: '.pdf,application/pdf', doc: '.docx', zip: '.zip', ppt: '.ppt,.pptx' }[type] || '';
    if (type === 'text' && !lessonQuill) lessonQuill = initRichEditor('#tLessonQuill');
  }
  $('#tLessonType').addEventListener('change', e => toggleLessonFields(e.target.value));
  let lessonPractice = null; // practice editor fields (coding courses)
  function openLessonModal(moduleId, lessonId) {
    lessonTarget = { moduleId, lessonId };
    const modal = $('#lessonModal');
    showFormError(modal, '');
    $('#lessonModalTitle').textContent = lessonId ? 'Edit Lesson' : 'Add Lesson';
    $('#tLessonFile').value = '';
    const lesson = lessonId ? currentCourse().modules.find(m => m._id === moduleId)?.lessons.find(l => l._id === lessonId) : null;
    $('#tLessonTitle').value = lesson?.title || '';
    const type = lesson ? (isWord(lesson) ? 'doc' : lesson.contentType) : 'doc';
    $('#tLessonType').value = type;
    toggleLessonFields(type);
    if (lessonQuill) lessonQuill.root.innerHTML = lesson?.richTextHtml || '';
    $('#tLessonVideo').value = lesson?.videoUrl || '';
    if (!lessonPractice) lessonPractice = PGCC_PRACTICE.lessonFields($('#tLessonPracticeHost'));
    lessonPractice.show(!!currentCourse().codingCourse);
    lessonPractice.set(lesson?.practice || {});
    $('#tLessonFileHint').textContent = lesson?.fileName ? `Current file: ${lesson.fileName}${lesson.processedAt ? ' — uploading a new file replaces the edited version' : ''}` : (type === 'doc' ? 'Students read it in their portal with the same fonts and images, and cannot download it.' : '');
    modal.classList.add('open');
  }
  $('#tSaveLessonBtn').addEventListener('click', async () => {
    const modal = $('#lessonModal'), course = currentCourse();
    showFormError(modal, '');
    const title = $('#tLessonTitle').value.trim();
    const type = $('#tLessonType').value;
    const file = $('#tLessonFile').files[0];
    if (!title) return showFormError(modal, 'Give the lesson a title.');
    if (['pdf', 'doc', 'zip', 'ppt'].includes(type) && !file && !lessonTarget.lessonId) return showFormError(modal, 'Choose the file to upload.');
    if (type === 'doc' && file && !/\.docx$/i.test(file.name)) return showFormError(modal, 'Word lessons must be a .docx file (in Word: File → Save As → Word Document).');
    const fd = new FormData();
    fd.append('title', title); fd.append('contentType', type);
    if (type === 'text') fd.append('richTextHtml', lessonQuill ? lessonQuill.root.innerHTML : '');
    if (type === 'video') fd.append('videoUrl', $('#tLessonVideo').value.trim());
    if (file) fd.append('file', file);
    if (course.codingCourse) lessonPractice.appendTo(fd);
    try {
      await busy($('#tSaveLessonBtn'), async () => {
        const { moduleId, lessonId } = lessonTarget;
        const updated = lessonId
          ? await formFetch(`/courses/${course._id}/modules/${moduleId}/lessons/${lessonId}`, 'PUT', fd)
          : await formFetch(`/courses/${course._id}/modules/${moduleId}/lessons`, 'POST', fd);
        replaceCourse(updated);
        modal.classList.remove('open');
        PGCC_UI.toast('Lesson saved — waiting for admin approval', 'bi-hourglass-split');
      });
    } catch (err) { showFormError(modal, err.message); }
  });

  /* =========================================================
     ASSIGNMENTS
     ========================================================= */
  let assignmentTarget = null;
  async function loadAssignments() {
    try { assignments = await api('/assignments'); }
    catch (err) { $('#instructorAssignmentsBody').innerHTML = emptyRow(5, 'bi-wifi-off', 'Could not load assignments', esc(err.message)); return; }
    $('#instructorAssignmentsBody').innerHTML = assignments.length ? assignments.map(a => `
      <tr>
        <td><b>${esc(a.title)}</b>${a.attachmentName ? `<br><span class="muted" style="font-size:11.5px;"><i class="bi bi-paperclip"></i> ${esc(a.attachmentName)}</span>` : ''}</td>
        <td>${esc(a.course)}</td>
        <td>${fmtDate(a.dueDate)}</td>
        <td>${a.submittedCount} submitted${a.submittedCount - a.gradedCount > 0 ? ` · <b style="color:var(--amber-ink);">${a.submittedCount - a.gradedCount} to grade</b>` : ''}</td>
        <td class="row-actions">
          <button class="btn btn-outline btn-sm" data-subs="${a._id}"><i class="bi bi-inbox"></i> Submissions</button>
          <button class="icon-btn" data-edit-asg="${a._id}" title="Edit"><i class="bi bi-pencil"></i></button>
          <button class="icon-btn" data-del-asg="${a._id}" title="Delete"><i class="bi bi-trash3"></i></button>
        </td>
      </tr>`).join('') : emptyRow(5, 'bi-file-earmark-plus', 'No assignments yet', 'Click "New Assignment" to set one.');
    $$('[data-subs]').forEach(b => b.addEventListener('click', () => openSubmissions(b.dataset.subs)));
    $$('[data-edit-asg]').forEach(b => b.addEventListener('click', () => openAssignmentModal(b.dataset.editAsg)));
    $$('[data-del-asg]').forEach(b => b.addEventListener('click', async () => {
      const a = assignments.find(x => x._id === b.dataset.delAsg);
      if (!confirm(`Delete "${a.title}"? Every student submission for it is deleted too. This cannot be undone.`)) return;
      try { await api(`/assignments/${a._id}`, { method: 'DELETE' }); PGCC_UI.toast('Assignment deleted', 'bi-trash'); loadAssignments(); loadSummary(); }
      catch (err) { toastErr(err); }
    }));
  }
  function openAssignmentModal(id) {
    assignmentTarget = id;
    const f = $('#assignmentForm');
    f.reset(); showFormError(f, '');
    fillCourseSelects();
    $('#assignmentModalTitle').textContent = id ? 'Edit Assignment' : 'New Assignment';
    $('#assignmentFileHint').textContent = '';
    if (id) {
      const a = assignments.find(x => x._id === id);
      f.elements.title.value = a.title; f.elements.course.value = a.course; f.elements.maxScore.value = a.maxScore || 100;
      f.elements.instructions.value = a.instructions || '';
      f.elements.dueDate.value = a.dueDate ? new Date(a.dueDate).toISOString().slice(0, 10) : '';
      if (a.attachmentName) $('#assignmentFileHint').textContent = `Current file: ${a.attachmentName}`;
    }
    $('#assignmentModal').classList.add('open');
  }
  $('#newAssignmentBtn').addEventListener('click', () => {
    if (!summary?.assignedCourses?.length) return toastErr(new Error('No courses are assigned to you yet.'));
    openAssignmentModal(null);
  });
  $('#assignmentForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    showFormError(f, '');
    const fd = new FormData(f);
    if (!f.elements.attachment.files[0]) fd.delete('attachment');
    try {
      await busy(f.querySelector('button[type=submit]'), async () => {
        if (assignmentTarget) await formFetch(`/assignments/${assignmentTarget}`, 'PUT', fd);
        else await formFetch('/assignments', 'POST', fd);
        $('#assignmentModal').classList.remove('open');
        PGCC_UI.toast(assignmentTarget ? 'Assignment updated' : 'Assignment created — students can see it now', 'bi-send-check');
        loadAssignments();
      });
    } catch (err) { showFormError(f, err.message); }
  });

  /* =========================================================
     GRADING (shared card used in the queue and per assignment)
     ========================================================= */
  function gradeCardHTML(g) {
    return `
      <div class="panel" style="margin:0;" data-grade-card="${g._id}">
        <div class="flex items-center gap-12" style="margin-bottom:10px;flex-wrap:wrap;">
          ${imgTag(avatar(g.profileImage), 40)}
          <div style="flex:1;min-width:180px;"><b>${esc(g.student)}</b><br><span class="muted" style="font-size:12.5px;">${esc(g.assignmentTitle || '')}${g.course ? ' · ' + esc(g.course) : ''}</span></div>
          <span class="muted" style="font-size:12.5px;">Submitted ${fmtDateTime(g.submittedAt)}${g.late ? ' · <b style="color:#b3261e;">late</b>' : ''}</span>
        </div>
        ${g.textAnswer ? `<div style="white-space:pre-wrap;background:var(--paper-2);border-radius:var(--r-md);padding:12px;font-size:14px;margin-bottom:10px;">${esc(g.textAnswer)}</div>` : ''}
        ${g.fileUrl ? `<a class="btn btn-outline btn-sm" style="margin-bottom:10px;" href="${esc(resolveUploadUrl(g.fileUrl))}" target="_blank" rel="noopener"><i class="bi bi-paperclip"></i> ${esc(g.fileName || 'Open file')}</a>` : ''}
        <form class="grade-form" data-sub="${g._id}">
          <div class="form-row">
            <div class="form-field"><label>Score (out of ${g.maxScore || 100}) *</label><input type="number" class="form-control" name="score" min="0" max="${g.maxScore || 100}" step="0.5" value="${g.score ?? ''}" required></div>
            <div class="form-field"><label>Feedback</label><input class="form-control" name="feedback" maxlength="2000" value="${esc(g.feedback || '')}" placeholder="Well done — next time…"></div>
          </div>
          ${g.status === 'graded' ? `<p class="muted" style="font-size:12px;margin:-6px 0 10px;">Graded ${fmtDateTime(g.gradedAt)}${g.gradedByName ? ' by ' + esc(g.gradedByName) : ''}</p>` : ''}
          <button type="submit" class="btn btn-primary btn-sm"><i class="bi bi-check2"></i> ${g.status === 'graded' ? 'Update Grade' : 'Save Grade'}</button>
        </form>
      </div>`;
  }
  function wireGradeForms(host, onDone) {
    host.querySelectorAll('.grade-form').forEach(f => f.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await busy(f.querySelector('button'), async () => {
          await api(`/assignments/submissions/${f.dataset.sub}/grade`, { method: 'PUT', body: JSON.stringify({ score: Number(f.elements.score.value), feedback: f.elements.feedback.value }) });
        });
        PGCC_UI.toast('Grade saved — the student has been notified', 'bi-check2-circle');
        onDone?.();
        loadSummary(); loadGradingPreview(); loadAssignments();
      } catch (err) { toastErr(err); }
    }));
  }
  let gradeTab = 'pending';
  async function loadGradingQueue() {
    const host = $('#gradingQueueFull');
    host.innerHTML = '<p class="muted">Loading…</p>';
    try {
      const list = await api(`/instructor/grading-queue${gradeTab === 'graded' ? '?status=graded' : ''}`);
      host.innerHTML = list.length ? list.map(gradeCardHTML).join('') : empty(gradeTab === 'graded' ? 'bi-archive' : 'bi-check2-all', gradeTab === 'graded' ? 'Nothing graded yet' : 'All caught up', gradeTab === 'graded' ? '' : 'No submissions are waiting for a grade.');
      wireGradeForms(host, loadGradingQueue);
    } catch (err) { host.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }
  $$('[data-grade-tab]').forEach(b => b.addEventListener('click', () => {
    gradeTab = b.dataset.gradeTab;
    $$('[data-grade-tab]').forEach(x => x.classList.toggle('active', x === b));
    loadGradingQueue();
  }));
  async function openSubmissions(assignmentId) {
    const a = assignments.find(x => x._id === assignmentId);
    $('#submissionsModalTitle').textContent = `Submissions — ${a.title}`;
    const body = $('#submissionsModalBody');
    body.innerHTML = '<p class="muted">Loading…</p>';
    $('#submissionsModal').classList.add('open');
    try {
      const subs = await api(`/assignments/${assignmentId}/submissions`);
      body.innerHTML = subs.length ? `<div style="display:flex;flex-direction:column;gap:12px;">${subs.map(s => gradeCardHTML({ ...s, assignmentTitle: '', course: '', maxScore: a.maxScore })).join('')}</div>` : empty('bi-inbox', 'No submissions yet');
      wireGradeForms(body, () => openSubmissions(assignmentId));
    } catch (err) { body.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }

  /* =========================================================
     CBT EXAMS (need admin approval)
     ========================================================= */
  let examTarget = null;
  async function loadExams() {
    try { exams = await api('/exams'); }
    catch (err) { $('#instructorExamsBody').innerHTML = emptyRow(6, 'bi-wifi-off', 'Could not load exams', esc(err.message)); return; }
    $('#instructorExamsBody').innerHTML = exams.length ? exams.map(e => `
      <tr>
        <td><b>${esc(e.title)}</b><br><span class="muted" style="font-size:11.5px;">${e.durationMinutes} min · ${e.kind === 'final' ? '<i class="bi bi-trophy"></i> Final exam (after all modules)' : e.moduleLabel ? 'Exam for ' + esc(e.moduleLabel) : 'No module set — edit to choose one'}</span></td>
        <td>${esc(e.course)}</td>
        <td>${e.questionCount}${e.questionCount > 20 ? '<br><span class="muted" style="font-size:11.5px;">20 per student</span>' : ''}</td>
        <td>${e.attempts}${e.averageScore !== null ? ` · avg ${e.averageScore}%` : ''}</td>
        <td>${e.status === 'draft' ? '<span class="pill pill-amber" title="Waiting for the admin to approve">Awaiting approval</span>' : '<span class="pill pill-green">Live</span>'}</td>
        <td class="row-actions">
          ${e.attempts ? `<button class="btn btn-outline btn-sm" data-exam-results="${e._id}"><i class="bi bi-bar-chart"></i> Results</button>` : ''}
          <button class="icon-btn" data-edit-exam="${e._id}" title="Edit"><i class="bi bi-pencil"></i></button>
          ${e.status === 'draft' && !e.attempts ? `<button class="icon-btn" data-del-exam="${e._id}" title="Delete"><i class="bi bi-trash3"></i></button>` : ''}
        </td>
      </tr>`).join('') : emptyRow(6, 'bi-pencil-square', 'No exams yet', 'Click "New Exam" to build one.');
    $$('[data-edit-exam]').forEach(b => b.addEventListener('click', () => openExamModal(b.dataset.editExam)));
    $$('[data-exam-results]').forEach(b => b.addEventListener('click', () => openExamResults(b.dataset.examResults)));
    $$('[data-del-exam]').forEach(b => b.addEventListener('click', async () => {
      const e = exams.find(x => x._id === b.dataset.delExam);
      if (!confirm(`Delete the draft exam "${e.title}"?`)) return;
      try { await api(`/exams/${e._id}`, { method: 'DELETE' }); PGCC_UI.toast('Exam deleted', 'bi-trash'); loadExams(); }
      catch (err) { toastErr(err); }
    }));
  }

  const LETTERS = ['A', 'B', 'C', 'D'];
  function questionHTML(q = { questionText: '', options: ['', '', '', ''], correctIndex: 0 }, i = 0) {
    const name = `correct_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return `
      <div class="t-q" data-qid="${esc(q._id || '')}" data-img="${esc(q.imageUrl || '')}">
        <div class="flex justify-between items-center" style="margin-bottom:8px;"><b class="q-no">Question ${i + 1}</b><button type="button" class="icon-btn q-remove" title="Remove question"><i class="bi bi-trash3"></i></button></div>
        <div class="form-field" style="margin-bottom:10px;"><textarea class="form-control q-text" style="min-height:60px;" placeholder="Question text">${esc(q.questionText)}</textarea></div>
        ${LETTERS.map((L, oi) => `
          <div class="opt">
            <input type="text" class="form-control q-opt" placeholder="Option ${L}" value="${esc(q.options?.[oi] || '')}">
            <label><input type="radio" name="${name}" class="q-correct" value="${oi}" ${Number(q.correctIndex) === oi ? 'checked' : ''}> Correct</label>
          </div>`).join('')}
      </div>`;
  }
  const MODULE_EXAM_QUESTIONS = 20; // must match the server
  function renumberQuestions() {
    $$('#tExamQuestions .t-q').forEach((el, i) => { el.querySelector('.q-no').textContent = `Question ${i + 1}`; });
    const n = $$('#tExamQuestions .t-q').length, isModule = $('#tExamKind').value !== 'final';
    const note = !n ? '' : n > MODULE_EXAM_QUESTIONS
      ? `Each student gets ${MODULE_EXAM_QUESTIONS} of these ${n}, picked at random and shuffled.`
      : `Each student gets all ${n}, in a shuffled order. Add more and each student gets a different ${MODULE_EXAM_QUESTIONS}.`;
    $('#tExamCount').innerHTML = (isModule
      ? `${n} <span class="pill ${n >= MODULE_EXAM_QUESTIONS ? 'pill-green' : 'pill-amber'}" style="font-size:11px;">${n >= MODULE_EXAM_QUESTIONS ? 'Ready' : `${MODULE_EXAM_QUESTIONS - n} more needed`}</span>`
      : `${n}`) + (note ? `<span class="muted" style="display:block;font-size:12.5px;font-weight:400;margin-top:2px;">${note}</span>` : '');
  }
  /* Modules of the chosen course; ones that already have an exam are marked. */
  function fillExamModules(selectedId = $('#tExamModule').value) {
    const title = $('#tExamCourse').value;
    const course = (myCourses || []).find(c => c.title === title);
    const modules = course?.modules || [];
    const finalExists = exams.some(e => e.course === title && e.kind === 'final' && e._id !== examTarget);
    const finalOpt = $('#tExamKind option[value="final"]');
    finalOpt.disabled = finalExists;
    finalOpt.textContent = finalExists ? 'Final exam — this course already has one' : 'Final exam — after every module';
    if (finalExists && $('#tExamKind').value === 'final') $('#tExamKind').value = 'module';
    $('#tExamModuleField').style.display = $('#tExamKind').value === 'final' ? 'none' : '';
    const taken = new Set(exams.filter(e => e.course === title && e.kind !== 'final' && e.moduleId && e._id !== examTarget).map(e => String(e.moduleId)));
    $('#tExamModule').innerHTML = modules.length
      ? '<option value="">Choose a module…</option>' + modules.map((m, i) => `<option value="${m._id}" ${taken.has(String(m._id)) ? 'disabled' : ''}>Module ${i + 1}: ${esc(m.title)}${taken.has(String(m._id)) ? ' — has an exam' : ''}</option>`).join('')
      : '<option value="">This course has no modules yet</option>';
    if (selectedId && modules.some(m => String(m._id) === String(selectedId))) $('#tExamModule').value = selectedId;
    renumberQuestions();
  }
  $('#tExamCourse').addEventListener('change', () => fillExamModules(''));
  $('#tExamKind').addEventListener('change', () => fillExamModules());
  function addQuestions(list) {
    const host = $('#tExamQuestions');
    list.forEach(q => host.insertAdjacentHTML('beforeend', questionHTML(q, host.children.length)));
    host.querySelectorAll('.q-remove').forEach(b => { b.onclick = () => { b.closest('.t-q').remove(); renumberQuestions(); }; });
    renumberQuestions();
  }
  function collectQuestions() {
    return $$('#tExamQuestions .t-q').map(el => ({
      questionText: el.querySelector('.q-text').value.trim(),
      options: [...el.querySelectorAll('.q-opt')].map(i => i.value.trim()),
      correctIndex: Number(el.querySelector('.q-correct:checked')?.value ?? -1),
      // kept so saving doesn't change the question's id (students' papers point at it) or drop its picture
      ...(el.dataset.qid ? { _id: el.dataset.qid } : {}), imageUrl: el.dataset.img || ''
    }));
  }
  async function openExamModal(id) {
    examTarget = id;
    const modal = $('#examModal');
    showFormError(modal, '');
    fillCourseSelects();
    $('#examModalTitle').textContent = id ? 'Edit Exam' : 'New Exam';
    $('#tExamQuestions').innerHTML = '';
    $('#tExamPaste').value = '';
    if (id) {
      try {
        const e = await api(`/exams/${id}`);
        $('#tExamTitle').value = e.title; $('#tExamCourse').value = e.course;
        $('#tExamDuration').value = e.durationMinutes || 30; $('#tExamKind').value = e.kind === 'final' ? 'final' : 'module';
        addQuestions(e.questions);
        fillExamModules(e.moduleId || '');
      } catch (err) { return toastErr(err); }
    } else {
      $('#tExamTitle').value = ''; $('#tExamDuration').value = 30; $('#tExamKind').value = 'module';
      addQuestions([undefined]);
      fillExamModules('');
    }
    $('#tExamSave').innerHTML = '<i class="bi bi-send-check"></i> Save &amp; Send for Approval';
    modal.classList.add('open');
  }
  $('#newExamBtn').addEventListener('click', () => {
    if (!summary?.assignedCourses?.length) return toastErr(new Error('No courses are assigned to you yet.'));
    openExamModal(null);
  });
  $('#tExamAddQ').addEventListener('click', () => addQuestions([undefined]));
  $('#tExamPasteBtn').addEventListener('click', () => {
    const lines = $('#tExamPaste').value.split('\n').map(l => l.trim()).filter(Boolean);
    const parsed = [], bad = [];
    lines.forEach((line, i) => {
      const parts = line.split('|').map(p => p.trim());
      const letter = (parts[5] || '').toUpperCase();
      if (parts.length !== 6 || !parts[0] || parts.slice(1, 5).some(p => !p) || !LETTERS.includes(letter)) bad.push(i + 1);
      else parsed.push({ questionText: parts[0], options: parts.slice(1, 5), correctIndex: LETTERS.indexOf(letter) });
    });
    // Drop the empty starter question if it's still blank.
    $$('#tExamQuestions .t-q').forEach(el => { if (!el.querySelector('.q-text').value.trim() && [...el.querySelectorAll('.q-opt')].every(i => !i.value.trim())) el.remove(); });
    addQuestions(parsed);
    renumberQuestions();
    PGCC_UI.toast(`${parsed.length} question(s) added${bad.length ? ` — line(s) ${bad.join(', ')} skipped (check the format)` : ''}`, bad.length ? 'bi-exclamation-triangle' : 'bi-check2-circle');
    if (parsed.length) $('#tExamPaste').value = '';
  });
  $('#tExamSave').addEventListener('click', async () => {
    const modal = $('#examModal');
    showFormError(modal, '');
    const questions = collectQuestions();
    const title = $('#tExamTitle').value.trim();
    if (!title) return showFormError(modal, 'Give the exam a title.');
    if (!questions.length) return showFormError(modal, 'Add at least one question.');
    const badQ = questions.findIndex(q => !q.questionText || q.options.some(o => !o) || q.correctIndex < 0);
    if (badQ >= 0) return showFormError(modal, `Question ${badQ + 1} needs its text, all four options, and the correct answer ticked.`);
    const kind = $('#tExamKind').value, moduleId = kind === 'final' ? '' : $('#tExamModule').value;
    if (kind !== 'final' && !moduleId) return showFormError(modal, 'Choose which module this exam is for.');
    if (kind !== 'final' && questions.length < MODULE_EXAM_QUESTIONS) return showFormError(modal, `A module exam needs at least ${MODULE_EXAM_QUESTIONS} questions — this one has ${questions.length}.`);
    const body = JSON.stringify({ title, course: $('#tExamCourse').value, durationMinutes: Number($('#tExamDuration').value) || 30, kind, moduleId, questions });
    try {
      await busy($('#tExamSave'), async () => {
        if (examTarget) await api(`/exams/${examTarget}`, { method: 'PUT', body });
        else await api('/exams', { method: 'POST', body });
      });
      modal.classList.remove('open');
      PGCC_UI.toast('Exam saved — waiting for admin approval before students see it', 'bi-hourglass-split');
      loadExams(); loadSummary();
    } catch (err) { showFormError(modal, err.message); }
  });
  async function openExamResults(id) {
    const e = exams.find(x => x._id === id);
    $('#examResultsTitle').textContent = `Results — ${e.title}`;
    const body = $('#examResultsBody');
    body.innerHTML = '<p class="muted">Loading…</p>';
    $('#examResultsModal').classList.add('open');
    try {
      const rows = await api(`/exams/${id}/results`);
      body.innerHTML = rows.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Student</th><th>Score</th><th>Correct</th><th>Submitted</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td><b>${esc(r.student)}</b><br><span class="muted" style="font-size:11.5px;">${esc(r.email)}</span></td><td><b>${r.score}%</b></td><td>${r.correctCount}/${r.totalQuestions}${r.timeExpired ? ' <span class="pill pill-amber" style="font-size:10.5px;">time up</span>' : ''}</td><td>${fmtDateTime(r.submittedAt)}</td></tr>`).join('')}
      </tbody></table></div>` : empty('bi-bar-chart', 'No one has taken it yet');
    } catch (err) { body.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }

  /* =========================================================
     STUDENTS + PROGRESS
     ========================================================= */
  async function loadStudents() {
    try { students = await api('/instructor/students'); }
    catch (err) {
      const msg = emptyRow(7, 'bi-people', 'No students to show', esc(err.message));
      $('#manageStudentsBody').innerHTML = msg; $('#studentProgressFullBody').innerHTML = msg;
      return;
    }
    renderStudents(); renderProgress();
  }
  function renderStudents() {
    const q = $('#studentSearchInput').value.trim().toLowerCase();
    const course = $('#studentsCourseFilter').value;
    const rows = students.filter(s => (!course || s.course === course) && (!q || s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)));
    $('#manageStudentsBody').innerHTML = rows.length ? rows.map(s => `
      <tr>
        <td><div class="flex items-center gap-8">${imgTag(avatar(s.profileImage, s.passportPhotoUrl))}<div><b>${esc(s.name)}</b><br><span class="muted" style="font-size:11.5px;">${esc(s.email)}</span></div></div></td>
        <td>${esc(s.course)}<br><span class="pill ${s.deliveryMode === 'physical' ? 'pill-amber' : 'pill-sky'}" style="font-size:10.5px;">${s.deliveryMode === 'physical' ? 'Physical' : 'Online'}</span>${s.enrollmentStatus === 'approved' ? ' <span class="pill pill-outline" style="font-size:10.5px;" title="Approved but not yet paid">unpaid</span>' : ''}</td>
        <td style="min-width:120px;"><div class="t-mini-bar"><span style="width:${s.progress}%"></span></div><span class="muted" style="font-size:11.5px;">${s.progress}% · ${s.completedModules}/${s.totalModules} modules</span></td>
        <td>${pctText(s.assignmentAverage)}${s.assignmentsToGrade ? `<br><span style="font-size:11.5px;color:var(--amber-ink);">${s.assignmentsToGrade} to grade</span>` : ''}</td>
        <td>${pctText(s.attendanceRate)}</td>
        <td>${ago(s.lastActive)}</td>
        <td class="row-actions">
          <button class="icon-btn" data-msg="${s.userId}" title="Message"><i class="bi bi-chat-dots"></i></button>
          <button class="btn btn-outline btn-sm" data-record="${s.applicationId}"><i class="bi bi-person-lines-fill"></i> Record</button>
        </td>
      </tr>`).join('') : emptyRow(7, 'bi-people', students.length ? 'No students match' : 'No students yet', students.length ? '' : 'Students appear here once they are approved into your course.');
    $$('#manageStudentsBody [data-record]').forEach(b => b.addEventListener('click', () => openStudentRecord(b.dataset.record)));
    $$('#manageStudentsBody [data-msg]').forEach(b => b.addEventListener('click', () => messageStudent(b.dataset.msg)));
  }
  $('#studentSearchInput').addEventListener('input', renderStudents);
  $('#studentsCourseFilter').addEventListener('change', renderStudents);

  function renderProgress() {
    const course = $('#progressCourseFilter').value;
    const rows = students.filter(s => !course || s.course === course).slice().sort((a, b) => a.progress - b.progress);
    $('#studentProgressFullBody').innerHTML = rows.length ? rows.map(s => `
      <tr style="cursor:pointer;" data-record="${s.applicationId}">
        <td><div class="flex items-center gap-8">${imgTag(avatar(s.profileImage, s.passportPhotoUrl))}<div><b>${esc(s.name)}</b><br><span class="muted" style="font-size:11.5px;">${esc(s.course)}</span></div></div></td>
        <td>${s.completedModules}/${s.totalModules}</td>
        <td style="min-width:140px;"><div class="t-mini-bar"><span style="width:${s.progress}%"></span></div><span class="muted" style="font-size:11.5px;">${s.progress}%</span></td>
        <td>${pctText(s.assignmentAverage)}</td>
        <td>${s.overallGrade === null || s.overallGrade === undefined ? '—' : `<b>${s.overallGrade}%</b>`}</td>
        <td>${pctText(s.attendanceRate)}</td>
      </tr>`).join('') : emptyRow(6, 'bi-graph-up-arrow', 'No students yet');
    $$('#studentProgressFullBody [data-record]').forEach(r => r.addEventListener('click', () => openStudentRecord(r.dataset.record)));
  }
  $('#progressCourseFilter').addEventListener('change', renderProgress);

  async function openStudentRecord(applicationId) {
    const body = $('#studentProfileModalBody');
    body.innerHTML = '<p class="muted">Loading…</p>';
    $('#studentProfileModal').classList.add('open');
    try {
      const s = await api(`/instructor/students/${applicationId}`);
      const photo = avatar(s.profileImage, s.passportPhotoUrl);
      const tile = (label, value) => `<div style="background:var(--paper-2);border-radius:var(--r-md);padding:12px;"><span class="muted" style="font-size:11.5px;">${label}</span><b style="display:block;font-size:18px;">${value}</b></div>`;
      body.innerHTML = `
        <div class="flex items-center gap-16" style="margin-bottom:16px;flex-wrap:wrap;">
          <img src="${esc(photo)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}'" alt="" style="width:64px;height:64px;border-radius:14px;object-fit:cover;">
          <div style="flex:1;min-width:180px;"><h3 style="margin-bottom:2px;">${esc(s.name)}</h3><span class="muted" style="font-size:13px;">${esc(s.email)}${s.phone ? ' · ' + esc(s.phone) : ''}</span><br><span class="muted" style="font-size:12.5px;">${esc(s.course)} · ${s.deliveryMode === 'physical' ? 'Physical' : 'Online'} · enrolled ${fmtDate(s.enrolledAt)} · last active ${ago(s.lastActive).toLowerCase()}</span></div>
          <button class="btn btn-primary btn-sm" id="recordMsgBtn"><i class="bi bi-chat-dots"></i> Message</button>
        </div>
        <div class="grid grid-2" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:18px;">
          ${tile('Progress', s.progress + '%')}${tile('Overall grade', s.grade ? s.grade.overall + '%' : '—')}${tile('Assignment avg', pctText(s.assignmentAverage))}${tile('Attendance', pctText(s.attendanceRate))}
        </div>
        <p class="eyebrow">MODULES</p>
        ${s.modules.map((m, i) => `<div class="list-row"><div class="ic" style="background:${m.complete ? 'var(--green-100)' : 'var(--paper-2)'};color:var(--green-700);"><i class="bi bi-${m.complete ? 'check2-circle' : m.locked ? 'lock' : 'hourglass-split'}"></i></div><div class="body"><b>Module ${i + 1}: ${esc(m.title)}</b><span>${m.lessonsDone}/${m.lessons} lessons${m.quizRequired ? ` · quiz ${m.quizPassed ? 'passed' : m.quizAttempts ? `not passed (best ${m.quizBest}%)` : 'not taken'}` : ''}</span></div></div>`).join('') || '<p class="muted">No modules.</p>'}
        <p class="eyebrow" style="margin-top:18px;">ASSIGNMENTS</p>
        ${s.assignments.length ? `<div class="table-wrap"><table class="data-table"><tbody>${s.assignments.map(a => `<tr><td>${esc(a.title)}</td><td>${a.status === 'graded' ? `<b>${a.score}/${a.maxScore}</b>` : a.status === 'submitted' ? '<span class="pill pill-amber">to grade</span>' : `<span class="muted">not submitted${a.dueDate ? ' · due ' + fmtDate(a.dueDate) : ''}</span>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No assignments yet.</p>'}
        <p class="eyebrow" style="margin-top:18px;">GRADE &amp; EXAMS</p>
        ${PGCC_UI.gradeBreakdown(s.grade)}
        <p class="eyebrow" style="margin-top:18px;">RECENT ATTENDANCE</p>
        ${s.attendance.length ? `<div class="flex gap-8" style="flex-wrap:wrap;">${s.attendance.slice(0, 20).map(a => `<span class="pill ${a.status === 'present' ? 'pill-green' : 'pill-coral'}" title="Marked by ${esc(a.markedByName)}">${fmtDate(a.date)} · ${a.status}</span>`).join('')}</div>` : '<p class="muted">No attendance recorded yet.</p>'}`;
      $('#recordMsgBtn').addEventListener('click', () => { $('#studentProfileModal').classList.remove('open'); messageStudent(s.userId); });
    } catch (err) { body.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }

  /* =========================================================
     ATTENDANCE
     ========================================================= */
  let attRows = [];
  $('#attDateInput').value = todayStr();
  $('#attDateInput').max = todayStr();
  async function loadAttendance() {
    const course = $('#attCourseSelect').value;
    const date = $('#attDateInput').value;
    const body = $('#attendanceMarkBody');
    if (!course) { body.innerHTML = emptyRow(3, 'bi-calendar3-week', 'No courses assigned yet'); return; }
    body.innerHTML = '<tr><td colspan="3" class="muted">Loading…</td></tr>';
    try {
      const data = await api(`/instructor/attendance?course=${encodeURIComponent(course)}&date=${encodeURIComponent(date)}`);
      attRows = data.students.map(s => ({ ...s }));
      renderAttendance();
      $('#attRecent').innerHTML = data.recentSessions.length ? data.recentSessions.map(r => `
        <div class="list-row" style="cursor:pointer;" data-att-date="${r.date}"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-calendar-check"></i></div><div class="body"><b>${fmtDate(r.date + 'T12:00:00')}</b><span>${r.present} of ${r.total} present</span></div><i class="bi bi-chevron-right muted"></i></div>`).join('') : '<p class="muted" style="font-size:13px;">No classes recorded yet.</p>';
      $$('#attRecent [data-att-date]').forEach(el => el.addEventListener('click', () => { $('#attDateInput').value = el.dataset.attDate; loadAttendance(); }));
    } catch (err) { body.innerHTML = emptyRow(3, 'bi-wifi-off', 'Could not load the class list', esc(err.message)); }
  }
  function renderAttendance() {
    const body = $('#attendanceMarkBody');
    body.innerHTML = attRows.length ? attRows.map((s, i) => `
      <tr>
        <td><div class="flex items-center gap-8">${imgTag(avatar(s.profileImage))}<div><b>${esc(s.name)}</b><br><span class="muted" style="font-size:11.5px;">${esc(s.email)}</span></div></div></td>
        <td><span class="pill ${s.deliveryMode === 'physical' ? 'pill-amber' : 'pill-sky'}" style="font-size:10.5px;">${s.deliveryMode === 'physical' ? 'Physical' : 'Online'}</span></td>
        <td><div class="att-toggle" role="group" aria-label="Attendance for ${esc(s.name)}">
          <button type="button" data-i="${i}" data-st="present" class="${s.status === 'present' ? 'on-present' : ''}"><i class="bi bi-check-lg"></i> Present</button>
          <button type="button" data-i="${i}" data-st="absent" class="${s.status === 'absent' ? 'on-absent' : ''}"><i class="bi bi-x-lg"></i> Absent</button>
        </div></td>
      </tr>`).join('') : emptyRow(3, 'bi-people', 'No students in this course yet');
    body.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { attRows[+b.dataset.i].status = b.dataset.st; renderAttendance(); }));
    const marked = attRows.filter(s => s.status).length;
    $('#attSummary').textContent = attRows.length ? `${marked}/${attRows.length} marked · ${attRows.filter(s => s.status === 'present').length} present` : '';
  }
  $('#attCourseSelect').addEventListener('change', loadAttendance);
  $('#attDateInput').addEventListener('change', loadAttendance);
  $('#attAllPresent').addEventListener('click', () => { attRows.forEach(s => { s.status = 'present'; }); renderAttendance(); });
  $('#saveAttendanceBtn').addEventListener('click', async () => {
    const records = attRows.filter(s => s.status).map(s => ({ applicationId: s.applicationId, status: s.status }));
    if (!records.length) return toastErr(new Error('Mark at least one student first.'));
    const unmarked = attRows.length - records.length;
    if (unmarked && !confirm(`${unmarked} student(s) are not marked yet and will be left unrecorded. Save anyway?`)) return;
    try {
      await busy($('#saveAttendanceBtn'), () => api('/instructor/attendance', { method: 'POST', body: JSON.stringify({ course: $('#attCourseSelect').value, date: $('#attDateInput').value, records }) }));
      PGCC_UI.toast(`Attendance saved for ${records.length} student(s)`, 'bi-calendar-check');
      loadAttendance(); loadSummary(); loadStudents();
    } catch (err) { toastErr(err); }
  });

  /* =========================================================
     REPORTS
     ========================================================= */
  async function loadReports() {
    const host = $('#reportsGrid');
    try {
      const reports = await api('/instructor/reports');
      host.innerHTML = reports.length ? reports.map(r => `
        <div class="t-report">
          <h3 style="margin:0;">${esc(r.course)}</h3>
          <div class="t-report-grid">
            <div><b>${r.students}</b><span>Students</span></div>
            <div><b>${pctText(r.averageProgress)}</b><span>Average progress</span></div>
            <div><b>${r.completedCourse}</b><span>Finished every module</span></div>
            <div><b>${pctText(r.attendanceRate)}</b><span>Attendance rate</span></div>
            <div><b>${pctText(r.assignmentAverage)}</b><span>Assignment average</span></div>
            <div><b>${r.toGrade}</b><span>Submissions to grade (of ${r.submissions})</span></div>
            <div><b>${pctText(r.examAverage)}</b><span>Exam average (${r.examAttempts} taken)</span></div>
            <div><b style="${r.inactive7Days ? 'color:#b3261e;' : ''}">${r.inactive7Days}</b><span>Inactive for 7+ days</span></div>
          </div>
        </div>`).join('') : empty('bi-bar-chart-line', 'No courses assigned yet');
    } catch (err) { host.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  }

  /* =========================================================
     MESSAGES
     ========================================================= */
  PGCC_CHAT.init({
    listSel: '#instChatList', mainSel: '#instChatMain', sectionId: 'messages', badgeSel: '#msgUnreadCount',
    role: 'instructor', emptyText: 'Students in your courses appear here once they are enrolled.', contactLabel: 'Start a chat'
  });
  function messageStudent(userId) {
    document.querySelector('.side-link[data-section="messages"]')?.click();
    PGCC_CHAT.openWith(userId);
  }

  /* =========================================================
     MY PROFILE (photo is editable; the rest is set by the admin)
     ========================================================= */
  let profile = null;
  function renderProfile() {
    if (!profile) return;
    const photo = profile.profileImage ? resolveUploadUrl(profile.profileImage) : FALLBACK_IMG;
    const img = $('#tProfilePhoto');
    img.src = photo; img.onerror = () => { img.onerror = null; img.src = FALLBACK_IMG; };
    $('#tProfileName').textContent = profile.name || '';
    $('#tProfileDept').textContent = profile.department || 'No department set yet';
    const row = (label, value, note) => `<div><span class="muted" style="font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;display:block;margin-bottom:2px;">${label}</span><b style="font-size:14.5px;">${value || '—'}</b>${note ? `<span class="muted" style="display:block;font-size:11.5px;">${note}</span>` : ''}</div>`;
    $('#tProfileDetails').innerHTML =
      row('Email (login)', esc(profile.email)) +
      row('Phone', esc(profile.phone)) +
      row('Department', esc(profile.department), 'Assigned by the school admin') +
      row('Joined', fmtDate(profile.createdAt)) +
      `<div style="grid-column:1/-1;">${row('Courses I teach', (profile.assignedCourses || []).length ? profile.assignedCourses.map(c => `<span class="pill pill-outline" style="margin:2px;">${esc(c)}</span>`).join('') : 'None yet', 'Assigned by the school admin')}</div>`;
  }
  document.addEventListener('pgcc:profile-loaded', e => { profile = e.detail; renderProfile(); });
  $('#tProfilePhoto').addEventListener('click', () => PGCC_UI.openImageLightbox($('#tProfilePhoto').src));
  $('#tChangePhotoBtn').addEventListener('click', () => $('#tPhotoInput').click());
  $('#tPhotoInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toastErr(new Error('Please choose a JPG, PNG or WebP image.'));
    if (file.size > 2 * 1024 * 1024) return toastErr(new Error('That photo is too large — the limit is 2MB.'));
    const fd = new FormData();
    fd.append('image', file);
    try {
      const updated = await busy($('#tChangePhotoBtn'), () => formFetch('/instructor/profile-photo', 'PUT', fd));
      profile = updated;
      // Update the sidebar/topbar and the saved session straight away.
      PGCC_UI.user.avatar = resolveUploadUrl(updated.profileImage);
      const s = PGCC_AUTH.session();
      if (s) { s.profileImage = updated.profileImage; localStorage.setItem(PGCC_AUTH.activeKey, JSON.stringify(s)); }
      PGCC_UI.fillUser();
      renderProfile();
      PGCC_UI.toast('Profile photo updated', 'bi-camera');
    } catch (err) { toastErr(err); }
  });

  /* ---------- boot ---------- */
  (async () => {
    await loadSummary();
    loadCourses();
    loadAssignments();
    loadExams();
    loadGradingPreview();
    loadGradingQueue();
    loadStudents();
    loadAttendance();
    loadReports();
  })();
});
