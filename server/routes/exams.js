const express = require('express');
const Exam = require('../models/Exam');
const Course = require('../models/Course');
const ExamAttempt = require('../models/ExamAttempt');
const { requireAuth, requireRole } = require('../middleware/auth');
const { assignedCourseTitles, canManageCourse, editorStamp } = require('../utils/staff');
const { QUESTIONS_SHOWN, shownCount } = require('../utils/examQuestions');
const { notByTest } = require('../utils/testAccounts');

const router = express.Router();
const staff = [requireAuth, requireRole(['admin', 'instructor'])];

/* Admins manage every exam and their changes go live at once. Tutors manage
   the exams of their assigned courses; a tutor's new exam or edit is saved
   as a draft (hidden from students) until an admin approves it. */

function validQuestions(questions) {
  return Array.isArray(questions) && questions.length > 0 && questions.every(q =>
    q && typeof q.questionText === 'string' && q.questionText.trim() &&
    Array.isArray(q.options) && q.options.length === 4 && q.options.every(o => typeof o === 'string' && o.trim()) &&
    Number.isInteger(Number(q.correctIndex)) && Number(q.correctIndex) >= 0 && Number(q.correctIndex) <= 3);
}
/* Each module has one exam with a bank of at least this many questions; each
   course has one final exam (any number). Banks can be as big as staff like:
   every student gets QUESTIONS_SHOWN of them, picked at random. */
const MODULE_EXAM_QUESTIONS = QUESTIONS_SHOWN;

/** Checks exam type + module, and sends the error. Returns { kind, moduleId } or null. */
async function checkKind(req, res, { kind, moduleId, course, questions, selfId }) {
  kind = kind === 'final' ? 'final' : 'module';
  const courseDoc = await Course.findOne({ title: course }).select('modules._id modules.title');
  if (!courseDoc) { res.status(400).json({ error: 'That course no longer exists.' }); return null; }
  const others = { course, _id: { $ne: selfId || null } };
  if (kind === 'final') {
    const clash = await Exam.findOne({ ...others, kind: 'final' }).select('title');
    if (clash) { res.status(409).json({ error: `${course} already has a final exam ("${clash.title}"). A course has only one final exam — edit that one instead.` }); return null; }
    return { kind, moduleId: '' };
  }
  moduleId = String(moduleId || '');
  const idx = courseDoc.modules.findIndex(m => String(m._id) === moduleId);
  if (idx === -1) { res.status(400).json({ error: 'Choose which module this exam is for.' }); return null; }
  const clash = await Exam.findOne({ ...others, kind: { $ne: 'final' }, moduleId }).select('title');
  if (clash) { res.status(409).json({ error: `Module ${idx + 1} already has an exam ("${clash.title}"). Each module has one exam — edit that one instead.` }); return null; }
  if (questions.length < MODULE_EXAM_QUESTIONS) { res.status(400).json({ error: `A module exam needs at least ${MODULE_EXAM_QUESTIONS} questions — this one has ${questions.length}. Each student gets ${QUESTIONS_SHOWN} of them, picked at random.` }); return null; }
  return { kind, moduleId };
}

const cleanQuestions = qs => qs.map(q => ({
  questionText: q.questionText.trim(), options: q.options.map(o => o.trim()), correctIndex: Number(q.correctIndex),
  imageUrl: typeof q.imageUrl === 'string' ? q.imageUrl : ''
}));

async function loadManageable(req, res) {
  const exam = await Exam.findById(req.params.id);
  if (!exam) { res.status(404).json({ error: 'Exam not found.' }); return null; }
  if (!(await canManageCourse(req.user, exam.course))) { res.status(403).json({ error: 'You are not assigned to this exam\'s course.' }); return null; }
  return exam;
}

