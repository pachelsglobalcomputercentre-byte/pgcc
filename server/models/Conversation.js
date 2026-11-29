const mongoose = require('mongoose');

// One private chat between a student and one of their tutors.
const conversationSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  instructorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  course: { type: String, default: '' },
  lastMessageText: { type: String, default: '' },
  lastMessageAt: { type: Date, default: null },
  lastSenderRole: { type: String, default: '' },
  unreadForStudent: { type: Number, default: 0 },
  unreadForInstructor: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});
conversationSchema.index({ studentId: 1, instructorId: 1 }, { unique: true });

module.exports = mongoose.model('Conversation', conversationSchema);
