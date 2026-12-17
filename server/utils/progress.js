const QuizAttempt = require('../models/QuizAttempt');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const { shownCount } = require('./examQuestions');

/* Shared by the student portal and the tutor portal, so both always show
   the same progress numbers. */

/* Progress is tracked per MODULE. A module only counts as complete once:
     1) every lesson inside it is marked done, AND
     2) its quiz (if it has one) has been passed — a student can never
        self-mark a module "read" past a quiz they haven't passed.
   A module is LOCKED if either:
     a) the previous module isn't complete yet (sequential access), OR
     b) it's scheduled to unlock in a later course week (drip content).
   The very first module ignores (a) but still respects (b). */
async function computeModuleProgress(course, app) {
  const completed = new Set(app.completedLessonIds.map(String));
  const passedQuizModuleIds = new Set(
    (await QuizAttempt.find({ applicationId: app._id, passed: true })).map(a => a.moduleId)
  );

  const enrolledAt = app.approvedAt || app.paidAt || app.submittedAt;
  const weeksSinceEnroll = enrolledAt ? Math.floor((Date.now() - new Date(enrolledAt)) / (7 * 86400000)) + 1 : 999;

  let unlockedSoFar = true;
  const openAll = !!(app.isTest && app.testUnlockAll); // the school's test account
  const moduleStates = course.modules.map(m => {
    const lessonIds = m.lessons.map(l => String(l._id));
    const allLessonsDone = lessonIds.length > 0 && lessonIds.every(id => completed.has(id));
    const quizRequired = !!(m.quiz?.enabled && m.quiz.questionPool?.length);
    const quizPassed = !quizRequired || passedQuizModuleIds.has(String(m._id));
    const moduleComplete = allLessonsDone && quizPassed;

    const sequentialLocked = !unlockedSoFar;
    const dripLocked = weeksSinceEnroll < (m.unlockWeek || 1);
    // A module the student has already finished never locks again (e.g. after
    // the admin moves an unfinished module above it).
    const locked = !openAll && !moduleComplete && (sequentialLocked || dripLocked);

    if (!moduleComplete) unlockedSoFar = false;
    return {
      moduleId: String(m._id), complete: moduleComplete, locked,
      allLessonsDone, quizRequired, quizPassed, dripLocked,
      unlockWeek: m.unlockWeek || 1
    };
  });

  const totalModules = course.modules.length;
  const completedModules = moduleStates.filter(m => m.complete).length;
  const progressPercent = totalModules > 0 ? Math.round((completedModules / totalModules) * 100) : 0;
  return { moduleStates, totalModules, completedModules, progressPercent, weeksSinceEnroll, openAll };
}

/* Can the student take this exam yet?
   - module exam: once that module is finished
   - final exam:  once every module is finished
   - older exams with no module: once N modules are finished */
function examUnlock(exam, course, prog) {
  const modules = course?.modules || [];
  if (prog.openAll) return { locked: false, reason: '' }; // the school's test account
  if (exam.kind === 'final') {
    const left = prog.totalModules - prog.completedModules;
    return prog.totalModules > 0 && left === 0
      ? { locked: false, reason: '' }
      : { locked: true, reason: `Finish all ${prog.totalModules} modules first (${left} to go)` };
  }
  if (exam.moduleId) {
    const idx = modules.findIndex(m => String(m._id) === String(exam.moduleId));
    if (idx === -1) return { locked: true, reason: 'Not available — its module was removed' };
    const done = prog.moduleStates.find(s => s.moduleId === String(exam.moduleId))?.complete;
    return done ? { locked: false, reason: '' } : { locked: true, reason: `Finish Module ${idx + 1}: ${modules[idx].title} first` };
  }
  const need = exam.requiredModulesCompleted || 0;
  return prog.completedModules >= need ? { locked: false, reason: '' } : { locked: true, reason: `Complete ${need} module${need === 1 ? '' : 's'} first` };
}

const round1 = n => Math.round(n * 10) / 10;

/* Overall grade (out of 100) — every part is earned by results, nothing is
   given just for finishing:
     modules      (default 30): share of modules finished
     module exams (default 40): split equally between the course's live module
                                exams; each earns its share × correct answers.
                                An exam not written yet earns 0.
     final exam   (default 30): its share × correct answers
   e.g. 20/40 correct on the final = 50% of 30 = 15 points.
   The grade is always out of all three parts (normally 100 points). If a
   course has no module exams or no final exam yet, that part counts 0. */