/* GET /api/exams — every exam the user manages, with course + question count */
router.get('/', staff, async (req, res) => {
  const filter = req.user.role === 'admin' ? {} : { course: { $in: await assignedCourseTitles(req.user.uid) } };
  const exams = await Exam.find(filter).sort({ course: 1, updatedAt: -1 });
  const courses = await Course.find({ title: { $in: [...new Set(exams.map(e => e.course))] } }).select('title modules._id modules.title');
  const moduleLabel = e => {
    const c = courses.find(x => x.title === e.course);
    const idx = c ? c.modules.findIndex(m => String(m._id) === String(e.moduleId)) : -1;
    return idx === -1 ? '' : `Module ${idx + 1}: ${c.modules[idx].title}`;
  };
  const moduleIndex = e => { const c = courses.find(x => x.title === e.course); return c ? c.modules.findIndex(m => String(m._id) === String(e.moduleId)) : -1; };
  // Per course: module exams in module order, then the final exam.
  exams.sort((a, b) => a.course.localeCompare(b.course) || (a.kind === 'final') - (b.kind === 'final') || moduleIndex(a) - moduleIndex(b));
  const attemptCounts = await ExamAttempt.aggregate([
    { $match: { examId: { $in: exams.map(e => e._id) }, submittedAt: { $ne: null }, ...(await notByTest()) } },
    { $group: { _id: '$examId', n: { $sum: 1 }, avg: { $avg: '$score' } } }
  ]);
  const byId = Object.fromEntries(attemptCounts.map(a => [String(a._id), a]));
  res.json(exams.map(e => ({
    _id: e._id, title: e.title, course: e.course, durationMinutes: e.durationMinutes,
    kind: e.kind || 'module', moduleId: e.moduleId || '', moduleLabel: moduleLabel(e),
    requiredModulesCompleted: e.requiredModulesCompleted || 0,
    questionCount: e.questions.length, shownCount: shownCount(e), updatedAt: e.updatedAt,
    status: e.status || 'published', lastEditedBy: e.lastEditedBy,
    attempts: byId[String(e._id)]?.n || 0, averageScore: byId[String(e._id)] ? Math.round(byId[String(e._id)].avg) : null
  })));
});

/* GET /api/exams/grades/:applicationId — one student's grade breakdown
   (modules + module exams + final), for the admin and the student's tutors. */
router.get('/grades/:applicationId', staff, async (req, res) => {
  const Application = require('../models/Application');
  const { computeGradeBreakdown } = require('../utils/progress');
  const app = /^[a-f0-9]{24}$/i.test(req.params.applicationId) ? await Application.findById(req.params.applicationId) : null;
  if (!app || !app.course) return res.status(404).json({ error: 'Student not found.' });
  if (!(await canManageCourse(req.user, app.course))) return res.status(404).json({ error: 'Student not found in your courses.' });
  const course = await Course.findOne({ title: app.course });
  if (!course) return res.json({ course: app.course, grade: null });
  res.json({ course: app.course, grade: await computeGradeBreakdown(course, app, app.userId) });
});

/* GET /api/exams/:id — full detail including answer keys, for editing */
router.get('/:id', staff, async (req, res) => {
  const exam = await loadManageable(req, res);
  if (exam) res.json(exam);
});

router.post('/', staff, async (req, res) => {
  const { title, course, durationMinutes, questions } = req.body || {};
  if (!title || !course) return res.status(400).json({ error: 'Title and course are required.' });
  if (!(await canManageCourse(req.user, course))) return res.status(403).json({ error: 'You are not assigned to this course.' });
  if (!validQuestions(questions)) return res.status(400).json({ error: 'Every question needs text, exactly 4 options, and a correct answer.' });
  const type = await checkKind(req, res, { kind: req.body.kind, moduleId: req.body.moduleId, course, questions });
  if (!type) return;

  const isAdmin = req.user.role === 'admin';
  const exam = await Exam.create({
    title, course, durationMinutes: Number(durationMinutes) || 30, ...type,
    questions: cleanQuestions(questions),
    status: isAdmin ? 'published' : 'draft',
    lastEditedBy: editorStamp(req.user)
  });
  res.status(201).json(exam);
});

