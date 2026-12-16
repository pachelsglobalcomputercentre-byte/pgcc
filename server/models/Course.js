const mongoose = require('mongoose');

const lessonSchema = new mongoose.Schema({
  title: { type: String, required: true },
  order: { type: Number, default: 0 },
  contentType: { type: String, enum: ['text', 'video', 'pdf', 'doc', 'zip', 'ppt'], default: 'text' }, // doc = Word (.docx), view-only for students
  richTextHtml: { type: String, default: '' }, // for 'text' lessons, written with the rich text editor
  videoUrl: { type: String, default: '' },      // YouTube embed link, for 'video' lessons
  fileUrl: { type: String, default: '' },       // Cloudinary URL (or /uploads path locally), for pdf/doc/zip/ppt lessons
  fileName: { type: String, default: '' },
  processedAt: { type: Date, default: null }, // set when an admin has edited the processed Word pages (see LessonContent)
  // Coding courses only: a practice code editor under the lesson, with the
  // task and starter code the student begins from (see PracticeWork).
  practice: {
    enabled: { type: Boolean, default: false },
    instructions: { type: String, default: '' },
    html: { type: String, default: '' },
    css: { type: String, default: '' },
    js: { type: String, default: '' }
  }
}, { _id: true });

const quizQuestionSchema = new mongoose.Schema({
  questionText: { type: String, required: true },
  options: { type: [String], required: true },
  correctIndex: { type: Number, required: true }
}, { _id: true });

const moduleSchema = new mongoose.Schema({
  title: { type: String, required: true },
  order: { type: Number, default: 0 },
  unlockWeek: { type: Number, default: 1 }, // drip scheduling — which course week this module opens on
  lessons: [lessonSchema],
  quiz: {
    enabled: { type: Boolean, default: false },
    questionPool: [quizQuestionSchema],       // admin can add a large pool
    questionsPerAttempt: { type: Number, default: 10 }, // randomly drawn each attempt
    passScore: { type: Number, default: 80 }  // fixed at 80 per spec, kept configurable just in case
  }
}, { _id: true });

const courseSchema = new mongoose.Schema({
  title: { type: String, required: true },
  category: String,
  // 'both': taught online AND physically; each student picks one when applying.
  deliveryMode: { type: String, enum: ['online', 'physical', 'both'], default: 'online' },
  // Coding courses (e.g. Full Stack Development) can give lessons a practice
  // code editor; other courses never show it.
  codingCourse: { type: Boolean, default: false },
  level: { type: String, default: 'Beginner' },
  duration: String,
  price: String, // kept as a formatted string (e.g. "₦85,000") to match existing display code
  students: { type: Number, default: 0 },
  rating: { type: Number, default: 5 },
  image: { type: String, default: '' }, // URL — external link or /uploads path
  description: { type: String, default: '' },
  modules: [moduleSchema],
  status: { type: String, enum: ['draft', 'published'], default: 'draft' }, // any create/edit reverts to draft until admin approves
  lastEditedBy: { name: String, role: String, at: Date }, // who made the change now waiting for approval
  // Overall grade = modules finished + module exams + final exam (must add up to 100).
  gradeWeights: {
    modules: { type: Number, default: 30 },
    moduleExams: { type: Number, default: 40 },
    finalExam: { type: Number, default: 30 }
  },
  moduleWeight: { type: Number, default: 40 }, // no longer used (old two-part grade)
  examWeight: { type: Number, default: 60 },   // no longer used (old two-part grade)
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

courseSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.model('Course', courseSchema);
