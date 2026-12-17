const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Application = require('../models/Application');
const Course = require('../models/Course');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const PracticeWork = require('../models/PracticeWork');
const { shownCount, pickQuestionIds, attemptQuestions } = require('../utils/examQuestions');
const QuizAttempt = require('../models/QuizAttempt');
const Assignment = require('../models/Assignment');
const AssignmentSubmission = require('../models/AssignmentSubmission');
const { requireAuth, requireRole } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { isWordLesson, readLessonFile } = require('../utils/lessonFiles');
const LessonContent = require('../models/LessonContent');

const router = express.Router();

/* Updates the login streak: +1 if last active was exactly yesterday,
   reset to 1 on a gap or first-ever visit, unchanged if already
   counted today. Runs every time a student loads their dashboard. */
async function touchStreak(user) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const last = user.lastActiveDate ? new Date(user.lastActiveDate) : null;
  if (last) last.setHours(0, 0, 0, 0);

  if (!last) {
    user.streakCount = 1;
  } else {
    const diffDays = Math.round((today - last) / 86400000);
    if (diffDays === 0) { /* already counted today, no change */ }
    else if (diffDays === 1) user.streakCount += 1;
    else user.streakCount = 1;
  }
  user.lastActiveDate = new Date();
  await user.save();
  return user.streakCount;
}

const { computeModuleProgress, computeOverallGrade, examUnlock } = require('../utils/progress');

/** The student's course. The school's test account can also open draft courses. */
const courseQuery = app => (app.isTest ? { title: app.course } : { title: app.course, status: 'published' });


/* GET /api/student/me — real profile + progress + updates the streak */
router.get('/me', requireAuth, requireRole('student'), async (req, res) => {
  const user = await User.findById(req.user.uid).populate('applicationId');
  if (!user) return res.status(404).json({ error: 'Account not found.' });

  const streakCount = await touchStreak(user);
  const app = user.applicationId;

  let progress = 0, totalModules = 0, completedModules = 0, overallGrade = 0, examScore = null, grade = null;
  if (app) {
    const course = await Course.findOne(courseQuery(app));
    if (course) {
      const mod = await computeModuleProgress(course, app);
      progress = mod.progressPercent; totalModules = mod.totalModules; completedModules = mod.completedModules;
      const g = await computeOverallGrade(course, app, user._id);
      overallGrade = g.overall; examScore = g.examScore; grade = g.breakdown;
    }
  }

  res.json({
    name: user.name, email: user.email, profileImage: user.profileImage, streakCount,
    joinDate: app?.approvedAt || app?.paidAt || user.createdAt,
    course: app?.course || '', courseCost: app?.courseCost || 0, deliveryMode: app?.deliveryMode || 'online',
    phone: app?.phone || '', address: app?.address || '', nationality: app?.nationality || '',
    state: app?.state || '', lga: app?.lga || '', gender: app?.gender || '', dob: app?.dob || '',
    nin: app?.nin || '', qualification: app?.qualification || '', currentStage: app?.currentStage || '',
    enrolledCoursesCount: app?.course ? 1 : 0,
    isTest: !!user.isTest, testUnlockAll: !!(user.isTest && app?.testUnlockAll),
    progress, totalModules, completedModules, overallGrade, examScore, grade
  });
});

/* PUT /api/student/profile-photo — photo ONLY. Any other fields sent
   are deliberately ignored server-side, not just hidden in the UI,
   so this restriction actually holds even if someone calls the API directly. */
router.put('/profile-photo', requireAuth, requireRole('student'), upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image uploaded.' });
  const user = await User.findByIdAndUpdate(req.user.uid, { profileImage: req.file.url }, { new: true }).select('-passwordHash');
  res.json(user);
});

/* GET /api/student/course — the real, PUBLISHED course this student is
   enrolled in, with per-lesson completion and per-module lock/quiz state. */
