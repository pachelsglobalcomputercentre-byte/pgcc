const express = require('express');
const User = require('../models/User');
const Application = require('../models/Application');
const Course = require('../models/Course');
const Attendance = require('../models/Attendance');
const Assignment = require('../models/Assignment');
const AssignmentSubmission = require('../models/AssignmentSubmission');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const QuizAttempt = require('../models/QuizAttempt');
const { requireAuth, requireRole } = require('../middleware/auth');
const { assignedCourseTitles } = require('../utils/staff');
const { notByTest } = require('../utils/testAccounts');
const { computeModuleProgress, computeGradeBreakdown } = require('../utils/progress');
const upload = require('../middleware/upload');

/* =========================================================
   TUTOR (INSTRUCTOR) PORTAL API
   Everything here is limited to the courses an admin has
   assigned to the logged-in tutor.
   ========================================================= */
const router = express.Router();
router.use(requireAuth, requireRole('instructor'));

const DAY = 86400000;
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);

/** "2026-11-30" → that day's start (UTC) and the next day's start. */
function dayRange(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const start = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(start)) return null;
  return { start, end: new Date(start.getTime() + DAY) };
}

/** The tutor's students (approved or enrolled) in the given course titles. */
async function studentsIn(titles) {
  if (!titles.length) return [];
  const apps = await Application.find({ course: { $in: titles }, status: { $in: ['approved', 'enrolled'] }, userId: { $ne: null }, isTest: { $ne: true } });
  const users = await User.find({ _id: { $in: apps.map(a => a.userId) }, role: 'student' }).select('name email profileImage lastActiveDate createdAt');
  const userById = Object.fromEntries(users.map(u => [String(u._id), u]));
  return apps.filter(a => userById[String(a.userId)]).map(a => ({ app: a, user: userById[String(a.userId)] }));
}

/** Course title the tutor teaches, from a query/body value; sends the error otherwise. */
async function myCourseOr403(req, res, title) {
  const titles = await assignedCourseTitles(req.user.uid);
  if (!titles.length) { res.status(403).json({ error: 'No courses have been assigned to you yet. Ask the admin to assign your courses.' }); return null; }
  if (title && !titles.includes(title)) { res.status(403).json({ error: 'You are not assigned to this course.' }); return null; }
  return title ? [title] : titles;
}

