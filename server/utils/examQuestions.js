/* Exam question banks.
   Staff can upload as many questions as they like. Each student is shown
   QUESTIONS_SHOWN of them, picked at random and in a shuffled order when
   they start the exam, so students sitting together don't get the same
   paper. The picked questions are kept on the attempt, so coming back to
   an exam shows the same questions, and marking and review use them too. */
const QUESTIONS_SHOWN = 20;

/** How many questions each student gets for this exam. */
const shownCount = exam => Math.min(QUESTIONS_SHOWN, exam.questions?.length || 0);

/** Picks this student's questions: random, shuffled order. Returns their ids. */
function pickQuestionIds(exam) {
  const ids = (exam.questions || []).map(q => q._id);
  for (let i = ids.length - 1; i > 0; i--) { // Fisher–Yates shuffle
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, QUESTIONS_SHOWN);
}

/** The questions of one attempt, in the order the student saw them.
    Attempts made before question picking existed used every question. */
function attemptQuestions(attempt, exam) {
  const picked = attempt?.questionIds || [];
  if (!picked.length) return exam.questions || [];
  const byId = new Map((exam.questions || []).map(q => [String(q._id), q]));
  return picked.map(id => byId.get(String(id))).filter(Boolean);
}

module.exports = { QUESTIONS_SHOWN, shownCount, pickQuestionIds, attemptQuestions };
