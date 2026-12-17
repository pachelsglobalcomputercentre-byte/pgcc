const express = require('express');
const Assignment = require('../models/Assignment');
const AssignmentSubmission = require('../models/AssignmentSubmission');
const Notification = require('../models/Notification');
const { requireAuth, requireRole } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { assignedCourseTitles, canManageCourse } = require('../utils/staff');
const { notByTest } = require('../utils/testAccounts');

const router = express.Router();
const staff = [requireAuth, requireRole(['admin', 'instructor'])];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Admins manage every assignment; tutors manage the assignments of the
   courses assigned to them. Assignments go live straight away. */
async function loadManageable(req, res) {
  const a = await Assignment.findById(req.params.id);
  if (!a) { res.status(404).json({ error: 'Assignment not found.' }); return null; }
  if (!(await canManageCourse(req.user, a.course))) { res.status(403).json({ error: 'You are not assigned to this course.' }); return null; }
  return a;
}
// Checked BEFORE the optional file is stored, so a refused request uploads nothing.
async function checkCourseBeforeUpload(req, res, next) {
  if (req.body?.course && !(await canManageCourse(req.user, req.body.course))) return res.status(403).json({ error: 'You are not assigned to this course.' });
  if (req.params.id && !(await loadManageable(req, res))) return;
  next();
}
const [parseAttachment, storeAttachment] = upload.single('attachment');

/* GET /api/assignments — every assignment the user manages, with submission counts */
router.get('/', staff, async (req, res) => {
  const filter = req.user.role === 'admin' ? {} : { course: { $in: await assignedCourseTitles(req.user.uid) } };
  const assignments = await Assignment.find(filter).sort({ course: 1, dueDate: 1 });
  const counts = await AssignmentSubmission.aggregate([
    { $match: await notByTest() }, // never the school's test account
    { $group: { _id: '$assignmentId', total: { $sum: 1 }, graded: { $sum: { $cond: [{ $eq: ['$status', 'graded'] }, 1, 0] } } } }
  ]);
  const countMap = {};
  counts.forEach(c => { countMap[String(c._id)] = c; });

  res.json(assignments.map(a => ({
    _id: a._id, title: a.title, course: a.course, instructions: a.instructions,
    dueDate: a.dueDate, maxScore: a.maxScore, attachmentUrl: a.attachmentUrl, attachmentName: a.attachmentName,
    submittedCount: countMap[String(a._id)]?.total || 0,
    gradedCount: countMap[String(a._id)]?.graded || 0,
    updatedAt: a.updatedAt
  })));
});

router.get('/:id', staff, async (req, res) => {
  const assignment = await loadManageable(req, res);
  if (assignment) res.json(assignment);
});

router.post('/', staff, parseAttachment, checkCourseBeforeUpload, storeAttachment, async (req, res) => {
  const { title, course, instructions, dueDate, maxScore } = req.body;
  if (!title || !course) return res.status(400).json({ error: 'Title and course are required.' });

  const assignment = await Assignment.create({
    title, course, instructions: instructions || '', dueDate: dueDate || null, maxScore: Number(maxScore) || 100,
    attachmentUrl: req.file ? req.file.url : '',
    attachmentName: req.file ? req.file.originalname : ''
  });
  res.status(201).json(assignment);
});

router.put('/:id', staff, parseAttachment, checkCourseBeforeUpload, storeAttachment, async (req, res) => {
  const { title, course, instructions, dueDate, maxScore } = req.body;
  const update = {};
  if (title) update.title = title;
  if (course) update.course = course;
  if (instructions !== undefined) update.instructions = instructions;
  if (dueDate !== undefined) update.dueDate = dueDate || null;
  if (maxScore !== undefined) update.maxScore = Number(maxScore) || 100;
  if (req.file) { update.attachmentUrl = req.file.url; update.attachmentName = req.file.originalname; }

  const assignment = await Assignment.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!assignment) return res.status(404).json({ error: 'Assignment not found.' });
  res.json(assignment);
});

router.delete('/:id', staff, async (req, res) => {
  const assignment = await loadManageable(req, res);
  if (!assignment) return;
  await assignment.deleteOne();
  await AssignmentSubmission.deleteMany({ assignmentId: req.params.id });
  res.json({ success: true });
});

/* GET /api/assignments/:id/submissions — every student's submission, for grading */
router.get('/:id/submissions', staff, async (req, res) => {
  if (!(await loadManageable(req, res))) return;
  const subs = await AssignmentSubmission.find({ assignmentId: req.params.id, ...(await notByTest()) })
    .populate('userId', 'name email')
    .sort({ submittedAt: -1 });
  res.json(subs.map(s => ({
    _id: s._id, student: s.userId?.name || 'Unknown', email: s.userId?.email || '',
    fileUrl: s.fileUrl, fileName: s.fileName, textAnswer: s.textAnswer,
    submittedAt: s.submittedAt, status: s.status, score: s.score, feedback: s.feedback
  })));
});

/* PUT /api/assignments/submissions/:submissionId/grade */
router.put('/submissions/:submissionId/grade', staff, async (req, res) => {
  const { score, feedback } = req.body || {};
  if (score === undefined || score === null || score === '' || isNaN(Number(score))) {
    return res.status(400).json({ error: 'A numeric score is required.' });
  }
  const existing = await AssignmentSubmission.findById(req.params.submissionId);
  if (!existing) return res.status(404).json({ error: 'Submission not found.' });
  const assignment = await Assignment.findById(existing.assignmentId);
  if (!assignment || !(await canManageCourse(req.user, assignment.course))) return res.status(403).json({ error: 'You are not assigned to this course.' });
  if (Number(score) < 0 || Number(score) > (assignment.maxScore || 100)) {
    return res.status(400).json({ error: `Score must be between 0 and ${assignment.maxScore || 100}.` });
  }
  const sub = await AssignmentSubmission.findByIdAndUpdate(
    req.params.submissionId,
    { score: Number(score), feedback: String(feedback || '').slice(0, 5000), status: 'graded', gradedAt: new Date(), gradedByName: req.user.name || '' },
    { new: true }
  );

  await Notification.create({
    title: 'Assignment graded',
    bodyHtml: `<p>Your submission for <b>${esc(assignment.title)}</b> has been graded: <b>${Number(score)}/${assignment.maxScore || 100}</b>.${feedback ? ` Feedback: ${esc(feedback)}` : ''}</p>`,
    channel: 'both',
    recipientType: 'individual',
    recipientUserIds: [sub.userId],
    sentByName: req.user.name || 'Admin'
  });

  res.json(sub);
});

module.exports = router;