router.get('/course', requireAuth, requireRole('student'), async (req, res) => {
  const user = await User.findById(req.user.uid).populate('applicationId');
  const app = user.applicationId;
  if (!app || !app.course) return res.json(null);

  const course = await Course.findOne(courseQuery(app));
  if (!course) return res.json(null);

  const { moduleStates } = await computeModuleProgress(course, app);
  const completed = new Set(app.completedLessonIds.map(String));
  const attemptsByModule = {};
  (await QuizAttempt.find({ applicationId: app._id, $or: [{ submittedAt: { $ne: null } }, { 'answers.0': { $exists: true } }, { passed: true }] })).forEach(a => {
    (attemptsByModule[a.moduleId] = attemptsByModule[a.moduleId] || []).push(a);
  });
  const poolSizes = Object.fromEntries(course.modules.map(m => [String(m._id), m.quiz?.questionPool?.length || 0]));
  const courseObj = course.toObject();
  courseObj.modules.forEach(m => {
    const state = moduleStates.find(s => s.moduleId === String(m._id));
    m.locked = state.locked;
    m.complete = state.complete;
    m.allLessonsDone = state.allLessonsDone;
    m.quizRequired = state.quizRequired;
    m.quizPassed = state.quizPassed;
    m.dripLocked = state.dripLocked;
    m.lessons.forEach(l => {
      l.completed = completed.has(String(l._id));
      // Word lessons are view-only: the student never receives the file's
      // address, only a flag telling the page to use the protected viewer.
      if (isWordLesson(l)) {
        l.contentType = 'doc';
        l.protectedDoc = true;
        l.edited = !!l.processedAt; // admin-edited pages replace the original file
        delete l.processedAt;
        delete l.fileUrl;
        delete l.fileName;
      }
      // The practice editor shows only in coding courses, on lessons that have it.
      if (!course.codingCourse || !l.practice?.enabled) delete l.practice;
      // Content of locked modules isn't sent until the module unlocks.
      if (m.locked) { delete l.fileUrl; delete l.videoUrl; delete l.richTextHtml; delete l.practice; }
    });
    if (m.quiz) { delete m.quiz.questionPool; } // never leak correct answers or full pool
    const tries = attemptsByModule[String(m._id)] || [];
    m.quizAttempts = tries.length;
    m.quizBestScore = tries.length ? Math.max(...tries.map(a => a.score)) : null;
    m.quizPassScore = m.quiz?.passScore || 80;
    m.quizQuestionCount = m.quizRequired ? Math.min(m.quiz?.questionsPerAttempt || 10, poolSizes[String(m._id)] || 0) : 0;
  });

  res.json(courseObj);
});

/* GET /api/student/lessons/:lessonId/document — the bytes of a Word
   lesson, for the on-screen viewer only. Requires login, enrollment in a
   published course containing the lesson, and an unlocked module. The
   response is never cached and has no filename, and since it needs the
   login token in a header, pasting the address in a browser gets nothing. */
/** The Word lesson this student may view right now, or sends the error. */
async function accessibleWordLesson(req, res) {
  const user = await User.findById(req.user.uid);
  const app = user && await Application.findById(user.applicationId);
  if (!app) { res.status(404).json({ error: 'No enrollment found.' }); return null; }

  const course = await Course.findOne(courseQuery(app));
  if (!course) { res.status(404).json({ error: 'Course not found.' }); return null; }

  const owningModule = course.modules.find(m => m.lessons.some(l => String(l._id) === req.params.lessonId));
  if (!owningModule) { res.status(404).json({ error: 'Lesson not found.' }); return null; }
  const lesson = owningModule.lessons.find(l => String(l._id) === req.params.lessonId);
  if (!isWordLesson(lesson)) { res.status(404).json({ error: 'This lesson has no document.' }); return null; }

  const { moduleStates } = await computeModuleProgress(course, app);
  const state = moduleStates.find(s => s.moduleId === String(owningModule._id));
  if (state.locked) { res.status(403).json({ error: 'This module is still locked.' }); return null; }
  return lesson;
}

/* GET /api/student/lessons/:lessonId/content — the admin-edited pages of a
   Word lesson (HTML + styles), same access rules as /document. */
