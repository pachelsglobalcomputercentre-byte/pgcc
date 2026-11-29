const mongoose = require('mongoose');

/* The admin-edited version of a Word lesson: the processed pages (HTML) and
   their styles (CSS), exactly as drawn from the .docx and then edited in the
   admin dashboard. Kept in its own collection because pages with images can
   be several MB, and a whole course lives in one MongoDB document (16MB cap).
   The original .docx stays on the lesson so the admin can revert to it. */
const lessonContentSchema = new mongoose.Schema({
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  lessonId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  html: { type: String, required: true },
  css: { type: String, default: '' },
  sourceFileUrl: String,   // which .docx this was made from
  updatedByName: String,
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('LessonContent', lessonContentSchema);
