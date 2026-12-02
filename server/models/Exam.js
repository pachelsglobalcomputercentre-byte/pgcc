const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  questionText: { type: String, required: true },
  options: { type: [String], required: true }, // exactly 4, [A, B, C, D]
  correctIndex: { type: Number, required: true }, // 0-3
  imageUrl: { type: String, default: '' }
}, { _id: true });

const examSchema = new mongoose.Schema({
  title: { type: String, required: true },
  course: { type: String, required: true }, // matches Course.title
  durationMinutes: { type: Number, default: 30 },
  // 'module' — one exam per module; opens when that module is finished.
  // 'final'  — one per course; opens when every module is finished.
  kind: { type: String, enum: ['module', 'final'], default: 'module' },
  moduleId: { type: String, default: '' }, // the module (Course.modules[]._id) a module exam belongs to
  requiredModulesCompleted: { type: Number, default: 0 }, // older exams without a module: finish this many modules first
  questions: [questionSchema],
  // Admin-made exams are live straight away. A tutor's new exam or edit is a
  // draft (hidden from students) until the admin approves it. Exams saved
  // before this field existed count as published.
  status: { type: String, enum: ['draft', 'published'], default: 'published' },
  lastEditedBy: { name: String, role: String, at: Date },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

examSchema.pre('save', function (next) { this.updatedAt = new Date(); next(); });

module.exports = mongoose.model('Exam', examSchema);