router.get('/lessons/:lessonId/content', requireAuth, requireRole('student'), async (req, res) => {
  const lesson = await accessibleWordLesson(req, res);
  if (!lesson) return;
  const content = lesson.processedAt ? await LessonContent.findOne({ lessonId: lesson._id }) : null;
  if (!content) return res.status(404).json({ error: 'This lesson has no edited version.' });
  res.set({ 'Cache-Control': 'no-store, private, max-age=0', 'Pragma': 'no-cache' });
  res.json({ html: content.html, css: content.css });
});

router.get('/lessons/:lessonId/document', requireAuth, requireRole('student'), async (req, res) => {
  const lesson = await accessibleWordLesson(req, res);
  if (!lesson) return;

  let bytes;
  try {
    bytes = await readLessonFile(lesson.fileUrl);
  } catch (err) {
    console.error(`Could not read lesson document ${lesson._id}:`, err.message);
    return res.status(502).json({ error: 'The lesson document could not be loaded. If this keeps happening, tell the school — the file may need to be uploaded again.' });
  }

  res.set({
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'no-store, private, max-age=0',
    'Pragma': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });
  res.send(bytes);
});

/* POST /api/student/lessons/:lessonId/complete — toggle a lesson done/not
   done. Rejects if the lesson's module is still locked. */
router.post('/lessons/:lessonId/complete', requireAuth, requireRole('student'), async (req, res) => {
  const user = await User.findById(req.user.uid);
  const app = await Application.findById(user.applicationId);
  if (!app) return res.status(404).json({ error: 'No enrollment found.' });

  const course = await Course.findOne(courseQuery(app));
  if (!course) return res.status(404).json({ error: 'Course not found.' });

  const owningModule = course.modules.find(m => m.lessons.some(l => String(l._id) === req.params.lessonId));
  if (!owningModule) return res.status(404).json({ error: 'Lesson not found.' });

  const { moduleStates } = await computeModuleProgress(course, app);
  const state = moduleStates.find(s => s.moduleId === String(owningModule._id));
  if (state.locked) return res.status(403).json({ error: state.dripLocked ? `This module unlocks in course week ${state.unlockWeek}.` : 'Complete the previous module first — this one is still locked.' });

  const id = req.params.lessonId;
  const already = app.completedLessonIds.includes(id);
  if (already) app.completedLessonIds = app.completedLessonIds.filter(x => x !== id);
  else app.completedLessonIds.push(id);
  await app.save();

  res.json({ completed: !already, completedLessonIds: app.completedLessonIds });
});

/* ---------- Practice editor (coding courses) ----------
   Each student's own code for a lesson's practice editor, so they can come
   back to it. Only for lessons with practice turned on, in an unlocked module
   of the student's published coding course. */
const PRACTICE_MAX = 50 * 1024; // per box

/** The practice lesson this student may use right now, or sends the error. */
async function practiceLesson(req, res) {
  const user = await User.findById(req.user.uid);
  const app = user && await Application.findById(user.applicationId);
  if (!app) { res.status(404).json({ error: 'No enrollment found.' }); return null; }
  const course = await Course.findOne(courseQuery(app));
  const mod = course?.modules.find(m => m.lessons.some(l => String(l._id) === req.params.lessonId));
  const lesson = mod?.lessons.find(l => String(l._id) === req.params.lessonId);
  if (!course?.codingCourse || !lesson?.practice?.enabled) { res.status(404).json({ error: 'This lesson has no practice editor.' }); return null; }
  const { moduleStates } = await computeModuleProgress(course, app);
  if (moduleStates.find(s => s.moduleId === String(mod._id))?.locked) { res.status(403).json({ error: 'This module is still locked.' }); return null; }
  return lesson;
}

router.get('/practice/:lessonId', requireAuth, requireRole('student'), async (req, res) => {
  if (!(await practiceLesson(req, res))) return;
  const work = await PracticeWork.findOne({ userId: req.user.uid, lessonId: req.params.lessonId });
  res.json(work ? { html: work.html, css: work.css, js: work.js, updatedAt: work.updatedAt } : null);
});