router.put('/:id', staff, async (req, res) => {
  const exam = await loadManageable(req, res);
  if (!exam) return;
  const { title, course, durationMinutes, questions } = req.body || {};
  if (course && course !== exam.course && !(await canManageCourse(req.user, course))) {
    return res.status(403).json({ error: 'You are not assigned to that course.' });
  }
  if (questions !== undefined && !validQuestions(questions)) {
    return res.status(400).json({ error: 'Every question needs text, exactly 4 options, and a correct answer.' });
  }
  const type = await checkKind(req, res, {
    kind: req.body.kind ?? exam.kind, moduleId: req.body.moduleId ?? exam.moduleId,
    course: course || exam.course, questions: questions ?? exam.questions, selfId: exam._id
  });
  if (!type) return;
  // Once students have written it, the questions and type stay as they were,
  // so every student's score is out of the same exam.
  const written = await ExamAttempt.countDocuments({ examId: exam._id, submittedAt: { $ne: null }, ...(await notByTest()) });
  if (written && ((questions !== undefined && JSON.stringify(cleanQuestions(questions)) !== JSON.stringify(cleanQuestions(exam.questions.map(q => q.toObject())))) || type.kind !== (exam.kind || 'module') || type.moduleId !== (exam.moduleId || '') || (course && course !== exam.course))) {
    return res.status(409).json({ error: `${written} student${written === 1 ? ' has' : 's have'} already written this exam, so its questions, type and module can't change. You can still change the title and time.` });
  }
  if (title) exam.title = title;
  if (course) exam.course = course;
  if (durationMinutes) exam.durationMinutes = Number(durationMinutes) || exam.durationMinutes;
  exam.kind = type.kind; exam.moduleId = type.moduleId;
  if (questions !== undefined) {
    // Keep each question's id (students' papers point at them): unchanged
    // banks stay as they are, and edited questions that come back with their
    // id keep it. Only new questions get new ids.
    const same = JSON.stringify(cleanQuestions(questions)) === JSON.stringify(cleanQuestions(exam.questions.map(q => q.toObject())));
    if (!same) {
      const known = new Set(exam.questions.map(q => String(q._id)));
      exam.questions = cleanQuestions(questions).map((q, i) => {
        const id = String(questions[i]._id || '');
        if (!known.has(id)) return q;
        known.delete(id); // each id once, even if a question was copied
        return { ...q, _id: id };
      });
    }
  }
  exam.lastEditedBy = editorStamp(req.user);
  if (req.user.role !== 'admin') exam.status = 'draft'; // waits for admin approval
  await exam.save();
  res.json(exam);
});

/* POST /api/exams/:id/publish — admin approves a tutor's exam (or edit) */
router.post('/:id/publish', requireAuth, requireRole('admin'), async (req, res) => {
  const exam = await Exam.findByIdAndUpdate(req.params.id, { status: 'published' }, { new: true });
  if (!exam) return res.status(404).json({ error: 'Exam not found.' });
  res.json(exam);
});

router.post('/:id/unpublish', requireAuth, requireRole('admin'), async (req, res) => {
  const exam = await Exam.findByIdAndUpdate(req.params.id, { status: 'draft' }, { new: true });
  if (!exam) return res.status(404).json({ error: 'Exam not found.' });
  res.json(exam);
});

router.delete('/:id', staff, async (req, res) => {
  const exam = await loadManageable(req, res);
  if (!exam) return;
  const attempts = await ExamAttempt.countDocuments({ examId: exam._id, submittedAt: { $ne: null }, ...(await notByTest()) });
  if (req.user.role !== 'admin' && (exam.status !== 'draft' || attempts)) {
    return res.status(403).json({ error: 'Only an admin can delete an exam that is live or already taken by students.' });
  }
  await exam.deleteOne();
  await ExamAttempt.deleteMany({ examId: exam._id });
  res.json({ success: true });
});

/* GET /api/exams/:id/results — every student's submitted attempt */
router.get('/:id/results', staff, async (req, res) => {
  const exam = await loadManageable(req, res);
  if (!exam) return;
  const attempts = await ExamAttempt.find({ examId: exam._id, submittedAt: { $ne: null }, ...(await notByTest()) })
    .populate('userId', 'name email')
    .sort({ score: -1 });
  res.json(attempts.map(a => ({
    student: a.userId?.name || 'Unknown', email: a.userId?.email || '',
    score: a.score, correctCount: a.correctCount, totalQuestions: a.totalQuestions,
    submittedAt: a.submittedAt, timeExpired: a.timeExpired
  })));
});

module.exports = router;
