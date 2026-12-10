const mongoose = require('mongoose');

const examAttemptSchema = new mongoose.Schema({
  examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Application' },
  // The questions this student got (picked at random from the exam's bank, in
  // the order shown). Empty on attempts made before picking existed: those
  // used every question of the exam.
  questionIds: [{ type: mongoose.Schema.Types.ObjectId }],
  answers: [{ type: Number }], // selected option index per question shown, -1 if unanswered
  score: { type: Number, default: 0 },        // 0-100
  correctCount: { type: Number, default: 0 },
  totalQuestions: { type: Number, default: 0 },
  timeExpired: { type: Boolean, default: false },
  startedAt: { type: Date, default: Date.now },
  submittedAt: { type: Date }
});

module.exports = mongoose.model('ExamAttempt', examAttemptSchema);