router.put('/practice/:lessonId', requireAuth, requireRole('student'), async (req, res) => {
  if (!(await practiceLesson(req, res))) return;
  const b = req.body || {};
  const code = { html: String(b.html ?? ''), css: String(b.css ?? ''), js: String(b.js ?? '') };
  if (Object.values(code).some(v => v.length > PRACTICE_MAX)) return res.status(400).json({ error: 'That is too much code to save (50 KB per box at most).' });
  const work = await PracticeWork.findOneAndUpdate(
    { userId: req.user.uid, lessonId: req.params.lessonId },
    { ...code, updatedAt: new Date() },
    { new: true, upsert: true }
  );
  res.json({ saved: true, updatedAt: work.updatedAt });
});

/* DELETE — start again from the lesson's starter code. */
router.delete('/practice/:lessonId', requireAuth, requireRole('student'), async (req, res) => {
  if (!(await practiceLesson(req, res))) return;
  await PracticeWork.deleteOne({ userId: req.user.uid, lessonId: req.params.lessonId });
  res.json({ reset: true });
});

/* ---------- The school's test account ---------- */

async function testApp(req, res) {
  const user = await User.findById(req.user.uid);
  const app = user?.isTest && await Application.findById(user.applicationId);
  if (!app) { res.status(403).json({ error: 'Only the school\'s test account can do this.' }); return null; }
  return app;
}

/* GET /api/student/test/courses — every course, live or draft, to switch between */
router.get('/test/courses', requireAuth, requireRole('student'), async (req, res) => {
  const app = await testApp(req, res);
  if (!app) return;
  const courses = await Course.find().select('title status deliveryMode').sort({ title: 1 });
  res.json({ current: app.course, unlockAll: app.testUnlockAll, courses: courses.map(c => ({ title: c.title, status: c.status, deliveryMode: c.deliveryMode })) });
});

/* PUT /api/student/test/course — { course?, unlockAll? } */
router.put('/test/course', requireAuth, requireRole('student'), async (req, res) => {
  const app = await testApp(req, res);
  if (!app) return;
  const b = req.body || {};
  if (b.course !== undefined) {
    const course = await Course.findOne({ title: String(b.course) }).select('title deliveryMode');
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    app.course = course.title;
    app.deliveryMode = course.deliveryMode === 'physical' ? 'physical' : 'online';
  }
  if (b.unlockAll !== undefined) app.testUnlockAll = !!b.unlockAll;
  await app.save();
  res.json({ course: app.course, unlockAll: app.testUnlockAll });
});

/* ---------- Module Quizzes ---------- */

/** The student's enrollment, course and module for a quiz request, or sends the error. */
async function quizContext(req, res) {
  const user = await User.findById(req.user.uid);
  const app = user && await Application.findById(user.applicationId);
  if (!app) { res.status(404).json({ error: 'No enrollment found.' }); return null; }
  const course = await Course.findOne(courseQuery(app));
  if (!course) { res.status(404).json({ error: 'Course not found.' }); return null; }
  const mod = course.modules.id(req.params.moduleId);
  if (!mod || !mod.quiz?.enabled || !mod.quiz.questionPool?.length) { res.status(404).json({ error: 'No quiz for this module.' }); return null; }
  const { moduleStates } = await computeModuleProgress(course, app);
  const state = moduleStates.find(s => s.moduleId === String(mod._id));
  if (state.locked) { res.status(403).json({ error: 'This module is still locked.' }); return null; }
  if (!state.allLessonsDone && !(app.isTest && app.testUnlockAll)) { res.status(403).json({ error: 'Finish every lesson in this module before taking its quiz.' }); return null; }
  return { app, course, mod, state };
}

/* GET /api/student/modules/:moduleId/quiz — starts an attempt: a random set
   from the pool, without correct answers. The server remembers exactly which
   questions it handed out, so only those can be graded. */
