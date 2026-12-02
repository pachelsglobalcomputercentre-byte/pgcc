const mongoose = require('mongoose');

// One private chat, of one of three kinds:
//  'tutor' — a student and one of their tutors
//  'admin' — a student and the school office (shared by all admins, so instructorId is empty)
//  'staff' — a tutor and the school office (shared by all admins, so studentId is empty)
const conversationSchema = new mongoose.Schema({
  kind: { type: String, enum: ['tutor', 'admin', 'staff'], default: 'tutor' },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, required: function () { return this.kind !== 'staff'; } },
  instructorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  course: { type: String, default: '' },
  lastMessageText: { type: String, default: '' },
  lastMessageAt: { type: Date, default: null },
  lastSenderRole: { type: String, default: '' },
  unreadForStudent: { type: Number, default: 0 },
  unreadForInstructor: { type: Number, default: 0 }, // unread for the tutor ('tutor'/'staff' chats) or the admins ('admin' chats)
  unreadForOffice: { type: Number, default: 0 },     // 'staff' chats only: unread for the admins
  createdAt: { type: Date, default: Date.now }
});
conversationSchema.index({ studentId: 1, kind: 1, instructorId: 1 }, { unique: true });

module.exports = mongoose.model('Conversation', conversationSchema);
