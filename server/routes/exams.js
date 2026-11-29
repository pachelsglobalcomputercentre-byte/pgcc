const express = require('express');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const { requireAuth, requireRole } = require('../middleware/auth');
const { assignedCourseTitles, canManageCourse, editorStamp } = require('../utils/staff');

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
  const attemptCounts = await ExamAttempt.aggregate([
    { $match: { examId: { $in: exams.map(e => e._id) }, submittedAt: { $ne: null } } },
    { $group: { _id: '$examId', n: { $sum: 1 }, avg: { $avg: '$score' } } }
  ]);
  const byId = Object.fromEntries(attemptCounts.map(a => [String(a._id), a]));
  res.json(exams.map(e => ({
    _id: e._id, title: e.title, course: e.course, durationMinutes: e.durationMinutes,
    requiredModulesCompleted: e.requiredModulesCompleted || 0,
    questionCount: e.questions.length, updatedAt: e.updatedAt,
    status: e.status || 'published', lastEditedBy: e.lastEditedBy,
    attempts: byId[String(e._id)]?.n || 0, averageScore: byId[String(e._id)] ? Math.round(byId[String(e._id)].avg) : null
  })));
});

/* GET /api/exams/:id — full detail including answer keys, for editing */
router.get('/:id', staff, async (req, res) => {
  const exam = await loadManageable(req, res);
  if (exam) res.json(exam);
});

router.post('/', staff, async (req, res) => {
  const { title, course, durationMinutes, requiredModulesCompleted, questions } = req.body || {};
  if (!title || !course) return res.status(400).json({ error: 'Title and course are required.' });
  if (!(await canManageCourse(req.user, course))) return res.status(403).json({ error: 'You are not assigned to this course.' });
  if (!validQuestions(questions)) return res.status(400).json({ error: 'Every question needs text, exactly 4 options, and a correct answer.' });

  const isAdmin = req.user.role === 'admin';
  const exam = await Exam.create({
    title, course, durationMinutes: Number(durationMinutes) || 30, requiredModulesCompleted: Number(requiredModulesCompleted) || 0,
    questions: cleanQuestions(questions),
    status: isAdmin ? 'published' : 'draft',
    lastEditedBy: editorStamp(req.user)
  });
  res.status(201).json(exam);
});

router.put('/:id', staff, async (req, res) => {
  const exam = await loadManageable(req, res);
  if (!exam) return;
  const { title, course, durationMinutes, requiredModulesCompleted, questions } = req.body || {};
  if (course && course !== exam.course && !(await canManageCourse(req.user, course))) {
    return res.status(403).json({ error: 'You are not assigned to that course.' });
  }
  if (questions !== undefined && !validQuestions(questions)) {
    return res.status(400).json({ error: 'Every question needs text, exactly 4 options, and a correct answer.' });
  }
  if (title) exam.title = title;
  if (course) exam.course = course;
  if (durationMinutes) exam.durationMinutes = Number(durationMinutes) || exam.durationMinutes;
  if (requiredModulesCompleted !== undefined) exam.requiredModulesCompleted = Number(requiredModulesCompleted) || 0;
  if (questions !== undefined) exam.questions = cleanQuestions(questions);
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
  const attempts = await ExamAttempt.countDocuments({ examId: exam._id, submittedAt: { $ne: null } });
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
  const attempts = await ExamAttempt.find({ examId: exam._id, submittedAt: { $ne: null } })
    .populate('userId', 'name email')
    .sort({ score: -1 });
  res.json(attempts.map(a => ({
    student: a.userId?.name || 'Unknown', email: a.userId?.email || '',
    score: a.score, correctCount: a.correctCount, totalQuestions: a.totalQuestions,
    submittedAt: a.submittedAt, timeExpired: a.timeExpired
  })));
});

module.exports = router;