/** Progress / attendance / assignment / exam figures for a set of students. */
async function metricsFor(rows) {
  if (!rows.length) return [];
  const appIds = rows.map(r => r.app._id);
  const userIds = rows.map(r => r.user._id);
  const titles = [...new Set(rows.map(r => r.app.course))];
  const [courses, attendance, subs, assignments, exams] = await Promise.all([
    Course.find({ title: { $in: titles } }),
    Attendance.find({ applicationId: { $in: appIds } }).select('applicationId status date'),
    AssignmentSubmission.find({ applicationId: { $in: appIds } }).select('applicationId assignmentId status score'),
    Assignment.find({ course: { $in: titles } }).select('course maxScore'),
    Exam.find({ course: { $in: titles }, status: { $ne: 'draft' } }).select('course')
  ]);
  const examAttempts = await ExamAttempt.find({ userId: { $in: userIds }, examId: { $in: exams.map(e => e._id) }, submittedAt: { $ne: null } }).select('userId score');
  const courseByTitle = Object.fromEntries(courses.map(c => [c.title, c]));
  const maxById = Object.fromEntries(assignments.map(a => [String(a._id), a.maxScore || 100]));

  const out = [];
  for (const { app, user } of rows) {
    const course = courseByTitle[app.course];
    const prog = course ? await computeModuleProgress(course, app) : { progressPercent: 0, completedModules: 0, totalModules: 0 };
    const att = attendance.filter(a => String(a.applicationId) === String(app._id));
    const mySubs = subs.filter(s => String(s.applicationId) === String(app._id));
    const graded = mySubs.filter(s => s.status === 'graded' && s.score !== null);
    const assignmentAvg = graded.length ? Math.round(graded.reduce((t, s) => t + (s.score / (maxById[String(s.assignmentId)] || 100)) * 100, 0) / graded.length) : null;
    const myExams = examAttempts.filter(e => String(e.userId) === String(user._id));
    const lastAtt = att.sort((a, b) => b.date - a.date)[0];
    out.push({
      applicationId: app._id, userId: user._id, name: user.name, email: user.email, profileImage: user.profileImage || '',
      passportPhotoUrl: app.passportPhotoUrl || '', phone: app.phone || '',
      course: app.course, deliveryMode: app.deliveryMode || 'online', enrollmentStatus: app.status,
      enrolledAt: app.approvedAt || app.paidAt || app.submittedAt, lastActive: user.lastActiveDate || null,
      progress: prog.progressPercent, completedModules: prog.completedModules, totalModules: prog.totalModules,
      lessonsDone: (app.completedLessonIds || []).length,
      attendanceRate: pct(att.filter(a => a.status === 'present').length, att.length), attendanceCount: att.length,
      lastAttendance: lastAtt ? { date: lastAtt.date, status: lastAtt.status } : null,
      assignmentsSubmitted: mySubs.length, assignmentsToGrade: mySubs.filter(s => s.status !== 'graded').length,
      assignmentAverage: assignmentAvg,
      examScore: myExams.length ? Math.max(...myExams.map(e => e.score)) : null,
      overallGrade: course ? (await computeGradeBreakdown(course, app, user._id)).overall : null
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/* PUT /api/instructor/profile-photo — the tutor changes their own photo.
   Only the photo: name, department and courses are set by the admin. */
router.put('/profile-photo', ...upload.single('image', { image: { label: 'Profile photo', types: ['image/jpeg', 'image/png', 'image/webp'], typesHint: 'must be a JPG, PNG or WebP image', maxBytes: 2 * 1024 * 1024 } }), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a photo to upload.' });
  const user = await User.findByIdAndUpdate(req.user.uid, { profileImage: req.file.url }, { new: true }).select('-passwordHash');
  res.json(user);
});

/* GET /api/instructor/courses — the tutor's courses in full (for the content editor) */
router.get('/courses', async (req, res) => {
  const titles = await assignedCourseTitles(req.user.uid);
  const courses = await Course.find({ title: { $in: titles } }).sort({ title: 1 });
  res.json(courses);
});

/* GET /api/instructor/summary — dashboard overview */
router.get('/summary', async (req, res) => {
  const titles = await assignedCourseTitles(req.user.uid);
  const [courses, rows, assignments, exams] = await Promise.all([
    Course.find({ title: { $in: titles } }).select('title status lastEditedBy modules.title modules.lessons._id deliveryMode'),
    studentsIn(titles),
    Assignment.find({ course: { $in: titles } }).select('_id'),
    Exam.find({ course: { $in: titles } }).select('status')
  ]);
  const toGrade = await AssignmentSubmission.countDocuments({ assignmentId: { $in: assignments.map(a => a._id) }, status: { $ne: 'graded' }, ...(await notByTest()) });
  const metrics = await metricsFor(rows);
  const today = new Date(); const t = dayRange(`${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(today.getUTCDate()).padStart(2, '0')}`);
  const todayRecords = await Attendance.find({ applicationId: { $in: rows.map(r => r.app._id) }, date: { $gte: t.start, $lt: t.end } });

  res.json({
    assignedCourses: titles,
    courses: courses.map(c => ({
      _id: c._id, title: c.title, status: c.status, lastEditedBy: c.lastEditedBy, deliveryMode: c.deliveryMode,
      modules: c.modules.length, lessons: c.modules.reduce((n, m) => n + m.lessons.length, 0),
      students: rows.filter(r => r.app.course === c.title).length
    })),
    students: rows.length,
    toGrade,
    averageProgress: metrics.length ? Math.round(metrics.reduce((t2, m) => t2 + m.progress, 0) / metrics.length) : null,
    attendanceToday: { marked: todayRecords.length, present: todayRecords.filter(r => r.status === 'present').length },
    awaitingApproval: courses.filter(c => c.status === 'draft').length + exams.filter(e => e.status === 'draft').length,
    progressPreview: metrics.slice().sort((a, b) => a.progress - b.progress).slice(0, 5)
  });
});

/* GET /api/instructor/students?course= — the tutor's students with progress figures */
router.get('/students', async (req, res) => {
  const titles = await myCourseOr403(req, res, req.query.course || '');
  if (!titles) return;
  res.json(await metricsFor(await studentsIn(titles)));
});

/* GET /api/instructor/students/:applicationId — one student's full record */
router.get('/students/:applicationId', async (req, res) => {
  const titles = await assignedCourseTitles(req.user.uid);
  const app = /^[a-f0-9]{24}$/i.test(req.params.applicationId) ? await Application.findById(req.params.applicationId) : null;
  if (!app || !titles.includes(app.course)) return res.status(404).json({ error: 'Student not found in your courses.' });
  const user = await User.findById(app.userId).select('name email profileImage lastActiveDate');
  if (!user) return res.status(404).json({ error: 'Student account not found.' });

  const [metrics] = await metricsFor([{ app, user }]);
  const course = await Course.findOne({ title: app.course });
  const prog = course ? await computeModuleProgress(course, app) : { moduleStates: [] };
  const quizAttempts = await QuizAttempt.find({ applicationId: app._id, $or: [{ submittedAt: { $ne: null } }, { 'answers.0': { $exists: true } }, { passed: true }] });
  const done = new Set((app.completedLessonIds || []).map(String));
  const modules = course ? course.modules.map(m => {
    const st = prog.moduleStates.find(s => s.moduleId === String(m._id)) || {};
    const tries = quizAttempts.filter(q => q.moduleId === String(m._id));
    return {
      title: m.title, lessons: m.lessons.length, lessonsDone: m.lessons.filter(l => done.has(String(l._id))).length,
      complete: !!st.complete, locked: !!st.locked, quizRequired: !!st.quizRequired, quizPassed: !!st.quizPassed,
      quizAttempts: tries.length, quizBest: tries.length ? Math.max(...tries.map(t => t.score)) : null
    };
  }) : [];

  const assignments = await Assignment.find({ course: app.course }).sort({ dueDate: 1 });
  const subs = await AssignmentSubmission.find({ applicationId: app._id });
  const exams = await Exam.find({ course: app.course, status: { $ne: 'draft' } }).select('title');
  const examAttempts = await ExamAttempt.find({ userId: user._id, examId: { $in: exams.map(e => e._id) }, submittedAt: { $ne: null } });
  const attendance = await Attendance.find({ applicationId: app._id }).sort({ date: -1 }).limit(60);

  res.json({
    ...metrics,
    address: app.address || '', gender: app.gender || '', state: app.state || '',
    modules,
    grade: course ? await computeGradeBreakdown(course, app, user._id) : null,
    assignments: assignments.map(a => {
      const s = subs.find(x => String(x.assignmentId) === String(a._id));
      return { title: a.title, dueDate: a.dueDate, maxScore: a.maxScore, status: s ? s.status : 'not submitted', score: s?.score ?? null, submittedAt: s?.submittedAt || null };
    }),
    exams: exams.map(e => {
      const at = examAttempts.find(x => String(x.examId) === String(e._id));
      return { title: e.title, score: at ? at.score : null, submittedAt: at?.submittedAt || null };
    }),
    attendance: attendance.map(a => ({ date: a.date, status: a.status, markedByName: a.markedByName || '' }))
  });
});

/* GET /api/instructor/attendance?course=&date=YYYY-MM-DD — the class list with that day's marks */
router.get('/attendance', async (req, res) => {
  const titles = await myCourseOr403(req, res, req.query.course);
  if (!titles) return;
  if (!req.query.course) return res.status(400).json({ error: 'Choose a course.' });
  const range = dayRange(req.query.date);
  if (!range) return res.status(400).json({ error: 'Choose a valid date.' });
  const rows = await studentsIn(titles);
  const records = await Attendance.find({ applicationId: { $in: rows.map(r => r.app._id) }, date: { $gte: range.start, $lt: range.end } });
  const recent = await Attendance.aggregate([
    { $match: { applicationId: { $in: rows.map(r => r.app._id) } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } }, present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } }, total: { $sum: 1 } } },
    { $sort: { _id: -1 } }, { $limit: 10 }
  ]);
  res.json({
    course: req.query.course, date: req.query.date,
    students: rows.map(({ app, user }) => {
      const r = records.find(x => String(x.applicationId) === String(app._id));
      return { applicationId: app._id, name: user.name, email: user.email, profileImage: user.profileImage || '', deliveryMode: app.deliveryMode || 'online', status: r ? r.status : null, markedByName: r?.markedByName || '' };
    }).sort((a, b) => a.name.localeCompare(b.name)),
    recentSessions: recent.map(r => ({ date: r._id, present: r.present, total: r.total }))
  });
});

