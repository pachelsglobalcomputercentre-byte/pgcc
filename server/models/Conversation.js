const mongoose = require('mongoose');

// One private chat between a student and either one of their tutors
// (kind 'tutor') or the school office (kind 'admin' — shared by all admins,
// so instructorId is empty).
const conversationSchema = new mongoose.Schema({
  kind: { type: String, enum: ['tutor', 'admin'], default: 'tutor' },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  instructorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  course: { type: String, default: '' },
  lastMessageText: { type: String, default: '' },
  lastMessageAt: { type: Date, default: null },
  lastSenderRole: { type: String, default: '' },
  unreadForStudent: { type: Number, default: 0 },
  unreadForInstructor: { type: Number, default: 0 }, // unread for the staff side (tutor, or the admins)
  createdAt: { type: Date, default: Date.now }
});
conversationSchema.index({ studentId: 1, kind: 1, instructorId: 1 }, { unique: true });

module.exports = mongoose.model('Conversation', conversationSchema);