router.get('/modules/:moduleId/quiz', requireAuth, requireRole('student'), async (req, res) => {
  const ctx = await quizContext(req, res);
  if (!ctx) return;
  const { app, course, mod } = ctx;

  const pool = [...mod.quiz.questionPool];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const chosen = pool.slice(0, Math.min(mod.quiz.questionsPerAttempt || 10, pool.length));

  // Any earlier unanswered attempt for this module is abandoned.
  // (Only truly unanswered ones: attempts saved before submittedAt existed have answers and must stay.)
  await QuizAttempt.deleteMany({ applicationId: app._id, moduleId: String(mod._id), submittedAt: null, passed: false, 'answers.0': { $exists: false } });
  const attempt = await QuizAttempt.create({
    applicationId: app._id, courseId: course._id, moduleId: String(mod._id),
    questionIds: chosen.map(q => String(q._id)), answers: [], score: 0, passed: false
  });

  res.json({
    attemptId: attempt._id,
    moduleTitle: mod.title,
    passScore: mod.quiz.passScore || 80,
    questions: chosen.map(q => ({ _id: q._id, questionText: q.questionText, options: q.options }))
  });
});

/* POST /api/student/modules/:moduleId/quiz/submit — { attemptId, answers: [index per question] }.
   Grades the questions that were actually handed out for that attempt. A
   failed attempt shows which answers were wrong but not the right ones (so
   retakes test knowledge, not memory); a pass shows the full answers. */
router.post('/modules/:moduleId/quiz/submit', requireAuth, requireRole('student'), async (req, res) => {
  const ctx = await quizContext(req, res);
  if (!ctx) return;
  const { app, mod } = ctx;

  const { attemptId } = req.body || {};
  const attempt = attemptId && /^[a-f0-9]{24}$/i.test(String(attemptId))
    ? await QuizAttempt.findOne({ _id: attemptId, applicationId: app._id, moduleId: String(mod._id) })
    : null;
  if (!attempt) return res.status(400).json({ error: 'This quiz attempt has expired — please start the quiz again.' });
  if (attempt.submittedAt) return res.status(409).json({ error: 'This attempt was already submitted. Start a new attempt to try again.' });

  const raw = Array.isArray(req.body.answers) ? req.body.answers : [];
  const answers = attempt.questionIds.map((_, i) => Number.isInteger(raw[i]) ? raw[i] : -1);

  let correctCount = 0;
  const graded = attempt.questionIds.map((qid, i) => {
    const q = mod.quiz.questionPool.id(qid);
    const isCorrect = !!q && answers[i] === q.correctIndex;
    if (isCorrect) correctCount++;
    return { q, selectedIndex: answers[i], isCorrect };
  });
  const total = attempt.questionIds.length;
  const score = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  const passScore = mod.quiz.passScore || 80;
  const passed = score >= passScore;

  attempt.answers = answers;
  attempt.score = score;
  attempt.passed = passed;
  attempt.submittedAt = new Date();
  await attempt.save();

  const review = graded.filter(g => g.q).map(g => ({
    questionText: g.q.questionText,
    options: g.q.options,
    selectedIndex: g.selectedIndex,
    isCorrect: g.isCorrect,
    ...(passed ? { correctIndex: g.q.correctIndex } : {})
  }));

  res.json({ score, passed, passScore, correctCount, totalQuestions: total, review });
});

/* GET /api/student/attendance — real records; empty/0% until an
   instructor actually marks attendance. */
router.get('/attendance', requireAuth, requireRole('student'), async (req, res) => {
  const user = await User.findById(req.user.uid);
  if (!user.applicationId) return res.json({ percent: 0, recent: [] });

  const records = await Attendance.find({ applicationId: user.applicationId }).sort({ date: -1 });
  const percent = records.length ? Math.round((records.filter(r => r.status === 'present').length / records.length) * 100) : 0;

  res.json({
    percent,
    recent: records.slice(0, 10).map(r => ({ date: r.date, status: r.status }))
  });
});

/* ---------- Notifications ---------- */
router.get('/notifications', requireAuth, requireRole('student'), async (req, res) => {
  const uid = new mongoose.Types.ObjectId(req.user.uid);
  const notes = await Notification.find({
    channel: { $in: ['notification', 'both'] },
    recipientUserIds: uid
  }).sort({ createdAt: -1 }).limit(30);

  res.json(notes.map(n => ({
    _id: n._id, title: n.title, bodyHtml: n.bodyHtml, createdAt: n.createdAt,
    read: n.readBy.some(id => String(id) === String(req.user.uid))
  })));
});

