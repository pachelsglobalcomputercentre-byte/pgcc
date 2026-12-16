const mongoose = require('mongoose');

/* A student's own code in a lesson's practice editor (coding courses only).
   One record per student per lesson; deleting it puts the starter code back. */
const practiceWorkSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  lessonId: { type: String, required: true },
  html: { type: String, default: '' },
  css: { type: String, default: '' },
  js: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
});
practiceWorkSchema.index({ userId: 1, lessonId: 1 }, { unique: true });

module.exports = mongoose.model('PracticeWork', practiceWorkSchema);