async function computeGradeBreakdown(course, app, userId) {
  const prog = await computeModuleProgress(course, app);
  const w = {
    modules: course.gradeWeights?.modules ?? 30,
    moduleExams: course.gradeWeights?.moduleExams ?? 40,
    finalExam: course.gradeWeights?.finalExam ?? 30
  };
  const exams = await Exam.find({ course: course.title, status: { $ne: 'draft' } }).select('title kind moduleId questions._id');
  const attempts = userId ? await ExamAttempt.find({ userId, examId: { $in: exams.map(e => e._id) }, submittedAt: { $ne: null } }) : [];
  const attemptFor = e => attempts.find(a => String(a.examId) === String(e._id));
  const order = new Map(course.modules.map((m, i) => [String(m._id), i]));
  const moduleExams = exams.filter(e => e.kind !== 'final')
    .sort((a, b) => (order.get(String(a.moduleId)) ?? 999) - (order.get(String(b.moduleId)) ?? 999));
  const final = exams.find(e => e.kind === 'final') || null;

  const modulesPoints = prog.totalModules ? (prog.completedModules / prog.totalModules) * w.modules : 0;
  const each = moduleExams.length ? w.moduleExams / moduleExams.length : 0;
  const examRow = (e, max) => {
    const at = attemptFor(e);
    const idx = order.get(String(e.moduleId));
    return {
      examId: String(e._id), title: e.title,
      moduleTitle: idx !== undefined ? `Module ${idx + 1}: ${course.modules[idx].title}` : '',
      taken: !!at, correct: at ? at.correctCount : null, total: at ? at.totalQuestions : shownCount(e),
      percent: at ? at.score : null,
      points: at ? round1(((at.totalQuestions ? at.correctCount / at.totalQuestions : 0)) * max) : 0,
      maxPoints: round1(max), submittedAt: at?.submittedAt || null
    };
  };
  const examRows = moduleExams.map(e => examRow(e, each));
  const finalRow = final ? examRow(final, w.finalExam) : null;
  // Exact (unrounded) points so the total doesn't drift from per-row rounding.
  const exact = (e, max) => { const at = attemptFor(e); return at && at.totalQuestions ? (at.correctCount / at.totalQuestions) * max : 0; };
  const examPoints = moduleExams.reduce((t, e) => t + exact(e, each), 0);
  const finalPoints = final ? exact(final, w.finalExam) : 0;

  // Always out of all three parts (100 points): an exam that is not set yet,
  // or not written yet, counts 0 — it never makes the other parts weigh more.
  const possible = w.modules + w.moduleExams + w.finalExam;
  const earned = modulesPoints + examPoints + finalPoints;
  const overall = possible > 0 ? Math.round((earned / possible) * 100) : 0;

  // One line per module for the result statement: lessons covered, finished
  // or not, and that module's exam (if it has one).
  const done = new Set((app.completedLessonIds || []).map(String));
  const perModule = prog.totalModules ? w.modules / prog.totalModules : 0;
  const items = course.modules.map((m, i) => {
    const st = prog.moduleStates.find(s => s.moduleId === String(m._id)) || {};
    const examIdx = moduleExams.findIndex(e => String(e.moduleId) === String(m._id));
    return {
      moduleId: String(m._id), number: i + 1, title: m.title,
      lessons: m.lessons.length, lessonsDone: m.lessons.filter(l => done.has(String(l._id))).length,
      complete: !!st.complete, locked: !!st.locked, quizRequired: !!st.quizRequired, quizPassed: !!st.quizPassed,
      points: st.complete ? round1(perModule) : 0, maxPoints: round1(perModule),
      exam: examIdx === -1 ? null : examRows[examIdx]
    };
  });
  // Module exams whose module no longer exists still count; list them too.
  const otherExams = examRows.filter((r, i) => !course.modules.some(m => String(m._id) === String(moduleExams[i].moduleId)));

  return {
    overall,
    weights: w,
    earnedPoints: round1(earned), possiblePoints: possible,
    modules: { completed: prog.completedModules, total: prog.totalModules, points: round1(modulesPoints), maxPoints: w.modules, items, otherExams },
    moduleExams: { count: moduleExams.length, taken: examRows.filter(r => r.taken).length, points: round1(examPoints), maxPoints: w.moduleExams, exams: examRows },
    finalExam: finalRow ? { ...finalRow, points: round1(finalPoints) } : null,
    progressPercent: prog.progressPercent
  };
}

/* Kept for existing callers: { overall, progressPercent, examScore (final exam %) } */
async function computeOverallGrade(course, app, userId) {
  const g = await computeGradeBreakdown(course, app, userId);
  return { overall: g.overall, progressPercent: g.progressPercent, examScore: g.finalExam?.taken ? g.finalExam.percent : null, breakdown: g };
}

module.exports = { computeModuleProgress, computeOverallGrade, computeGradeBreakdown, examUnlock };