router.post('/notifications/:id/read', requireAuth, requireRole('student'), async (req, res) => {
  const note = await Notification.findById(req.params.id);
  if (!note) return res.status(404).json({ error: 'Not found.' });
  if (!note.readBy.some(id => String(id) === String(req.user.uid))) {
    note.readBy.push(req.user.uid);
    await note.save();
  }
  res.json({ success: true });
});

/* ---------- Assignments — real coursework set by the admin, one submission each (resubmitting replaces it) ---------- */
router.get('/assignments', requireAuth, requireRole('student'), async (req, res) => {
  const user = await User.findById(req.user.uid).populate('applicationId');
  const app = user.applicationId;
  if (!app || !app.course) return res.json([]);

  const assignments = await Assignment.find({ course: app.course }).sort({ dueDate: 1 });
  const submissions = await AssignmentSubmission.find({ applicationId: app._id });

  res.json(assignments.map(a => {
    const sub = submissions.find(s => String(s.assignmentId) === String(a._id));
    return {
      _id: a._id, title: a.title, course: a.course, instructions: a.instructions,
      dueDate: a.dueDate, maxScore: a.maxScore,
      attachmentUrl: a.attachmentUrl, attachmentName: a.attachmentName,
      submitted: !!sub, status: sub?.status || 'pending', score: sub?.score ?? null,
      feedback: sub?.feedback || '', submittedAt: sub?.submittedAt || null,
      fileName: sub?.fileName || '', textAnswer: sub?.textAnswer || ''
    };
  }));
});

router.post('/assignments/:id/submit', requireAuth, requireRole('student'), upload.single('file'), async (req, res) => {
  const user = await User.findById(req.user.uid).populate('applicationId');
  const app = user.applicationId;
  const assignment = await Assignment.findById(req.params.id);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found.' });
  if (!app || app.course !== assignment.course) return res.status(403).json({ error: 'This assignment is not part of your course.' });

  const { textAnswer } = req.body;
  if (!req.file && !textAnswer?.trim()) {
    return res.status(400).json({ error: 'Attach a file or write an answer before submitting.' });
  }

  const update = {
    applicationId: app._id, userId: user._id, submittedAt: new Date(),
    status: 'submitted', score: null, feedback: '', gradedAt: null,
    textAnswer: textAnswer || ''
  };
  if (req.file) { update.fileUrl = req.file.url; update.fileName = req.file.originalname; }

  // upsert — resubmitting replaces the previous attempt rather than
  // creating a second row (the schema also enforces this with a unique index)
  const sub = await AssignmentSubmission.findOneAndUpdate(
    { assignmentId: assignment._id, applicationId: app._id },
    update,
    { new: true, upsert: true }
  );
  res.json(sub);
});

/* ---------- Exams ----------
   One exam per module (opens when that module is finished) and one final
   exam (opens when every module is finished). One attempt each; the timer
   runs on the server, so closing the page doesn't reset it. */
const EXAM_GRACE_MS = 2 * 60 * 1000; // allowance for a slow connection at "time up"

/** The student's application + published course, or null. */
async function studentCourseCtx(userId) {
  const user = await User.findById(userId).populate('applicationId');
  const app = user?.applicationId;
  if (!app || !app.course) return null;
  const course = await Course.findOne(courseQuery(app));
  const prog = course ? await computeModuleProgress(course, app) : { moduleStates: [], totalModules: 0, completedModules: 0 };
  return { user, app, course, prog };
}
const examDeadline = (attempt, exam) => new Date(new Date(attempt.startedAt).getTime() + (exam.durationMinutes || 30) * 60000);

/** Marks one attempt and saves it. Answers sent after the time (plus grace)
    don't count — except answers already saved in time (savedInTime). */
