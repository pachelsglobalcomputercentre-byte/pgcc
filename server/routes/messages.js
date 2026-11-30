const express = require('express');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Application = require('../models/Application');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const { requireAuth, requireRole } = require('../middleware/auth');

/* =========================================================
   TUTOR ↔ STUDENT MESSAGES
   A student can message the tutors assigned to their course;
   a tutor can message the students of their assigned courses.
   Plain text only (shown as text, never as HTML). The pages
   check for new messages every few seconds while open.
   ========================================================= */
const router = express.Router();
router.use(requireAuth, requireRole(['student', 'instructor']));

const sendLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => String(req.user.uid), // runs after requireAuth, so every request has a user
  message: { error: 'You are sending messages too quickly — please wait a moment.' }
});

/** The student's enrolled course title, or ''. */
async function studentCourse(userId) {
  const user = await User.findById(userId).select('applicationId');
  if (!user?.applicationId) return '';
  const app = await Application.findById(user.applicationId).select('course status');
  return app && ['approved', 'enrolled'].includes(app.status) ? app.course : '';
}

/** People this user may message: [{ userId, name, profileImage, role, course }]. */
async function contactsFor(reqUser) {
  if (reqUser.role === 'student') {
    const course = await studentCourse(reqUser.uid);
    if (!course) return [];
    const tutors = await User.find({ role: 'instructor', assignedCourses: course, status: { $ne: 'suspended' } }).select('name profileImage');
    return tutors.map(t => ({ userId: String(t._id), name: t.name, profileImage: t.profileImage || '', role: 'instructor', course }));
  }
  const me = await User.findById(reqUser.uid).select('assignedCourses');
  const titles = me?.assignedCourses || [];
  if (!titles.length) return [];
  const apps = await Application.find({ course: { $in: titles }, status: { $in: ['approved', 'enrolled'] }, userId: { $ne: null } }).select('userId course');
  const students = await User.find({ _id: { $in: apps.map(a => a.userId) }, role: 'student' }).select('name profileImage');
  return students.map(s => ({
    userId: String(s._id), name: s.name, profileImage: s.profileImage || '', role: 'student',
    course: apps.find(a => String(a.userId) === String(s._id))?.course || ''
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Loads a conversation the user is part of (and may still use), or sends the error. */
async function myConversation(req, res) {
  const conv = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Conversation.findById(req.params.id) : null;
  const mine = conv && (req.user.role === 'student' ? String(conv.studentId) === String(req.user.uid) : String(conv.instructorId) === String(req.user.uid));
  if (!mine) { res.status(404).json({ error: 'Conversation not found.' }); return null; }
  return conv;
}

function shape(conv, reqUser, other) {
  const isStudent = reqUser.role === 'student';
  return {
    _id: conv._id, course: conv.course,
    with: other ? { userId: String(other._id), name: other.name, profileImage: other.profileImage || '', role: isStudent ? 'instructor' : 'student' } : null,
    lastMessageText: conv.lastMessageText, lastMessageAt: conv.lastMessageAt, lastSenderRole: conv.lastSenderRole,
    unread: isStudent ? conv.unreadForStudent : conv.unreadForInstructor
  };
}

/* GET /api/messages/contacts — who I can start a chat with */
router.get('/contacts', async (req, res) => {
  res.json(await contactsFor(req.user));
});

/* GET /api/messages/conversations — my chats, newest first */
router.get('/conversations', async (req, res) => {
  const filter = req.user.role === 'student' ? { studentId: req.user.uid } : { instructorId: req.user.uid };
  const convs = await Conversation.find(filter).sort({ lastMessageAt: -1, createdAt: -1 });
  const otherIds = convs.map(c => (req.user.role === 'student' ? c.instructorId : c.studentId));
  const others = await User.find({ _id: { $in: otherIds } }).select('name profileImage');
  const byId = Object.fromEntries(others.map(o => [String(o._id), o]));
  res.json(convs.map(c => shape(c, req.user, byId[String(req.user.role === 'student' ? c.instructorId : c.studentId)])));
});

/* GET /api/messages/unread — total unread, for the sidebar badge */
router.get('/unread', async (req, res) => {
  const field = req.user.role === 'student' ? 'unreadForStudent' : 'unreadForInstructor';
  const filter = req.user.role === 'student' ? { studentId: req.user.uid } : { instructorId: req.user.uid };
  const convs = await Conversation.find(filter).select(field);
  res.json({ unread: convs.reduce((t, c) => t + (c[field] || 0), 0) });
});

/* POST /api/messages/conversations — { userId } open (or find) a chat with a contact */
router.post('/conversations', async (req, res) => {
  const otherId = String(req.body?.userId || '');
  const contact = (await contactsFor(req.user)).find(c => c.userId === otherId);
  if (!contact) return res.status(403).json({ error: 'You can only message your own tutors or students.' });
  const pair = req.user.role === 'student'
    ? { studentId: req.user.uid, instructorId: otherId }
    : { studentId: otherId, instructorId: req.user.uid };
  let conv = await Conversation.findOne(pair);
  if (!conv) {
    try { conv = await Conversation.create({ ...pair, course: contact.course }); }
    catch (err) { conv = await Conversation.findOne(pair); } // created at the same moment by the other side
  }
  const other = await User.findById(otherId).select('name profileImage');
  res.status(201).json(shape(conv, req.user, other));
});

/* GET /api/messages/conversations/:id/messages?after=ISO — messages (only newer ones with ?after) */
router.get('/conversations/:id/messages', async (req, res) => {
  const conv = await myConversation(req, res);
  if (!conv) return;
  const filter = { conversationId: conv._id };
  const after = req.query.after ? new Date(req.query.after) : null;
  if (after && !isNaN(after)) filter.createdAt = { $gt: after };
  const messages = await Message.find(filter).sort({ createdAt: after ? 1 : -1 }).limit(after ? 200 : 100);
  if (!after) messages.reverse(); // latest 100, oldest first
  res.json(messages.map(m => ({ _id: m._id, text: m.text, createdAt: m.createdAt, mine: String(m.senderId) === String(req.user.uid), senderRole: m.senderRole })));
});

/* POST /api/messages/conversations/:id/messages — { text } */
router.post('/conversations/:id/messages', sendLimiter, async (req, res) => {
  const conv = await myConversation(req, res);
  if (!conv) return;
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Type a message first.' });
  if (text.length > 2000) return res.status(400).json({ error: 'Messages can be up to 2000 characters.' });
  // Still allowed to talk? (A tutor may have been moved off the course.)
  const otherId = String(req.user.role === 'student' ? conv.instructorId : conv.studentId);
  if (!(await contactsFor(req.user)).some(c => c.userId === otherId)) {
    return res.status(403).json({ error: 'You can no longer message this person — they are not your tutor or student any more.' });
  }
  const msg = await Message.create({ conversationId: conv._id, senderId: req.user.uid, senderRole: req.user.role, text });
  conv.lastMessageText = text.slice(0, 140);
  conv.lastMessageAt = msg.createdAt;
  conv.lastSenderRole = req.user.role;
  if (req.user.role === 'student') conv.unreadForInstructor += 1; else conv.unreadForStudent += 1;
  await conv.save();
  res.status(201).json({ _id: msg._id, text: msg.text, createdAt: msg.createdAt, mine: true, senderRole: msg.senderRole });
});

/* POST /api/messages/conversations/:id/read — I've seen everything in this chat */
router.post('/conversations/:id/read', async (req, res) => {
  const conv = await myConversation(req, res);
  if (!conv) return;
  if (req.user.role === 'student') conv.unreadForStudent = 0; else conv.unreadForInstructor = 0;
  await conv.save();
  res.json({ success: true });
});

module.exports = router;
