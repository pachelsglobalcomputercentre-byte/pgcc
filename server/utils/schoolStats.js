const User = require('../models/User');
const Course = require('../models/Course');
const Application = require('../models/Application');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const Review = require('../models/Review');
const { computeModuleProgress, computeGradeBreakdown } = require('./progress');

const PASS_MARK = 50; // overall grade needed to count as a graduate

/* Completion rate: of the enrolled students whose course has modules, the
   share who have finished every module.
   Graduates this year: finished every module, wrote the final exam this year,
   and have an overall grade of at least PASS_MARK. */
async function computeOutcomes() {
  const year = new Date().getFullYear();
  const [apps, courses, finals] = await Promise.all([
    Application.find({ status: 'enrolled', isTest: { $ne: true } }),
    Course.find(),
    Exam.find({ kind: 'final', status: { $ne: 'draft' } }).select('course')
  ]);
  let counted = 0, finished = 0, graduates = 0;
  for (const app of apps) {
    const course = courses.find(c => c.title === app.course);
    if (!course?.modules.length) continue;
    counted++;
    const prog = await computeModuleProgress(course, app);
    if (prog.completedModules < prog.totalModules) continue;
    finished++;
    const final = finals.find(e => e.course === course.title);
    if (!final || !app.userId) continue;
    const attempt = await ExamAttempt.findOne({ examId: final._id, userId: app.userId, submittedAt: { $ne: null } }).select('submittedAt');
    if (!attempt || attempt.submittedAt.getFullYear() !== year) continue;
    if ((await computeGradeBreakdown(course, app, app.userId)).overall >= PASS_MARK) graduates++;
  }
  return { completionRate: counted ? Math.round((finished / counted) * 100) : null, graduates };
}

// Working through every student is slow, and the home page is public, so the
// result is kept for a few minutes (and shared by simultaneous visitors).
const TTL = Number(process.env.PUBLIC_STATS_TTL_MS ?? 5 * 60 * 1000);
let cache = null;
function outcomes() {
  if (!cache || Date.now() - cache.at >= TTL) {
    const entry = { at: Date.now(), promise: computeOutcomes() };
    entry.promise.catch(() => { if (cache === entry) cache = null; });
    cache = entry;
  }
  return cache.promise;
}

/** Every review whose writer still has an active account. */
async function activeReviews() {
  const reviews = await Review.find().sort({ updatedAt: -1 });
  const users = await User.find({ _id: { $in: reviews.map(r => r.userId) }, status: { $ne: 'suspended' } })
    .select('name email role department assignedCourses applicationId').populate('applicationId', 'course');
  const byId = new Map(users.map(u => [String(u._id), u]));
  return reviews.filter(r => byId.has(String(r.userId))).map(r => ({ review: r, user: byId.get(String(r.userId)) }));
}

/** Average of the students' own star ratings (null until there is one). */
function studentRating(list) {
  const stars = list.filter(x => x.review.role === 'student').map(x => x.review.rating);
  return stars.length ? Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10 : null;
}

module.exports = { outcomes, activeReviews, studentRating, PASS_MARK };