async function gradeAttempt(attempt, exam, answers, { timeExpired = false, savedInTime = false } = {}) {
  const late = !savedInTime && Date.now() > examDeadline(attempt, exam).getTime() + EXAM_GRACE_MS;
  const given = !late && Array.isArray(answers) ? answers : (Array.isArray(attempt.answers) ? attempt.answers : []);
  let correctCount = 0;
  const shown = attemptQuestions(attempt, exam);
  const review = shown.map((q, i) => {
    const selected = Number.isInteger(given[i]) ? given[i] : -1;
    const isCorrect = selected === q.correctIndex;
    if (isCorrect) correctCount++;
    return { questionText: q.questionText, options: q.options, selectedIndex: selected, correctIndex: q.correctIndex, isCorrect };
  });
  const total = shown.length;
  attempt.answers = review.map(r => r.selectedIndex);
  attempt.correctCount = correctCount;
  attempt.totalQuestions = total;
  attempt.score = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  attempt.timeExpired = !!timeExpired || late;
  attempt.submittedAt = new Date();
  await attempt.save();
  return { score: attempt.score, correctCount, totalQuestions: total, review, late };
}

router.get('/exams', requireAuth, requireRole('student'), async (req, res) => {
  const ctx = await studentCourseCtx(req.user.uid);
  if (!ctx) return res.json([]);
  const { user, app, course, prog } = ctx;

  const exams = await Exam.find({ course: app.course, status: { $ne: 'draft' } }).select('-questions.correctIndex');
  const attempts = await ExamAttempt.find({ userId: user._id, examId: { $in: exams.map(e => e._id) } });
  const order = new Map((course?.modules || []).map((m, i) => [String(m._id), i]));
  exams.sort((a, b) => (a.kind === 'final') - (b.kind === 'final') || (order.get(String(a.moduleId)) ?? 999) - (order.get(String(b.moduleId)) ?? 999));

  res.json(exams.map(e => {
    const done = attempts.find(a => String(a.examId) === String(e._id) && a.submittedAt);
    const open = attempts.find(a => String(a.examId) === String(e._id) && !a.submittedAt);
    const { locked, reason } = examUnlock(e, course, prog);
    const idx = order.get(String(e.moduleId));
    return {
      _id: e._id, title: e.title, course: e.course, durationMinutes: e.durationMinutes,
      kind: e.kind || 'module', moduleTitle: idx !== undefined ? `Module ${idx + 1}: ${course.modules[idx].title}` : '',
      questionCount: shownCount(e), requiredModulesCompleted: e.requiredModulesCompleted || 0,
      locked: !done && locked, lockedReason: done ? '' : reason,
      inProgress: !!open && !done,
      attempted: !!done, score: done ? done.score : null,
      correctCount: done ? done.correctCount : null, totalQuestions: done ? done.totalQuestions : null
    };
  }));
});

router.get('/exams/:id/start', requireAuth, requireRole('student'), async (req, res) => {
  const ctx = await studentCourseCtx(req.user.uid);
  const exam = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Exam.findById(req.params.id) : null;
  // Only live exams of the student's own course.
  if (!ctx || !exam || exam.status === 'draft' || exam.course !== ctx.app.course) {
    return res.status(404).json({ error: 'Exam not found.' });
  }
  const existing = await ExamAttempt.findOne({ examId: exam._id, userId: req.user.uid, submittedAt: { $ne: null } });
  if (existing) return res.status(403).json({ error: 'This exam has already been taken and cannot be retaken.' });

  // Coming back to an exam already started: same attempt, same clock.
  let attempt = await ExamAttempt.findOne({ examId: exam._id, userId: req.user.uid, submittedAt: null });
  if (attempt && Date.now() > examDeadline(attempt, exam).getTime()) {
    await gradeAttempt(attempt, exam, attempt.answers || [], { timeExpired: true, savedInTime: true });
    return res.status(403).json({ error: 'Your time for this exam ran out, so it has been submitted. Open Review to see your result.' });
  }
  if (!attempt) {
    const { locked, reason } = examUnlock(exam, ctx.course, ctx.prog);
    if (locked) return res.status(403).json({ error: `${reason} — then this exam opens.` });
    // This student's own paper: questions picked at random from the bank, shuffled.
    attempt = await ExamAttempt.create({ examId: exam._id, userId: req.user.uid, applicationId: ctx.app._id, startedAt: new Date(), questionIds: pickQuestionIds(exam) });
  }
  const shown = attemptQuestions(attempt, exam);

  res.json({
    attemptId: attempt._id,
    title: exam.title,
    kind: exam.kind || 'module',
    durationMinutes: exam.durationMinutes,
    secondsLeft: Math.max(0, Math.floor((examDeadline(attempt, exam).getTime() - Date.now()) / 1000)),
    resumed: Date.now() - new Date(attempt.startedAt).getTime() > 5000,
    answers: shown.map((_, i) => (Number.isInteger(attempt.answers?.[i]) && attempt.answers[i] >= 0 ? attempt.answers[i] : null)),
    questions: shown.map(q => ({ _id: q._id, questionText: q.questionText, options: q.options, imageUrl: q.imageUrl }))
  });
});