/* POST /api/instructor/attendance — { course, date, records: [{ applicationId, status }] } */
router.post('/attendance', async (req, res) => {
  const { course, date, records } = req.body || {};
  const titles = await myCourseOr403(req, res, course);
  if (!titles) return;
  if (!course) return res.status(400).json({ error: 'Choose a course.' });
  const range = dayRange(date);
  if (!range) return res.status(400).json({ error: 'Choose a valid date.' });
  if (range.start.getTime() > Date.now() + DAY) return res.status(400).json({ error: 'You cannot mark attendance for a future date.' });
  if (!Array.isArray(records) || !records.length) return res.status(400).json({ error: 'Mark at least one student.' });

  const rows = await studentsIn(titles);
  const allowed = new Set(rows.map(r => String(r.app._id)));
  let saved = 0;
  for (const r of records) {
    if (!allowed.has(String(r.applicationId))) continue; // not a student of this course
    if (r.status !== 'present' && r.status !== 'absent') continue;
    await Attendance.findOneAndUpdate(
      { applicationId: r.applicationId, date: { $gte: range.start, $lt: range.end } },
      { applicationId: r.applicationId, date: range.start, status: r.status, markedByName: req.user.name || 'Tutor' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    saved++;
  }
  if (!saved) return res.status(400).json({ error: 'None of those students are in this course.' });
  res.json({ success: true, saved });
});

/* GET /api/instructor/reports — per-course figures */
router.get('/reports', async (req, res) => {
  const titles = await assignedCourseTitles(req.user.uid);
  const rows = await studentsIn(titles);
  const metrics = await metricsFor(rows);
  const assignments = await Assignment.find({ course: { $in: titles } }).select('course');
  const subs = await AssignmentSubmission.find({ assignmentId: { $in: assignments.map(a => a._id) }, ...(await notByTest()) }).select('assignmentId status');
  const exams = await Exam.find({ course: { $in: titles }, status: { $ne: 'draft' } }).select('course title');
  const attempts = await ExamAttempt.find({ examId: { $in: exams.map(e => e._id) }, submittedAt: { $ne: null }, ...(await notByTest()) }).select('examId score');
  const avg = list => (list.length ? Math.round(list.reduce((t, x) => t + x, 0) / list.length) : null);

  res.json(titles.map(title => {
    const m = metrics.filter(x => x.course === title);
    const aIds = new Set(assignments.filter(a => a.course === title).map(a => String(a._id)));
    const cSubs = subs.filter(s => aIds.has(String(s.assignmentId)));
    const eIds = new Set(exams.filter(e => e.course === title).map(e => String(e._id)));
    const cAttempts = attempts.filter(a => eIds.has(String(a.examId)));
    return {
      course: title,
      students: m.length,
      averageProgress: avg(m.map(x => x.progress)),
      completedCourse: m.filter(x => x.totalModules && x.completedModules === x.totalModules).length,
      attendanceRate: avg(m.filter(x => x.attendanceRate !== null).map(x => x.attendanceRate)),
      assignments: aIds.size,
      submissions: cSubs.length,
      toGrade: cSubs.filter(s => s.status !== 'graded').length,
      assignmentAverage: avg(m.filter(x => x.assignmentAverage !== null).map(x => x.assignmentAverage)),
      exams: eIds.size,
      examAttempts: cAttempts.length,
      examAverage: avg(cAttempts.map(a => a.score)),
      inactive7Days: m.filter(x => !x.lastActive || Date.now() - new Date(x.lastActive) > 7 * DAY).length
    };
  }));
});

/* GET /api/instructor/grading-queue — every submission waiting for a grade */
router.get('/grading-queue', async (req, res) => {
  const titles = await assignedCourseTitles(req.user.uid);
  const assignments = await Assignment.find({ course: { $in: titles } });
  const byId = Object.fromEntries(assignments.map(a => [String(a._id), a]));
  const status = req.query.status === 'graded' ? 'graded' : { $ne: 'graded' };
  const subs = await AssignmentSubmission.find({ assignmentId: { $in: assignments.map(a => a._id) }, status, ...(await notByTest()) })
    .populate('userId', 'name email profileImage').sort({ submittedAt: req.query.status === 'graded' ? -1 : 1 }).limit(300);
  res.json(subs.map(s => {
    const a = byId[String(s.assignmentId)];
    return {
      _id: s._id, assignmentId: s.assignmentId, assignmentTitle: a?.title || '', course: a?.course || '', maxScore: a?.maxScore || 100, dueDate: a?.dueDate || null,
      student: s.userId?.name || 'Unknown', email: s.userId?.email || '', profileImage: s.userId?.profileImage || '',
      fileUrl: s.fileUrl, fileName: s.fileName, textAnswer: s.textAnswer, submittedAt: s.submittedAt,
      late: !!(a?.dueDate && s.submittedAt > new Date(new Date(a.dueDate).getTime() + DAY)),
      status: s.status, score: s.score, feedback: s.feedback, gradedAt: s.gradedAt, gradedByName: s.gradedByName || ''
    };
  }));
});

module.exports = router;
