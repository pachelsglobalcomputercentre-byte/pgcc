/* =========================================================
   PGCC INSTITUTE — STUDENT DASHBOARD LOGIC
   Real data where it exists (profile, progress, enrolled course,
   attendance, streak); honest zero/empty states where a backing
   system doesn't exist yet (assignments, certificates) rather
   than fabricated numbers. If the backend cannot be reached,
   the page says so; it never shows made-up data.
   ========================================================= */

document.addEventListener('DOMContentLoaded', async () => {
  PGCC_UI.init('student');
  const D = PGCC_DATA;

  /* ---------- Load the student's data (nothing is ever made up if it fails) ---------- */
  let me = null;
  let realCourse = null;
  let attendance = null;
  let realExams = null;
  let realAssignments = null;
  try {
    me = await PGCC_AUTH.apiFetch('/student/me');
  } catch (err) {
    console.warn('Could not load profile:', err.message);
    PGCC_UI.toast('Your details could not be loaded — please refresh the page', 'bi-wifi-off');
  }
  if (me) {
    try { realCourse = await PGCC_AUTH.apiFetch('/student/course'); } catch (err) { console.warn('Could not load course:', err.message); }
    try { attendance = await PGCC_AUTH.apiFetch('/student/attendance'); } catch (err) { console.warn('Could not load attendance:', err.message); }
    try { realExams = await PGCC_AUTH.apiFetch('/student/exams'); } catch (err) { console.warn('Could not load exams:', err.message); }
    try { realAssignments = await PGCC_AUTH.apiFetch('/student/assignments'); } catch (err) { console.warn('Could not load assignments:', err.message); }
    // Replace the placeholder "department" text in the topbar/profile with
    // the actual course this student paid for and is enrolled in.
    PGCC_UI.user.dept = me.course || 'No course enrolled';
    PGCC_UI.fillUser();
  }

  /* ---------- The school's test account: switch course, open everything ---------- */
  if (me?.isTest) {
    const bar = document.querySelector('#testBar');
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    try {
      const t = await PGCC_AUTH.apiFetch('/student/test/courses');
      bar.innerHTML = `
        <div class="test-bar-label"><i class="bi bi-eye"></i> <b>Test account</b><span>Not counted as a student. Switch course to check any of them.</span></div>
        <label class="test-bar-field">Course
          <select id="testCourseSelect" class="form-control">${t.courses.map(c => `<option value="${esc(c.title)}"${c.title === t.current ? ' selected' : ''}>${esc(c.title)}${c.status === 'published' ? '' : ' (draft — not live yet)'}</option>`).join('')}</select>
        </label>
        <label class="test-bar-check"><input type="checkbox" id="testUnlockAll"${t.unlockAll ? ' checked' : ''}> Open all modules &amp; exams</label>`;
      bar.hidden = false;
      const save = async body => {
        bar.classList.add('busy');
        try { await PGCC_AUTH.apiFetch('/student/test/course', { method: 'PUT', body: JSON.stringify(body) }); location.reload(); }
        catch (err) { bar.classList.remove('busy'); PGCC_UI.toast(err.message, 'bi-exclamation-triangle'); }
      };
      bar.querySelector('#testCourseSelect').addEventListener('change', e => save({ course: e.target.value }));
      bar.querySelector('#testUnlockAll').addEventListener('change', e => save({ unlockAll: e.target.checked }));
    } catch (err) { console.warn('Could not load the course list:', err.message); }
  }

  /* ---------- Welcome banner ---------- */
  const displayName = me ? me.name : (PGCC_UI.user.name || 'Student');
  const progress = me ? me.progress : 0;
  document.querySelector('#welcomeName').textContent = displayName.split(' ')[0];
  document.querySelector('#welcomeProgress').style.width = progress + '%';
  document.querySelector('#welcomeProgressLabel').textContent = progress + '% complete';

  /* ---------- Stat cards (real; assignments honestly 0 — no tracking system yet) ---------- */
  const statCards = document.querySelector('#studentStatCards');
  function renderStatCards() {
    if (!statCards) return;
    const enrolledCount = me ? me.enrolledCoursesCount : '—';
    const overallPerf = me ? me.overallGrade + '%' : '—';
    const streak = me ? me.streakCount : '—';
    const pendingAssignments = me ? (realAssignments || []).filter(a => !a.submitted).length : 0;
    statCards.innerHTML = `
      <div class="stat-card"><div class="top"><div class="ic g"><i class="bi bi-journal-bookmark"></i></div></div><b class="num">${enrolledCount}</b><span class="label">Enrolled Courses</span></div>
      <div class="stat-card"><div class="top"><div class="ic a"><i class="bi bi-list-check"></i></div></div><b class="num">${pendingAssignments}</b><span class="label">Pending Assignments</span></div>
      <div class="stat-card"><div class="top"><div class="ic s"><i class="bi bi-mortarboard"></i></div></div><b class="num">${overallPerf}</b><span class="label">Overall Performance</span></div>
      <div class="stat-card"><div class="top"><div class="ic c"><i class="bi bi-fire"></i></div></div><b class="num">${streak}</b><span class="label">Day Learning Streak</span></div>`;
  }
  renderStatCards();

  // Real pending-assignment count on the sidebar badge, replacing the
  // hardcoded "2" placeholder that shipped with the template.
  const assignSideBadge = document.querySelector('[data-section="assignments"] .count');
  if (assignSideBadge) {
    const pending = me ? (realAssignments || []).filter(a => !a.submitted).length : 0;
    if (pending > 0) { assignSideBadge.textContent = pending; assignSideBadge.style.display = ''; }
    else assignSideBadge.style.display = 'none';
  }

  /* ---------- Today's Lesson (real: first not-yet-completed lesson) ---------- */
  function findNextLesson() {
    if (!realCourse) return null;
    for (const m of realCourse.modules) {
      for (const l of m.lessons) {
        if (!l.completed) return { ...l, moduleTitle: m.title };
      }
    }
    return null;
  }
  const feature = document.querySelector('#todayLessonFeature');
  if (feature) {
    if (me && realCourse) {
      const next = findNextLesson();
      feature.innerHTML = next ? `
        <div class="ic" style="width:64px;height:64px;border-radius:14px;background:var(--green-100);color:var(--green-700);display:grid;place-items:center;font-size:24px;flex-shrink:0;"><i class="bi bi-${iconForType(next.contentType)}"></i></div>
        <div class="body">
          <span class="pill pill-green">${realCourse.title}</span>
          <h4 style="margin-top:8px;">${next.title}</h4>
          <p class="muted">${next.moduleTitle}</p>
          <button class="btn btn-primary btn-sm" data-goto-section="my-lessons"><i class="bi bi-play-fill"></i> Continue Learning</button>
        </div>` : `<div class="empty-state" style="padding:20px;"><div class="ic"><i class="bi bi-check2-all"></i></div><h4>All caught up!</h4><p class="muted">You've completed every lesson in this course.</p></div>`;
    } else {
      feature.innerHTML = `<div class="empty-state" style="padding:20px;"><div class="ic"><i class="bi bi-journal-x"></i></div><h4>No course enrolled yet</h4><p class="muted">Once you're enrolled, your lessons will appear here.</p></div>`;
    }
  }

  /* ---------- Upcoming Assignment (real: next-due, not-yet-submitted) ---------- */
  const upAssignHost = document.querySelector('#upcomingAssignment');
  if (upAssignHost) {
    if (me) {
      const pending = (realAssignments || []).filter(a => !a.submitted).sort((a, b) => new Date(a.dueDate || 8640000000000000) - new Date(b.dueDate || 8640000000000000));
      const upAssign = pending[0];
      upAssignHost.innerHTML = upAssign ? `
        <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-list-check"></i></div>
        <div class="body"><b>${upAssign.title}</b><span>${upAssign.course}</span></div>
        <div class="meta">${upAssign.dueDate ? new Date(upAssign.dueDate).toLocaleDateString() : 'No due date'}</div></div>` : emptyRow('No pending assignments');
    } else {
      upAssignHost.innerHTML = emptyRow('No assignments yet.');
    }
  }

  /* ---------- Upcoming Exam (real: first unlocked exam not yet taken) ---------- */
  const upcomingExamHost = document.querySelector('#upcomingExam');
  if (upcomingExamHost) {
    if (me) {
      const upExam = (realExams || []).find(e => !e.attempted && !e.locked);
      upcomingExamHost.innerHTML = upExam ? `
        <div class="list-row"><div class="ic" style="background:#e4f2fb;color:#1f5f85;"><i class="bi bi-pencil-square"></i></div>
        <div class="body"><b>${upExam.title}</b><span>${upExam.course} · ${upExam.questionCount} questions</span></div>
        <div class="meta">${upExam.durationMinutes} min</div></div>` : emptyRow('No exams available right now');
    } else {
      upcomingExamHost.innerHTML = emptyRow('Could not load your exams');
    }
  }

  /* ---------- Announcements ---------- */
  const annList = document.querySelector('#overviewAnnouncements');
  const annFull = document.querySelector('#announcementsFull');
  const annMsg = t => { if (annList) annList.innerHTML = emptyRow(t); if (annFull) annFull.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-megaphone"></i></div><h4>${t}</h4></div>`; };
  annMsg('Loading announcements…');

  (async function loadRealAnnouncements() {
    try {
      const res = await fetch(`${API_BASE_URL}/announcements`);
      const live = await res.json();
      if (!res.ok || !Array.isArray(live)) throw new Error('Unexpected answer');
      if (!live.length) return annMsg('No announcements yet');
      const escA = t => String(t ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
      const plain = html => new DOMParser().parseFromString(html, 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
      const normalized = live.map(a => ({
        title: escA(a.title),
        body: escA(a.bodyHtml ? plain(a.bodyHtml).slice(0, 220) : (a.excerpt || '')),
        date: new Date(a.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
        tag: escA(a.category || 'Notice')
      }));
      if (annList) annList.innerHTML = normalized.slice(0, 3).map(a => `
        <div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-megaphone"></i></div>
        <div class="body"><b>${a.title}</b><span>${a.body}</span></div><div class="meta">${a.date}</div></div>`).join('');
      if (annFull) annFull.innerHTML = normalized.map(a => `
        <div class="panel">
          <div class="flex items-center justify-between" style="margin-bottom:10px;"><span class="pill pill-green">${a.tag}</span><span class="muted" style="font-size:12px;">${a.date}</span></div>
          <h3 style="font-size:16.5px;margin-bottom:6px;">${a.title}</h3>
          <p class="muted" style="margin:0;font-size:14px;">${a.body}</p>
        </div>`).join('');
    } catch (err) {
      console.warn('Could not load announcements:', err.message);
      annMsg('Announcements could not be loaded');
    }
  })();

  /* ---------- My Courses (real — the one course this student is enrolled in) ---------- */
  const coursesGrid = document.querySelector('#myCoursesGrid');
  function renderMyCourses() {
    if (!coursesGrid) return;
    if (me && realCourse) {
      coursesGrid.innerHTML = `
        <div class="card course-card">
          <div class="thumb"><img src="${resolveUploadUrl(realCourse.image) || FALLBACK_IMG}" onerror="${ONERR}" alt=""><span class="course-level" style="left:auto;right:12px;background:var(--green-700);">${me.progress}% done</span></div>
          <div class="course-body">
            <span class="course-cat">${realCourse.category || ''}</span>
            <h3>${realCourse.title}</h3>
            <p class="muted">${me.completedModules} of ${me.totalModules} modules completed</p>
            <div class="vine-bar" style="margin-bottom:14px;"><div class="vine-bar-fill" data-target="${me.progress}"></div></div>
            <button class="btn btn-outline btn-block btn-sm" data-goto-section="my-lessons">Resume Course</button>
          </div>
        </div>`;
    } else if (me) {
      coursesGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-journal-x"></i></div><h4>No course enrolled yet</h4><p class="muted">Once your application is approved, your course will appear here.</p></div>`;
    } else {
      coursesGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Your course could not be loaded</h4><p class="muted">Please refresh the page.</p></div>`;
    }
    PGCC_UI.animateVinesOnLoad();
  }
  renderMyCourses();

  /* ---------- My Lessons: modules in course order, lessons nested inside ---------- */
  const lessonGrid = document.querySelector('#lessonsGrid');
  const escL = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function iconForType(t) {
    return { text: 'file-text', video: 'play-circle', pdf: 'file-earmark-pdf', doc: 'file-earmark-word', zip: 'file-earmark-zip', ppt: 'file-earmark-slides' }[t] || 'file-text';
  }
  function typeLabel(t) {
    return { text: 'Reading', video: 'Video', pdf: 'PDF', doc: 'Document', zip: 'ZIP file', ppt: 'Presentation' }[t] || 'Lesson';
  }
  const openModules = new Set(); // which modules the student has expanded
  let modulesInitialised = false;

  function renderLessons() {
    if (!lessonGrid) return;
    if (!me) {
      lessonGrid.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-journal-x"></i></div><h4>Lessons appear once you're logged in</h4></div>`;
      return;
    }
    if (!realCourse) {
      lessonGrid.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-journal-x"></i></div><h4>No course enrolled yet</h4></div>`;
      return;
    }
    if (!realCourse.modules.length) {
      lessonGrid.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-camera-reels"></i></div><h4>No lessons uploaded yet</h4><p class="muted">Your instructor hasn't added any lessons to this course yet.</p></div>`;
      return;
    }
    // First visit: open the module the student is currently working on.
    if (!modulesInitialised) {
      modulesInitialised = true;
      const current = realCourse.modules.find(m => !m.locked && !m.complete) || realCourse.modules.find(m => !m.locked);
      if (current) openModules.add(current._id);
    }

    lessonGrid.innerHTML = realCourse.modules.map((m, mi) => {
      const total = m.lessons.length;
      const done = m.lessons.filter(l => l.completed).length;
      const pct = total ? Math.round(done / total * 100) : 0;
      const status = m.locked ? 'locked' : m.complete ? 'complete' : '';
      const quiz = m.quizRequired ? ` · Quiz ${m.quizPassed ? 'passed' : 'required'}` : '';
      const lockNote = m.dripLocked ? `Unlocks in course week ${m.unlockWeek}.` : `Finish Module ${mi} to unlock this module.`;
      return `
      <div class="mod-acc ${status} ${openModules.has(m._id) ? 'open' : ''}" data-module="${m._id}">
        <button type="button" class="mod-head" aria-expanded="${openModules.has(m._id)}">
          <span class="mod-num">${m.locked ? '<i class="bi bi-lock-fill"></i>' : m.complete ? '<i class="bi bi-check2"></i>' : mi + 1}</span>
          <span class="mod-info">
            <span class="mod-kicker">Module ${mi + 1}${m.locked ? ' · Locked' : m.complete ? ' · Completed' : done ? ' · In progress' : ''}</span>
            <b>${escL(m.title)}</b>
            <span class="mod-meta">${total} lesson${total === 1 ? '' : 's'} · ${done}/${total} watched${quiz}</span>
            ${m.locked ? '' : `<span class="mod-bar"><span style="width:${pct}%"></span></span>`}
          </span>
          <i class="bi bi-chevron-down mod-chev"></i>
        </button>
        <div class="mod-body">
          ${m.locked ? `<p class="mod-note"><i class="bi bi-lock"></i> ${lockNote}</p>` : ''}
          ${!total ? '<p class="mod-note">No lessons in this module yet.</p>' : m.lessons.map((l, li) => `
            <button type="button" class="les-row ${l.completed ? 'done' : ''}" data-lesson-cat="${l.contentType}" ${m.locked ? 'disabled' : `data-open-lesson="${l._id}"`}>
              <span class="les-no">${li + 1}</span>
              <span class="les-ic"><i class="bi bi-${m.locked ? 'lock' : iconForType(l.contentType)}"></i></span>
              <span class="les-text"><b>${escL(l.title)}</b><small>${typeLabel(l.contentType)}${l.practice ? ' · <i class="bi bi-code-slash"></i> Practice' : ''}${l.completed ? ' · Watched' : ''}</small></span>
              <span class="les-state">${m.locked ? '' : l.completed ? '<i class="bi bi-check2-circle"></i><span class="lbl">Watched</span>' : '<i class="bi bi-play-circle"></i><span class="lbl">Open</span>'}</span>
            </button>`).join('')}
          ${m.quizRequired ? quizRowHTML(m) : ''}
        </div>
      </div>`;
    }).join('');

    lessonGrid.querySelectorAll('.mod-head').forEach(head => head.addEventListener('click', () => {
      const acc = head.closest('.mod-acc');
      const id = acc.dataset.module;
      const open = !acc.classList.contains('open');
      acc.classList.toggle('open', open);
      head.setAttribute('aria-expanded', String(open));
      if (open) openModules.add(id); else openModules.delete(id);
    }));
    lessonGrid.querySelectorAll('[data-open-lesson]').forEach(btn => btn.addEventListener('click', () => openRealLesson(btn.dataset.openLesson)));
    lessonGrid.querySelectorAll('[data-open-quiz]').forEach(btn => btn.addEventListener('click', () => startQuiz(btn.dataset.openQuiz)));
    applyLessonFilter();
  }
  // The module's quiz, shown as the last row inside the module.
  function quizRowHTML(m) {
    const n = m.quizQuestionCount || 0;
    const info = `${n} question${n === 1 ? '' : 's'} · pass mark ${m.quizPassScore}%`;
    const best = m.quizBestScore !== null && m.quizBestScore !== undefined ? ` · best ${m.quizBestScore}%` : '';
    if (m.locked) {
      return `<button type="button" class="les-row quiz-row" data-lesson-cat="quiz" disabled><span class="les-no"></span><span class="les-ic"><i class="bi bi-lock"></i></span><span class="les-text"><b>Module quiz</b><small>${info}</small></span><span class="les-state"></span></button>`;
    }
    if (!m.allLessonsDone) {
      return `<button type="button" class="les-row quiz-row" data-lesson-cat="quiz" disabled title="Finish all lessons first"><span class="les-no"></span><span class="les-ic"><i class="bi bi-patch-question"></i></span><span class="les-text"><b>Module quiz</b><small>${info} · finish all lessons above to unlock</small></span><span class="les-state"><i class="bi bi-lock"></i></span></button>`;
    }
    return `<button type="button" class="les-row quiz-row ${m.quizPassed ? 'done' : ''}" data-lesson-cat="quiz" data-open-quiz="${m._id}">
      <span class="les-no"></span><span class="les-ic"><i class="bi bi-${m.quizPassed ? 'patch-check' : 'patch-question'}"></i></span>
      <span class="les-text"><b>Module quiz</b><small>${m.quizPassed ? 'Passed' : m.quizAttempts ? `Not passed yet · ${m.quizAttempts} attempt${m.quizAttempts === 1 ? '' : 's'}` : 'Ready to take'} · ${info}${best}</small></span>
      <span class="les-state">${m.quizPassed ? '<i class="bi bi-arrow-repeat"></i><span class="lbl">Retake</span>' : m.quizAttempts ? '<i class="bi bi-arrow-repeat"></i><span class="lbl">Try again</span>' : '<i class="bi bi-play-circle"></i><span class="lbl">Start quiz</span>'}</span>
    </button>`;
  }

  renderLessons();

  function applyLessonFilter() {
    const filterEl = document.querySelector('#lessonTypeFilter');
    const v = filterEl ? filterEl.value : 'all';
    document.querySelectorAll('#lessonsGrid [data-lesson-cat]').forEach(row => {
      row.style.display = (v === 'all' || row.dataset.lessonCat === v) ? '' : 'none';
    });
  }
  document.querySelector('#lessonTypeFilter')?.addEventListener('change', applyLessonFilter);

  /* ---------- Lesson reader (full screen) ---------- */
  function findLessonById(id) {
    for (const [mi, m] of realCourse.modules.entries()) {
      const l = m.lessons.find(x => x._id === id);
      if (l) return { lesson: l, module: m, moduleIndex: mi };
    }
    return null;
  }
  // Every lesson the student can open right now, in course order — for Previous / Next.
  function openableLessons() {
    return realCourse.modules.filter(m => !m.locked).flatMap(m => m.lessons.map(l => l._id));
  }

  const reader = document.querySelector('#lessonModal');
  const readerBody = document.querySelector('#lessonModalBody');
  const zoomBar = document.querySelector('#lessonZoom');
  const zoomLevelBtn = document.querySelector('#lrZoomLevel');
  const fitBtn = document.querySelector('#lrZoomFit');
  let currentLessonId = null;
  let practice = null; // the open practice editor (coding courses), if any
  const practiceBtn = document.querySelector('#lrPracticeBtn');
  function closePractice() {
    if (!practice) return;
    practice.destroy();
    practice = null;
    readerBody.classList.remove('lr-practice-body');
  }
  // The practice editor: the student's own code for this lesson, saved for them.
  function openPractice(lesson) {
    readerBody.classList.add('lr-practice-body');
    const who = PGCC_UI.user?._id || PGCC_UI.user?.id || PGCC_UI.user?.email || 'student';
    const path = `/student/practice/${lesson._id}`;
    practice = PGCC_PRACTICE.mount(readerBody, {
      starter: lesson.practice,
      storageKey: `pgcc_practice_${who}_${lesson._id}`,
      load: () => PGCC_AUTH.apiFetch(path),
      save: code => PGCC_AUTH.apiFetch(path, { method: 'PUT', body: JSON.stringify(code) }),
      reset: () => PGCC_AUTH.apiFetch(path, { method: 'DELETE' })
    });
  }
  practiceBtn?.addEventListener('click', () => {
    if (currentLessonId) openRealLesson(currentLessonId, { practice: !practice });
  });

  function updateWatchedButton(lesson) {
    const btn = document.querySelector('#markWatchedBtn');
    btn.dataset.lessonId = lesson._id;
    btn.classList.toggle('done', !!lesson.completed);
    btn.innerHTML = lesson.completed
      ? '<i class="bi bi-check2-circle"></i> <span>Watched</span>'
      : '<i class="bi bi-check2"></i> <span>Mark as Watched</span>';
    btn.title = lesson.completed ? 'Click to mark as not watched' : 'Mark this lesson as watched';
  }
  function updateNav() {
    const list = openableLessons();
    const i = list.indexOf(currentLessonId);
    document.querySelector('#lrPrev').disabled = i <= 0;
    document.querySelector('#lrNext').disabled = i < 0 || i >= list.length - 1;
    document.querySelector('#lrPos').textContent = i >= 0 ? `${i + 1} / ${list.length}` : '';
  }

  function openRealLesson(lessonId, { practice: showPractice = false } = {}) {
    const found = findLessonById(lessonId);
    if (!found) return;
    const { lesson, module, moduleIndex } = found;
    closePractice(); // saves the student's code first
    currentLessonId = lessonId;
    // Coding courses: lessons with a practice editor get a Practice / Lesson switch.
    if (practiceBtn) {
      practiceBtn.hidden = !lesson.practice;
      practiceBtn.classList.toggle('on', !!(showPractice && lesson.practice));
      practiceBtn.innerHTML = showPractice && lesson.practice
        ? '<i class="bi bi-journal-text"></i> <span>Back to lesson</span>'
        : '<i class="bi bi-code-slash"></i> <span>Practice</span>';
      practiceBtn.title = showPractice ? 'Back to the lesson' : 'Open the practice code editor';
    }
    document.querySelector('#lessonModalTitle').textContent = lesson.title;
    document.querySelector('#lessonModalModule').textContent = `Module ${moduleIndex + 1} · ${module.title}`;
    updateWatchedButton(lesson);
    updateNav();

    PGCC_PROTECTED_DOC.close();
    readerBody.classList.remove('lr-doc');
    readerBody.scrollTop = 0;
    zoomBar.hidden = true;

    if (showPractice && lesson.practice) {
      openPractice(lesson);
    } else if (lesson.protectedDoc) {
      // Word lesson: full-screen pages with the original formatting; the
      // student never gets the file itself.
      readerBody.classList.add('lr-doc');
      zoomBar.hidden = false;
      PGCC_PROTECTED_DOC.open(readerBody, lessonId, {
        edited: !!lesson.edited,
        onZoom: z => {
          zoomLevelBtn.textContent = z.percent + '%';
          fitBtn.classList.toggle('on', z.mode === 'fit');
        }
      });
    } else if (lesson.contentType === 'video' && lesson.videoUrl) {
      readerBody.innerHTML = `<div class="lr-video"><div class="frame"><iframe src="${escL(lesson.videoUrl)}" allow="autoplay; encrypted-media" allowfullscreen></iframe></div></div>`;
    } else if (lesson.contentType === 'text') {
      readerBody.innerHTML = `<div class="lr-paper">${lesson.richTextHtml || '<p class="muted">No content has been added yet.</p>'}</div>`;
    } else if (lesson.contentType === 'pdf' && lesson.fileUrl) {
      readerBody.innerHTML = `<iframe class="lr-pdf" src="${escL(resolveUploadUrl(lesson.fileUrl))}" title="${escL(lesson.title)}"></iframe>`;
    } else if (lesson.fileUrl) {
      readerBody.innerHTML = `<div class="lr-file">
        <i class="bi bi-file-earmark-arrow-down" style="font-size:40px;color:var(--green-700);"></i>
        <p style="margin:12px 0 4px;font-weight:700;">${escL(lesson.fileName || 'Lesson file')}</p>
        <p class="muted" style="font-size:13px;margin-bottom:16px;">${lesson.contentType === 'zip' ? 'ZIP archive' : 'Presentation file'} — this type of file opens outside the browser.</p>
        <a href="${escL(resolveUploadUrl(lesson.fileUrl))}" target="_blank" rel="noopener" class="btn btn-primary btn-sm"><i class="bi bi-download"></i> Download</a>
      </div>`;
    } else {
      readerBody.innerHTML = `<div class="lr-file"><p class="muted" style="margin:0;">No content has been added to this lesson yet.</p></div>`;
    }

    reader.classList.add('open');
    document.body.classList.add('lr-open');
  }

  // Zoom controls (Word lessons)
  document.querySelector('#lrZoomIn')?.addEventListener('click', () => PGCC_PROTECTED_DOC.zoomIn());
  document.querySelector('#lrZoomOut')?.addEventListener('click', () => PGCC_PROTECTED_DOC.zoomOut());
  zoomLevelBtn?.addEventListener('click', () => PGCC_PROTECTED_DOC.setZoom('auto'));
  fitBtn?.addEventListener('click', () => PGCC_PROTECTED_DOC.setZoom(fitBtn.classList.contains('on') ? 'auto' : 'fit'));

  // Previous / next lesson
  function step(delta) {
    const list = openableLessons();
    const i = list.indexOf(currentLessonId);
    const target = list[i + delta];
    if (target) openRealLesson(target);
  }
  document.querySelector('#lrPrev')?.addEventListener('click', () => step(-1));
  document.querySelector('#lrNext')?.addEventListener('click', () => step(1));
  document.addEventListener('keydown', e => {
    if (!reader?.classList.contains('open')) return;
    if (e.key === 'Escape') reader.classList.remove('open');
  });

  // Whenever the reader closes (back button, Esc), remove the Word document
  // and its protections, and give the page its scrollbar back.
  if (reader) {
    new MutationObserver(() => {
      if (!reader.classList.contains('open')) {
        closePractice();
        PGCC_PROTECTED_DOC.close();
        readerBody.innerHTML = '';
        document.body.classList.remove('lr-open');
        currentLessonId = null;
      }
    }).observe(reader, { attributes: true, attributeFilter: ['class'] });
  }

  // Module completion and locking are computed server-side — refetch both
  // so the UI reflects the real, authoritative state rather than a guess.
  async function refreshProgress() {
    const [freshMe, freshCourse] = await Promise.all([
      PGCC_AUTH.apiFetch('/student/me'),
      PGCC_AUTH.apiFetch('/student/course')
    ]);
    me = freshMe;
    realCourse = freshCourse;
    renderLessons();
    renderMyCourses();
    renderStatCards();
    document.querySelector('#welcomeProgress').style.width = me.progress + '%';
    document.querySelector('#welcomeProgressLabel').textContent = me.progress + '% complete';
    PGCC_UI.animateVinesOnLoad();
  }

  /* ---------- Module quiz (full screen, one question at a time) ---------- */
  const quizModal = document.querySelector('#quizModal');
  const quizBody = document.querySelector('#quizBody');
  let quiz = null; // { moduleId, moduleIndex, attemptId, passScore, questions, answers, current, submitting, result }

  async function startQuiz(moduleId) {
    const mi = realCourse.modules.findIndex(m => m._id === moduleId);
    const m = realCourse.modules[mi];
    if (!m) return;
    document.querySelector('#quizTitle').textContent = `${m.title} — Quiz`;
    document.querySelector('#quizKicker').textContent = `Module ${mi + 1} quiz`;
    document.querySelector('#quizProgress').textContent = '';
    quizBody.innerHTML = '<div class="pgcc-doc-status" style="color:var(--ink-soft);"><i class="bi bi-arrow-repeat" style="font-size:26px;"></i><p style="margin-top:10px;">Preparing your questions…</p></div>';
    quizModal.classList.add('open');
    document.body.classList.add('lr-open');
    quiz = null;
    try {
      const data = await PGCC_AUTH.apiFetch(`/student/modules/${moduleId}/quiz`);
      if (!data.questions?.length) throw new Error('This quiz has no questions yet.');
      quiz = { moduleId, moduleIndex: mi, attemptId: data.attemptId, passScore: data.passScore, questions: data.questions, answers: data.questions.map(() => -1), current: 0, submitting: false, result: null };
      renderQuestion();
    } catch (err) {
      quizBody.innerHTML = `<div class="qz-wrap"><div class="qz-card" style="text-align:center;"><i class="bi bi-exclamation-triangle" style="font-size:28px;color:#b3261e;"></i><p style="margin:12px 0 18px;">${escL(err.message)}</p><button type="button" class="btn btn-outline btn-sm" id="qzBackErr">Back to lessons</button></div></div>`;
      document.querySelector('#qzBackErr').addEventListener('click', () => leaveQuiz(true));
    }
  }

  const KEYS = 'ABCDEFGH';
  function renderQuestion() {
    const q = quiz.questions[quiz.current];
    const n = quiz.questions.length;
    const answered = quiz.answers.filter(a => a >= 0).length;
    document.querySelector('#quizProgress').textContent = `${answered}/${n} answered`;
    quizBody.innerHTML = `
      <div class="qz-wrap">
        <div class="qz-meter"><span style="width:${Math.round(answered / n * 100)}%"></span></div>
        <div class="qz-card">
          <div class="qz-qno">Question ${quiz.current + 1} of ${n}</div>
          <p class="qz-q">${escL(q.questionText)}</p>
          <div class="qz-opts" role="radiogroup">
            ${q.options.map((o, i) => `<button type="button" class="qz-opt ${quiz.answers[quiz.current] === i ? 'sel' : ''}" role="radio" aria-checked="${quiz.answers[quiz.current] === i}" data-opt="${i}"><span class="key">${KEYS[i] || i + 1}</span><span>${escL(o)}</span></button>`).join('')}
          </div>
          <div class="qz-actions">
            <button type="button" class="btn btn-outline btn-sm" id="qzPrev" ${quiz.current === 0 ? 'disabled' : ''}><i class="bi bi-chevron-left"></i> Previous</button>
            ${quiz.current < n - 1
              ? `<button type="button" class="btn btn-primary btn-sm" id="qzNext">Next <i class="bi bi-chevron-right"></i></button>`
              : `<button type="button" class="btn btn-primary btn-sm" id="qzSubmit"><i class="bi bi-check2-circle"></i> Submit quiz</button>`}
          </div>
        </div>
        <div class="qz-dots" aria-label="Jump to question">
          ${quiz.questions.map((_, i) => `<button type="button" class="qz-dot ${quiz.answers[i] >= 0 ? 'ans' : ''} ${i === quiz.current ? 'cur' : ''}" data-jump="${i}" title="Question ${i + 1}">${i + 1}</button>`).join('')}
        </div>
        ${quiz.current < n - 1 ? `<p style="text-align:center;margin-top:16px;"><button type="button" class="btn btn-outline btn-sm" id="qzSubmitEarly"><i class="bi bi-check2-circle"></i> Submit quiz</button></p>` : ''}
      </div>`;
    quizBody.querySelectorAll('[data-opt]').forEach(b => b.addEventListener('click', () => {
      quiz.answers[quiz.current] = Number(b.dataset.opt);
      // Move on automatically after choosing, except on the last question.
      if (quiz.current < n - 1) setTimeout(() => { quiz.current++; renderQuestion(); }, 180);
      else renderQuestion();
    }));
    quizBody.querySelectorAll('[data-jump]').forEach(b => b.addEventListener('click', () => { quiz.current = Number(b.dataset.jump); renderQuestion(); }));
    document.querySelector('#qzPrev')?.addEventListener('click', () => { quiz.current--; renderQuestion(); });
    document.querySelector('#qzNext')?.addEventListener('click', () => { quiz.current++; renderQuestion(); });
    document.querySelector('#qzSubmit')?.addEventListener('click', submitQuiz);
    document.querySelector('#qzSubmitEarly')?.addEventListener('click', submitQuiz);
  }

  async function submitQuiz() {
    if (!quiz || quiz.submitting) return;
    const unanswered = quiz.answers.filter(a => a < 0).length;
    if (unanswered && !confirm(`You have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. Unanswered questions are marked wrong. Submit anyway?`)) return;
    quiz.submitting = true;
    quizBody.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      quiz.result = await PGCC_AUTH.apiFetch(`/student/modules/${quiz.moduleId}/quiz/submit`, {
        method: 'POST', body: JSON.stringify({ attemptId: quiz.attemptId, answers: quiz.answers })
      });
      renderResult();
      refreshProgress().catch(err => console.warn('Could not refresh progress:', err.message));
    } catch (err) {
      quiz.submitting = false;
      PGCC_UI.toast('Could not submit: ' + err.message, 'bi-exclamation-triangle');
      renderQuestion();
    }
  }

  function renderResult() {
    const r = quiz.result;
    document.querySelector('#quizProgress').textContent = '';
    const nextModule = realCourse.modules[quiz.moduleIndex + 1];
    quizBody.innerHTML = `
      <div class="qz-wrap">
        <div class="qz-card qz-result ${r.passed ? 'pass' : 'fail'}">
          <i class="bi bi-${r.passed ? 'patch-check-fill' : 'x-circle'}" style="font-size:38px;color:${r.passed ? 'var(--green-500)' : '#d9534f'};"></i>
          <div class="qz-score">${r.score}%</div>
          <h3 style="margin:0 0 6px;">${r.passed ? 'Passed — well done!' : 'Not passed this time'}</h3>
          <p class="muted" style="margin:0 0 18px;">${r.correctCount} of ${r.totalQuestions} correct · pass mark ${r.passScore}%</p>
          <p style="margin:0 0 20px;font-size:14.5px;">${r.passed
            ? (nextModule ? 'This module is complete. Go back to your lessons to continue with the next module.' : 'This module is complete — that was the last module in the course.')
            : 'Review the lessons, then try again. Each attempt picks a fresh set of questions.'}</p>
          <div class="flex gap-8" style="justify-content:center;flex-wrap:wrap;">
            ${r.passed ? '' : `<button type="button" class="btn btn-primary btn-sm" id="qzRetry"><i class="bi bi-arrow-repeat"></i> Try again</button>`}
            <button type="button" class="btn ${r.passed ? 'btn-primary' : 'btn-outline'} btn-sm" id="qzDone"><i class="bi bi-arrow-left"></i> Back to lessons</button>
          </div>
        </div>
        <h3 style="margin:28px 0 4px;font-size:17px;">Your answers</h3>
        <p class="muted" style="font-size:13px;margin:0;">${r.passed ? 'Correct answers are shown for every question.' : 'Correct answers are shown once you pass.'}</p>
        <div class="qz-review">
          ${r.review.map((q, i) => `
            <div class="qz-rev ${q.isCorrect ? 'ok' : 'bad'}">
              <p>${i + 1}. ${escL(q.questionText)}</p>
              <div class="ans"><i class="bi bi-${q.isCorrect ? 'check-circle-fill' : 'x-circle-fill'}" style="color:${q.isCorrect ? 'var(--green-500)' : '#d9534f'};"></i> Your answer: <b>${q.selectedIndex >= 0 ? escL(q.options[q.selectedIndex]) : 'No answer'}</b></div>
              ${!q.isCorrect && q.correctIndex !== undefined ? `<div class="ans"><i class="bi bi-check-circle" style="color:var(--green-500);"></i> Correct answer: <b>${escL(q.options[q.correctIndex])}</b></div>` : ''}
            </div>`).join('')}
        </div>
      </div>`;
    quizBody.scrollTop = 0;
    document.querySelector('#qzRetry')?.addEventListener('click', () => startQuiz(quiz.moduleId));
    document.querySelector('#qzDone').addEventListener('click', () => leaveQuiz(true));
  }

  function leaveQuiz(force) {
    if (!force && quiz && !quiz.result && quiz.answers.some(a => a >= 0) && !confirm('Leave the quiz? Your answers will not be saved and you will get new questions next time.')) return;
    quizModal.classList.remove('open');
    document.body.classList.remove('lr-open');
    quizBody.innerHTML = '';
    quiz = null;
  }
  document.querySelector('#quizCloseBtn')?.addEventListener('click', () => leaveQuiz(false));
  document.addEventListener('keydown', e => {
    if (!quizModal?.classList.contains('open')) return;
    if (e.key === 'Escape') { leaveQuiz(!quiz || !!quiz.result); return; }
    if (!quiz || quiz.result) return;
    const n = quiz.questions[quiz.current]?.options.length || 0;
    const k = e.key.toUpperCase();
    const idx = KEYS.indexOf(k) >= 0 ? KEYS.indexOf(k) : /^[1-8]$/.test(e.key) ? Number(e.key) - 1 : -1;
    if (idx >= 0 && idx < n && !e.ctrlKey && !e.metaKey && !e.altKey) quizBody.querySelector(`[data-opt="${idx}"]`)?.click();
    if (e.key === 'ArrowRight' && quiz.current < quiz.questions.length - 1) { quiz.current++; renderQuestion(); }
    if (e.key === 'ArrowLeft' && quiz.current > 0) { quiz.current--; renderQuestion(); }
  });

  document.querySelector('#markWatchedBtn')?.addEventListener('click', async function () {
    const lessonId = this.dataset.lessonId;
    if (!lessonId || !realCourse) { reader.classList.remove('open'); return; }
    this.disabled = true;
    try {
      await PGCC_AUTH.apiFetch(`/student/lessons/${lessonId}/complete`, { method: 'POST' });
      await refreshProgress();

      // Stay in the reader: update the button and Previous/Next (finishing a
      // module can unlock the next one).
      const found = findLessonById(lessonId);
      if (found) { updateWatchedButton(found.lesson); updateNav(); }
      const quizNowOpen = found?.lesson.completed && found.module.quizRequired && !found.module.quizPassed && found.module.allLessonsDone;
      PGCC_UI.toast(quizNowOpen ? 'All lessons done — the module quiz is now open' : found?.lesson.completed ? 'Marked as watched' : 'Marked as not watched', quizNowOpen ? 'bi-patch-question' : 'bi-check2-circle');
    } catch (err) {
      PGCC_UI.toast('Could not update: ' + err.message, 'bi-exclamation-triangle');
    }
    this.disabled = false;
  });

  /* ---------- Assignments (real: admin-created coursework, one submission each) ---------- */
  const assignTable = document.querySelector('#assignmentsTableBody');
  function renderAssignmentsTable() {
    if (!assignTable) return;
    if (!me) {
      assignTable.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-list-check"></i></div><h4>No assignments yet</h4></div></td></tr>`;
      return;
    }
    const list = realAssignments || [];
    if (!list.length) {
      assignTable.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="ic"><i class="bi bi-list-check"></i></div><h4>No assignments yet</h4><p class="muted">Your instructor hasn't posted any assignments for this course yet.</p></div></td></tr>`;
      return;
    }
    assignTable.innerHTML = list.map(a => {
      const overdue = a.dueDate && !a.submitted && new Date(a.dueDate) < new Date();
      const statusPillHtml = a.status === 'graded'
        ? `<span class="pill pill-green">Graded</span>`
        : a.submitted
          ? `<span class="pill pill-sky">Submitted</span>`
          : overdue
            ? `<span class="pill pill-coral">Overdue</span>`
            : `<span class="pill pill-outline">Pending</span>`;
      return `
      <tr>
        <td><b>${a.title}</b>${a.attachmentUrl ? `<br><a href="${resolveUploadUrl(a.attachmentUrl)}" target="_blank" rel="noopener" style="font-size:12px;"><i class="bi bi-paperclip"></i> ${a.attachmentName || 'Attachment'}</a>` : ''}</td>
        <td>${a.course}</td>
        <td>${a.dueDate ? new Date(a.dueDate).toLocaleDateString() : '—'}</td>
        <td>${statusPillHtml}</td>
        <td>${a.status === 'graded' ? `${a.score}/${a.maxScore}` : '—'}</td>
        <td class="row-actions"><button class="btn btn-outline btn-sm" data-open-submit="${a._id}">${a.submitted ? 'View / Resubmit' : 'Submit'}</button></td>
      </tr>`;
    }).join('');

    assignTable.querySelectorAll('[data-open-submit]').forEach(btn => btn.addEventListener('click', () => openSubmitModal(btn.dataset.openSubmit)));
  }
  renderAssignmentsTable();

  function openSubmitModal(assignmentId) {
    const a = (realAssignments || []).find(x => x._id === assignmentId);
    if (!a) return;
    currentSubmitAssignment = a;
    document.querySelector('#submitModalTitle').textContent = a.title;
    document.querySelector('#submitModalInstructions').textContent = a.instructions || 'No additional instructions provided.';
    document.querySelector('#assignmentFileInput').value = '';
    document.querySelector('#assignmentTextInput').value = a.textAnswer || '';
    document.querySelector('#submitModalExistingFile').textContent = a.fileName ? `Currently on file: ${a.fileName}` : '';
    document.querySelector('#submitModalMsg').style.display = 'none';
    const gradedBox = document.querySelector('#submitModalGraded');
    if (a.status === 'graded') {
      gradedBox.style.display = 'block';
      document.querySelector('#submitModalScoreText').textContent = `${a.score} / ${a.maxScore}`;
      document.querySelector('#submitModalFeedback').textContent = a.feedback || '';
    } else {
      gradedBox.style.display = 'none';
    }
    document.querySelector('#submitModal').classList.add('open');
  }
  let currentSubmitAssignment = null;

  document.querySelector('#submitAssignmentBtn')?.addEventListener('click', async () => {
    const msg = document.querySelector('#submitModalMsg');
    msg.style.display = 'none';
    if (!currentSubmitAssignment) return;
    const file = document.querySelector('#assignmentFileInput').files[0];
    const textAnswer = document.querySelector('#assignmentTextInput').value.trim();
    if (!file && !textAnswer) {
      msg.textContent = 'Attach a file or write an answer before submitting.';
      msg.style.display = 'block';
      return;
    }
    const fd = new FormData();
    if (file) fd.append('file', file);
    fd.append('textAnswer', textAnswer);

    const btn = document.querySelector('#submitAssignmentBtn');
    const original = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="bi bi-arrow-repeat"></i> Submitting…';
    try {
      const token = PGCC_AUTH.token();
      const res = await fetch(`${API_BASE_URL}/student/assignments/${currentSubmitAssignment._id}/submit`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Submission failed.');

      realAssignments = await PGCC_AUTH.apiFetch('/student/assignments');
      renderAssignmentsTable();
      renderStatCards();
      document.querySelector('#submitModal').classList.remove('open');
      PGCC_UI.toast('Assignment submitted', 'bi-check2-circle');
    } catch (err) {
      msg.textContent = err.message;
      msg.style.display = 'block';
    }
    btn.disabled = false; btn.innerHTML = original;
  });

  /* ---------- Online Exams (real) ---------- */
  const examList = document.querySelector('#examList');
  // Exam questions are written by staff — always shown as text.
  const escText = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let examsById = {};
  async function loadExams() {
    if (!examList) return;
    if (!me) {
      examList.innerHTML = `<div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Your exams could not be loaded</h4><p class="muted">Please refresh the page.</p></div>`;
      return;
    }
    try {
      const exams = realExams || await PGCC_AUTH.apiFetch('/student/exams');
      realExams = null; // only reuse the pre-fetched copy once; refresh normally after that
      examsById = Object.fromEntries(exams.map(e => [e._id, e]));
      const card = e => `
        <div class="panel" style="display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap;${e.locked ? 'opacity:.8;' : ''}">
          <div class="flex items-center gap-16">
            <div class="ic" style="width:48px;height:48px;border-radius:13px;background:${e.kind === 'final' ? '#e4f2fb' : 'var(--green-100)'};color:${e.kind === 'final' ? '#1f5f85' : 'var(--green-700)'};display:grid;place-items:center;font-size:20px;"><i class="bi bi-${e.kind === 'final' ? 'trophy' : e.locked ? 'lock' : 'pencil-square'}"></i></div>
            <div><b style="display:block;">${escText(e.title)}</b><span class="muted" style="font-size:13px;">${e.kind === 'final' ? 'Final exam' : escText(e.moduleTitle || 'Module exam')} · ${e.durationMinutes} min · ${e.questionCount} questions</span></div>
          </div>
          <div class="flex items-center gap-12" style="flex-wrap:wrap;">
            ${e.attempted
              ? `<span class="pill pill-green">${e.correctCount}/${e.totalQuestions} correct (${e.score}%)</span><button class="btn btn-outline btn-sm" data-review-exam="${e._id}"><i class="bi bi-eye"></i> Review</button>`
              : e.locked
                ? `<span class="pill pill-outline"><i class="bi bi-lock-fill"></i> ${escText(e.lockedReason || 'Locked')}</span>`
                : e.inProgress
                  ? `<button class="btn btn-primary btn-sm" data-start-exam="${e._id}"><i class="bi bi-play-fill"></i> Continue Exam</button>`
                  : `<button class="btn btn-primary btn-sm" data-start-exam="${e._id}"><i class="bi bi-play-fill"></i> Start Exam</button>`}
          </div>
        </div>`;
      const moduleExams = exams.filter(e => e.kind !== 'final');
      const finals = exams.filter(e => e.kind === 'final');
      const heading = (t, sub) => `<div style="margin:6px 0 -4px;"><b style="font-size:12.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--green-700);">${t}</b> <span class="muted" style="font-size:12.5px;">${sub}</span></div>`;
      examList.innerHTML = exams.length
        ? (moduleExams.length ? heading('Module exams', `— each opens when you finish its module · ${moduleExams.filter(e => e.attempted).length} of ${moduleExams.length} written`) + moduleExams.map(card).join('') : '') +
          (finals.length ? heading('Final exam', '— opens when you have finished every module') + finals.map(card).join('') : '') +
          `<p class="hint">One attempt per exam. Your score is the number of questions you get right. See <b>Results</b> for how each exam adds to your overall grade.</p>`
        : `<div class="empty-state"><div class="ic"><i class="bi bi-pencil-square"></i></div><h4>No exams yet</h4><p class="muted">Your tutor hasn't set any exams for this course yet.</p></div>`;

      examList.querySelectorAll('[data-start-exam]').forEach(btn => btn.addEventListener('click', () => startRealExam(btn.dataset.startExam)));
      examList.querySelectorAll('[data-review-exam]').forEach(btn => btn.addEventListener('click', () => reviewExam(btn.dataset.reviewExam)));
    } catch (err) {
      examList.innerHTML = `<p class="muted">Could not load exams — is the backend running?</p>`;
    }
  }
  loadExams();

  /* ---------- Real timed exam taking + review ---------- */
  let examState = null;

  function goToSection(id) {
    document.querySelectorAll('.dash-section').forEach(s => s.classList.toggle('active', s.id === id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function startRealExam(examId) {
    const info = examsById[examId];
    if (info && !info.inProgress && !confirm(`Start "${info.title}" now?\n\nYou have ${info.durationMinutes} minutes for ${info.questionCount} questions and only one attempt. The timer keeps running even if you leave this page.`)) return;
    try {
      const data = await PGCC_AUTH.apiFetch(`/student/exams/${examId}/start`);
      examState = {
        examId, attemptId: data.attemptId, questions: data.questions, current: 0,
        answers: Array.isArray(data.answers) && data.answers.length === data.questions.length ? data.answers : new Array(data.questions.length).fill(null),
        secondsLeft: Number.isFinite(data.secondsLeft) ? data.secondsLeft : data.durationMinutes * 60
      };
      document.querySelector('#cbtExamTitle').textContent = `CBT Exam: ${data.title}`;
      document.querySelector('#cbtExamSubtitle').textContent = `${data.durationMinutes} minutes · ${data.questions.length} questions${data.resumed ? ' · continuing where you left off' : ''}`;
      goToSection('cbt-exam');
      renderExamQuestion();
      startExamTimer();
    } catch (err) {
      PGCC_UI.toast('Could not start exam: ' + err.message, 'bi-exclamation-triangle');
      loadExams(); // e.g. its time ran out — show it as submitted
    }
  }

  function renderExamNav() {
    return `<div class="exam-nav-grid">${examState.questions.map((_, i) => `<button class="${examState.answers[i] !== null ? 'done' : ''} ${i === examState.current ? 'current' : ''}" data-goto="${i}">${i + 1}</button>`).join('')}</div>`;
  }
  function renderExamQuestion() {
    const host = document.querySelector('#cbtExamHost');
    const q = examState.questions[examState.current];
    host.innerHTML = `
      <div class="panel">
        <span class="exam-q-num">Question ${examState.current + 1} of ${examState.questions.length}</span>
        <h3 style="margin-bottom:20px;white-space:pre-wrap;">${escText(q.questionText)}</h3>
        ${q.imageUrl ? `<img src="${escText(resolveUploadUrl(q.imageUrl))}" style="max-width:100%;border-radius:var(--r-md);margin-bottom:16px;" alt="">` : ''}
        ${q.options.map((opt, i) => `
          <label class="exam-option"><input type="radio" name="opt" ${examState.answers[examState.current] === i ? 'checked' : ''} data-opt="${i}"><span>${escText(opt)}</span></label>`).join('')}
        <div class="flex justify-between" style="margin-top:22px;">
          <button class="btn btn-outline btn-sm" id="examPrev" ${examState.current === 0 ? 'disabled' : ''}><i class="bi bi-arrow-left"></i> Previous</button>
          ${examState.current === examState.questions.length - 1 ? '<button class="btn btn-primary btn-sm" id="examSubmit"><i class="bi bi-check2-circle"></i> Submit Exam</button>' : '<button class="btn btn-primary btn-sm" id="examNext">Next <i class="bi bi-arrow-right"></i></button>'}
        </div>
      </div>`;
    document.querySelector('#examSidebarNav').innerHTML = `
      <div class="exam-timer"><span class="muted" style="color:#9fc0a7;font-size:12px;">Time Remaining</span><div class="clock" id="examClock">${formatClock(examState.secondsLeft)}</div></div>
      <p class="muted" style="font-size:12.5px;margin:16px 0 6px;">Question Navigator</p>
      ${renderExamNav()}
      <p class="muted" style="font-size:11.5px;margin-top:14px;">${examState.answers.filter(a => a !== null).length}/${examState.questions.length} answered</p>`;

    host.querySelectorAll('[data-opt]').forEach(inp => inp.addEventListener('change', () => {
      examState.answers[examState.current] = parseInt(inp.dataset.opt);
      saveExamProgress();
      renderExamQuestion();
    }));
    document.querySelector('#examPrev')?.addEventListener('click', () => { examState.current = Math.max(0, examState.current - 1); renderExamQuestion(); });
    document.querySelector('#examNext')?.addEventListener('click', () => { examState.current = Math.min(examState.questions.length - 1, examState.current + 1); renderExamQuestion(); });
    document.querySelector('#examSubmit')?.addEventListener('click', () => submitRealExam(false));
    document.querySelectorAll('[data-goto]').forEach(btn => btn.addEventListener('click', () => { examState.current = parseInt(btn.dataset.goto); renderExamQuestion(); }));
  }
  // Answers are saved as the student goes (shortly after each pick), so
  // coming back after a closed page or dropped connection keeps them.
  let saveTimer = null;
  function saveExamProgress() {
    clearTimeout(saveTimer);
    const st = examState;
    saveTimer = setTimeout(() => {
      if (!st || examState !== st) return;
      PGCC_AUTH.apiFetch(`/student/exams/${st.examId}/progress`, {
        method: 'POST', body: JSON.stringify({ attemptId: st.attemptId, answers: st.answers.map(a => (a === null ? -1 : a)) })
      }).catch(() => { /* the final submit still sends every answer */ });
    }, 600);
  }
  function formatClock(secs) {
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  }
  function startExamTimer() {
    if (examState.timerHandle) clearInterval(examState.timerHandle);
    examState.timerHandle = setInterval(() => {
      if (!examState) return;
      examState.secondsLeft = Math.max(0, examState.secondsLeft - 1);
      const clock = document.querySelector('#examClock');
      if (clock) clock.textContent = formatClock(examState.secondsLeft);
      if (examState.secondsLeft <= 0) {
        clearInterval(examState.timerHandle);
        submitRealExam(true);
      }
    }, 1000);
  }
  async function submitRealExam(timeExpired) {
    if (examState.timerHandle) clearInterval(examState.timerHandle);
    clearTimeout(saveTimer); // the submit carries every answer
    const host = document.querySelector('#cbtExamHost');
    if (!timeExpired) {
      const blank = examState.answers.filter(a => a === null).length;
      if (blank && !confirm(`You have ${blank} unanswered question${blank === 1 ? '' : 's'}. Unanswered questions count as wrong.\n\nSubmit anyway?`)) { startExamTimer(); return; }
    }
    try {
      const result = await PGCC_AUTH.apiFetch(`/student/exams/${examState.examId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ attemptId: examState.attemptId, answers: examState.answers.map(a => a === null ? -1 : a), timeExpired })
      });
      renderExamResult(result, timeExpired);
      loadExams();
      // refresh overall grade display since exam score feeds into it
      try {
        const refreshed = await PGCC_AUTH.apiFetch('/student/me');
        me.overallGrade = refreshed.overallGrade; me.examScore = refreshed.examScore; me.grade = refreshed.grade;
        const ringHost = document.querySelector('#resultsRing');
        if (ringHost) { ringHost.innerHTML = PGCC_UI.ring(me.overallGrade, 170, 14); PGCC_UI.animateRings(ringHost); }
        renderResultStatement();
        renderStatCards();
      } catch (e) { /* non-critical */ }
    } catch (err) {
      host.innerHTML = `<div class="panel text-center" style="padding:40px;"><p class="muted">Could not submit: ${err.message}</p></div>`;
    }
    document.querySelector('#examSidebarNav').innerHTML = '';
  }
  function renderExamResult(result, timeExpired) {
    const host = document.querySelector('#cbtExamHost');
    host.innerHTML = `
      <div class="panel text-center" style="padding:50px 30px;">
        ${PGCC_UI.ring(result.score, 160, 13)}
        <h2 style="margin-top:22px;">${timeExpired ? 'Time\'s Up — Exam Auto-Submitted' : 'Exam Submitted!'}</h2>
        <p class="muted">You scored ${result.correctCount} out of ${result.totalQuestions} questions correctly.</p>
        <div class="flex gap-8" style="justify-content:center;margin-top:10px;">
          <button class="btn btn-outline btn-sm" id="viewReviewBtn"><i class="bi bi-list-check"></i> Review Answers</button>
          <button class="btn btn-primary btn-sm" id="backToExamsBtn"><i class="bi bi-arrow-left"></i> Back to Exams</button>
        </div>
      </div>`;
    PGCC_UI.animateRings(host);
    document.querySelector('#viewReviewBtn').addEventListener('click', () => renderExamReview(result.review));
    document.querySelector('#backToExamsBtn').addEventListener('click', () => { document.querySelector('.side-link[data-section="exams"]')?.click(); });
    PGCC_UI.toast('Exam submitted successfully', 'bi-check2-circle');
  }
  async function reviewExam(examId) {
    try {
      const data = await PGCC_AUTH.apiFetch(`/student/exams/${examId}/attempt`);
      document.querySelector('#cbtExamTitle').textContent = 'Exam Review';
      document.querySelector('#cbtExamSubtitle').textContent = `Score: ${data.score}% (${data.correctCount}/${data.totalQuestions} correct)`;
      goToSection('cbt-exam');
      document.querySelector('#examSidebarNav').innerHTML = '';
      renderExamReview(data.review);
    } catch (err) {
      PGCC_UI.toast('Could not load review: ' + err.message, 'bi-exclamation-triangle');
    }
  }
  function renderExamReview(review) {
    const host = document.querySelector('#cbtExamHost');
    host.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${review.map((r, i) => `
          <div class="panel" style="border-left:4px solid ${r.isCorrect ? 'var(--green-500)' : 'var(--coral)'};">
            <span class="exam-q-num">Question ${i + 1} ${r.isCorrect ? '<span class="pill pill-green">Correct</span>' : '<span class="pill pill-coral">Incorrect</span>'}</span>
            <h4 style="margin:10px 0 14px;white-space:pre-wrap;">${escText(r.questionText)}</h4>
            ${r.selectedIndex < 0 ? '<p class="muted" style="font-size:12.5px;margin:-6px 0 10px;">Not answered</p>' : ''}
            ${r.options.map((opt, oi) => `
              <div class="exam-option" style="${oi === r.correctIndex ? 'border-color:var(--green-500);background:var(--green-100);' : oi === r.selectedIndex && !r.isCorrect ? 'border-color:var(--coral);background:#fceae7;' : ''}cursor:default;">
                <span>${escText(opt)}</span>${oi === r.correctIndex ? '<i class="bi bi-check2-circle" style="margin-left:auto;color:var(--green-700);"></i>' : oi === r.selectedIndex && !r.isCorrect ? '<i class="bi bi-x-circle" style="margin-left:auto;color:var(--coral);"></i>' : ''}
              </div>`).join('')}
          </div>`).join('')}
        <button class="btn btn-outline" id="backToExamsBtn2"><i class="bi bi-arrow-left"></i> Back to Exams</button>
      </div>`;
    document.querySelector('#backToExamsBtn2').addEventListener('click', () => { document.querySelector('.side-link[data-section="exams"]')?.click(); });
  }

  /* ---------- Results (real — module progress + exam scores) ---------- */
  const resultsBody = document.querySelector('#resultsTableBody');
  // Statement of result: each module covered, each exam taken (not taken = 0), final exam, overall.
  function renderResultStatement() {
    const host = document.querySelector('#resultStatementHost');
    if (!host || !me || !me.grade) return false;
    host.innerHTML = PGCC_UI.resultStatement(me.grade, { name: me.name || displayName, email: me.email, course: me.course });
    document.querySelector('#resultsFallback')?.style.setProperty('display', 'none');
    const btn = document.querySelector('#printResultBtn');
    if (btn) btn.style.display = '';
    return true;
  }
  document.querySelector('#printResultBtn')?.addEventListener('click', () => PGCC_UI.printResult());
  if (resultsBody) {
    if (renderResultStatement()) {
      // shown above
    } else if (me && realCourse) {
      const rows = [];
      rows.push(`<tr><td><b>${realCourse.title}</b></td><td><span class="pill pill-outline">Modules</span></td><td>${me.completedModules}/${me.totalModules} complete</td><td><span class="pill pill-sky">${me.progress}%</span></td><td>—</td></tr>`);
      if (me.examScore !== null) {
        rows.push(`<tr><td><b>${realCourse.title}</b></td><td><span class="pill pill-outline">Final Exam</span></td><td>${me.examScore}/100</td><td><span class="pill pill-green">${me.examScore >= 50 ? 'Pass' : 'Below Pass Mark'}</span></td><td>—</td></tr>`);
      }
      resultsBody.innerHTML = rows.join('');
    } else if (me) {
      resultsBody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-bar-chart"></i></div><h4>No results yet</h4><p class="muted">Once you're enrolled and start completing modules, your results appear here.</p></div></td></tr>`;
    } else {
      resultsBody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="ic"><i class="bi bi-wifi-off"></i></div><h4>Your results could not be loaded</h4><p class="muted">Please refresh the page.</p></div></td></tr>`;
    }
  }
  const ringHost = document.querySelector('#resultsRing');
  if (ringHost) { ringHost.innerHTML = PGCC_UI.ring(me ? me.overallGrade : 0, 170, 14); PGCC_UI.animateRings(ringHost); }

  /* ---------- Certificates (honest empty — no issuance system yet) ---------- */
  const certGrid = document.querySelector('#certificatesGrid');
  if (certGrid) certGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="ic"><i class="bi bi-patch-check"></i></div><h4>No certificates yet</h4><p class="muted">Finish your modules and exams, then print your result from the Results page. Ask the school office about your certificate.</p></div>`;

  /* ---------- Attendance (real; 0%/empty until an instructor marks it) ---------- */
  const attRing = document.querySelector('#attendanceRing');
  const attList = document.querySelector('#attendanceList');
  const attPercent = attendance ? attendance.percent : 0;
  const attRecords = attendance ? attendance.recent : [];
  if (attRing) { attRing.innerHTML = PGCC_UI.ring(attPercent, 160, 13); PGCC_UI.animateRings(attRing); }
  if (attList) {
    attList.innerHTML = attRecords.length ? attRecords.map(r => `
      <div class="list-row"><div class="ic" style="background:${r.status==='present'?'var(--green-100)':'#fceae7'};color:${r.status==='present'?'var(--green-700)':'#a3382a'};"><i class="bi bi-${r.status==='present'?'check2':'x'}"></i></div>
      <div class="body"><b>${new Date(r.date).toLocaleDateString()}</b><span>${realCourse ? realCourse.title : ''}</span></div>
      <div class="meta"><span class="pill ${r.status==='present'?'pill-green':'pill-coral'}">${r.status}</span></div></div>`).join('')
      : `<div class="empty-state"><div class="ic"><i class="bi bi-calendar3-week"></i></div><h4>No attendance recorded yet</h4><p class="muted">Your instructor hasn't marked attendance for any classes yet.</p></div>`;
  }

  /* ---------- Messages: real chat with the course tutor(s) ---------- */
  if (me) {
    PGCC_CHAT.init({
      listSel: '#chatList', mainSel: '#chatMain', sectionId: 'messages', badgeSel: '#studentMsgUnread',
      role: 'student', emptyText: 'You can message your course tutor and the school office here.', contactLabel: 'Start a chat'
    });
  }

  /* ---------- AI Tutor (unchanged — outside this round's scope) ---------- */
  initAITutor();

  /* ---------- Profile (real data; photo is the ONLY editable field) ---------- */
  const profileHost = document.querySelector('#profileContent');
  function renderProfile() {
    if (!profileHost) return;
    const name = me ? me.name : displayName;
    const email = me ? me.email : (PGCC_AUTH.session()?.email || '—');
    const avatar = (me && me.profileImage) ? resolveUploadUrl(me.profileImage) : (PGCC_UI.user.avatar || FALLBACK_IMG);
    const joinDateLabel = me?.joinDate ? new Date(me.joinDate).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
    const courseTitle = realCourse ? realCourse.title : (me ? 'No course enrolled' : '—');

    profileHost.innerHTML = `
      <div class="profile-head">
        <div class="profile-avatar"><img id="profilePhotoPreview" data-user-avatar src="${avatar}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt=""><button type="button" id="profilePhotoBtn" title="Change photo"><i class="bi bi-camera"></i></button></div>
        <input type="file" id="profilePhotoInput" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
        <div style="flex:1;min-width:220px;">
          <h2 style="margin-bottom:4px;">${name}</h2>
          <p class="muted" style="margin-bottom:10px;">${courseTitle}${me ? ' · ' + (me.enrolledCoursesCount ? 'Enrolled' : 'Not yet enrolled') : ''}</p>
          <div class="flex gap-8" style="flex-wrap:wrap;"><span class="pill pill-green"><i class="bi bi-check2-circle"></i> Active Student</span><span class="pill pill-outline"><i class="bi bi-calendar3"></i> Joined ${joinDateLabel}</span></div>
        </div>
      </div>
      ${me ? `<div class="panel" style="background:var(--green-100);border:none;padding:14px 18px;margin-bottom:20px;"><p style="margin:0;font-size:12.5px;color:var(--green-700);"><i class="bi bi-info-circle"></i> Only your profile photo can be updated here. To correct any other detail, contact the school office.</p></div>` : ''}
      <div class="dash-grid">
        <div>
          <div class="panel">
            <div class="panel-head"><h3>Contact Details</h3></div>
            <div class="form-row">
              <div class="form-field"><label>Full Name</label><input class="form-control" value="${name}" readonly></div>
              <div class="form-field"><label>Email</label><input class="form-control" value="${email}" readonly></div>
            </div>
            <div class="form-row">
              <div class="form-field"><label>Phone</label><input class="form-control" value="${me?.phone || '—'}" readonly></div>
              <div class="form-field"><label>Course</label><input class="form-control" value="${courseTitle}" readonly></div>
            </div>
            <div class="form-field"><label>Address</label><input class="form-control" value="${me?.address || '—'}" readonly></div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>My Courses</h3></div>
            ${realCourse ? `<div class="list-row"><div class="ic" style="background:var(--green-100);color:var(--green-700);"><i class="bi bi-journal-code"></i></div><div class="body"><b>${realCourse.title}</b><span>${me.progress}% complete</span></div></div>` : '<p class="muted" style="font-size:13.5px;">No course enrolled yet.</p>'}
          </div>
        </div>
        <div>
          <div class="profile-id-card">
            <p style="color:#cfe4d4;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;margin-bottom:16px;position:relative;z-index:1;">Student ID Card</p>
            <img data-user-avatar src="${avatar}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" style="width:64px;height:64px;border-radius:14px;object-fit:cover;border:2px solid rgba(255,255,255,0.4);position:relative;z-index:1;" alt="">
            <h3 style="color:#fff;margin:14px 0 2px;position:relative;z-index:1;">${name}</h3>
            <p style="color:#cfe4d4;margin:0;font-size:13px;position:relative;z-index:1;">${email}</p>
            <p style="color:#cfe4d4;margin:2px 0 0;font-size:12px;position:relative;z-index:1;">${courseTitle}</p>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>Certificates</h3></div>
            <p class="muted" style="font-size:13.5px;">No certificates issued yet.</p>
          </div>
        </div>
      </div>`;

    document.querySelector('#profilePhotoBtn')?.addEventListener('click', () => document.querySelector('#profilePhotoInput').click());
    document.querySelector('#profilePhotoInput')?.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      document.querySelectorAll('[data-user-avatar]').forEach(el => el.src = URL.createObjectURL(file));

      if (!me) { PGCC_UI.toast('Connect the backend to save a real photo', 'bi-exclamation-circle'); return; }
      const fd = new FormData();
      fd.append('image', file);
      try {
        const token = PGCC_AUTH.token();
        const res = await fetch(`${API_BASE_URL}/student/profile-photo`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: fd });
        const updated = await res.json();
        if (!res.ok) throw new Error(updated.error || 'Upload failed.');
        PGCC_UI.user.avatar = resolveUploadUrl(updated.profileImage);
        const s = PGCC_AUTH.session();
        if (s) { s.profileImage = updated.profileImage; localStorage.setItem(PGCC_AUTH.activeKey, JSON.stringify(s)); }
        PGCC_UI.fillUser();
        PGCC_UI.toast('Profile photo updated', 'bi-check2-circle');
      } catch (err) {
        PGCC_UI.toast('Could not update photo: ' + err.message, 'bi-exclamation-triangle');
      }
    });
  }
  renderProfile();

  /* ---------- Notifications (topbar bell) ---------- */
  async function loadNotifications() {
    const panel = document.querySelector('.notif-panel');
    const dot = document.querySelector('[data-bell] .dot');
    if (!panel) return;
    if (!me) { if (dot) dot.style.display = 'none'; return; }
    try {
      const notes = await PGCC_AUTH.apiFetch('/student/notifications');
      if (dot) dot.style.display = notes.some(n => !n.read) ? 'block' : 'none';
      panel.innerHTML = notes.length ? notes.map(n => `
        <div class="list-row" data-notif="${n._id}" style="cursor:pointer;${n.read ? '' : 'background:var(--green-100);border-radius:8px;'}">
          <div class="ic" style="background:var(--green-100);color:var(--green-700);width:34px;height:34px;"><i class="bi bi-bell"></i></div>
          <div class="body"><b style="font-size:13px;">${n.title}</b><span style="font-size:11.5px;">${new Date(n.createdAt).toLocaleDateString()}</span></div>
        </div>`).join('') : `<p class="muted" style="font-size:13px;padding:12px;">No notifications yet.</p>`;
      panel.querySelectorAll('[data-notif]').forEach(row => row.addEventListener('click', async () => {
        const id = row.dataset.notif;
        const note = notes.find(n => n._id === id);
        if (!note.read) {
          try { await PGCC_AUTH.apiFetch(`/student/notifications/${id}/read`, { method: 'POST' }); } catch (e) { /* non-critical */ }
        }
        const overlay = document.createElement('div');
        overlay.className = 'd-modal-overlay open';
        overlay.innerHTML = `<div class="d-modal"><div class="d-modal-head"><h3>${note.title}</h3><button class="d-modal-close"><i class="bi bi-x-lg"></i></button></div><div>${note.bodyHtml}</div></div>`;
        overlay.querySelector('.d-modal-close').addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
        loadNotifications();
      }));
    } catch (err) {
      panel.innerHTML = `<p class="muted" style="font-size:13px;padding:12px;">Could not load notifications.</p>`;
    }
  }
  loadNotifications();

  PGCC_UI.animateVinesOnLoad();

  /* ---------------- helpers ---------------- */
  function emptyRow(msg) { return `<p class="muted" style="padding:10px 0;margin:0;font-size:13.5px;">${msg}</p>`; }


  function initAITutor() {
    const body = document.querySelector('#aiTutorBody');
    const form = document.querySelector('#aiTutorForm');
    if (!body || !form) return;
    let history = [...D.aiTutorSeed];

    function paint() {
      body.innerHTML = history.map(m => `<div class="msg ${m.from === 'me' ? 'out' : 'ai'}">${m.text}</div>`).join('');
      body.scrollTop = body.scrollHeight;
    }
    paint();

    function fakeAnswer(q) {
      const ql = q.toLowerCase();
      if (ql.includes('flexbox') || ql.includes('css')) return "Flexbox lays child elements out along a single row or column. Set `display:flex` on the parent, then use `justify-content` for the main axis and `align-items` for the cross axis. Want a practice exercise?";
      if (ql.includes('javascript') || ql.includes('js')) return "In JavaScript, the DOM represents your page as objects you can change with code — e.g. `document.querySelector('.btn')` grabs an element you can then style or listen to events on.";
      if (ql.includes('python') || ql.includes('pandas')) return "A pandas DataFrame is like a spreadsheet in Python. `df.head()` previews rows, and `df['column']` selects a column. Try it on this week's dataset in your lesson files!";
      if (ql.includes('exam') || ql.includes('cbt')) return "Your next CBT exam is under the Online Exams tab. You'll get a live countdown timer and a question navigator so you can jump between questions before submitting.";
      if (ql.includes('certificate')) return "Certificates unlock automatically once you finish all lessons, assignments, and pass the final exam for a course. Check the Certificates tab for your progress.";
      return "Good question! While this is a front-end preview, once connected to the AI backend I'll give a full, course-aware explanation with examples drawn straight from your lessons.";
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input');
      const q = input.value.trim();
      if (!q) return;
      history.push({ from: 'me', text: q });
      input.value = '';
      paint();
      body.insertAdjacentHTML('beforeend', `<div class="msg ai" id="typingMsg"><span class="typing-dots"><span></span><span></span><span></span></span></div>`);
      body.scrollTop = body.scrollHeight;
      setTimeout(() => {
        document.querySelector('#typingMsg')?.remove();
        history.push({ from: 'ai', text: fakeAnswer(q) });
        paint();
      }, 1100);
    });

    document.querySelectorAll('.ai-suggest button').forEach(btn => btn.addEventListener('click', () => {
      form.querySelector('input').value = btn.textContent;
      form.dispatchEvent(new Event('submit'));
    }));
  }
});