/* POST /exams/:id/progress — { attemptId, answers } saves answers as the
   student goes, so coming back after a closed page keeps them. */
router.post('/exams/:id/progress', requireAuth, requireRole('student'), async (req, res) => {
  const { attemptId, answers } = req.body || {};
  const exam = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Exam.findById(req.params.id).select('durationMinutes questions._id') : null;
  const attempt = exam && /^[a-f0-9]{24}$/i.test(String(attemptId || '')) ? await ExamAttempt.findById(attemptId) : null;
  if (!attempt || String(attempt.userId) !== String(req.user.uid) || String(attempt.examId) !== String(exam._id)) return res.status(404).json({ error: 'Attempt not found.' });
  if (attempt.submittedAt) return res.status(403).json({ error: 'This exam was already submitted.' });
  if (Date.now() > examDeadline(attempt, exam).getTime() + EXAM_GRACE_MS) return res.status(403).json({ error: 'Time is up for this exam.' });
  if (!Array.isArray(answers)) return res.status(400).json({ error: 'answers must be a list.' });
  attempt.answers = attemptQuestions(attempt, exam).map((_, i) => (Number.isInteger(answers[i]) && answers[i] >= 0 && answers[i] <= 3 ? answers[i] : -1));
  await attempt.save();
  res.json({ saved: true });
});

router.post('/exams/:id/submit', requireAuth, requireRole('student'), async (req, res) => {
  const { attemptId, answers, timeExpired } = req.body || {};
  const exam = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Exam.findById(req.params.id) : null;
  if (!exam) return res.status(404).json({ error: 'Exam not found.' });
  const attempt = /^[a-f0-9]{24}$/i.test(String(attemptId || '')) ? await ExamAttempt.findById(attemptId) : null;
  if (!attempt || String(attempt.userId) !== String(req.user.uid) || String(attempt.examId) !== String(exam._id)) return res.status(404).json({ error: 'Attempt not found.' });
  if (attempt.submittedAt) return res.status(403).json({ error: 'This attempt was already submitted.' });
  res.json(await gradeAttempt(attempt, exam, answers, { timeExpired }));
});

router.get('/exams/:id/attempt', requireAuth, requireRole('student'), async (req, res) => {
  const exam = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Exam.findById(req.params.id) : null;
  if (!exam) return res.status(404).json({ error: 'Exam not found.' });
  const attempt = await ExamAttempt.findOne({ examId: exam._id, userId: req.user.uid, submittedAt: { $ne: null } });
  if (!attempt) return res.status(404).json({ error: 'No attempt found.' });

  const review = attemptQuestions(attempt, exam).map((q, i) => ({
    questionText: q.questionText, options: q.options,
    selectedIndex: attempt.answers[i] !== undefined ? attempt.answers[i] : -1,
    correctIndex: q.correctIndex,
    isCorrect: attempt.answers[i] === q.correctIndex
  }));

  res.json({ score: attempt.score, correctCount: attempt.correctCount, totalQuestions: attempt.totalQuestions, review });
});

module.exports = router;
