const QuizAttempt = require('../models/QuizAttempt');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');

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
    const locked = !moduleComplete && (sequentialLocked || dripLocked);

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
  return { moduleStates, totalModules, completedModules, progressPercent, weeksSinceEnroll };
}

/* Overall grade = module completion % weighted by course.moduleWeight,
   plus the student's exam score (one attempt only) weighted by
   course.examWeight. Assignments aren't included yet — no real
   assignment system exists to pull real numbers from. */
async function computeOverallGrade(course, app, userId) {
  const { progressPercent } = await computeModuleProgress(course, app);
  const exam = await Exam.findOne({ course: course.title });
  let examScore = null;
  if (exam) {
    const attempt = await ExamAttempt.findOne({ examId: exam._id, userId, submittedAt: { $ne: null } });
    if (attempt) examScore = attempt.score;
  }
  const moduleWeight = course.moduleWeight ?? 40;
  const examWeight = course.examWeight ?? 60;
  const gradedExamWeight = examScore === null ? 0 : examWeight;
  const usedWeight = moduleWeight + gradedExamWeight;
  const overall = usedWeight > 0
    ? Math.round(((progressPercent * moduleWeight) + ((examScore || 0) * gradedExamWeight)) / usedWeight)
    : 0;
  return { overall, progressPercent, examScore };
}

module.exports = { computeModuleProgress, computeOverallGrade };
