const express = require('express');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Application = require('../models/Application');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const { requireAuth, requireRole } = require('../middleware/auth');

/* =========================================================
   MESSAGES
   - A student can message ONLY the tutor(s) in charge of their
     course, and the school office (administrator).
   - A tutor can message only students of their assigned courses.
   - Admins share one school-office inbox: they can read and
     answer every student's office chat, and start one with any
     enrolled student.
   Plain text only (shown as text, never as HTML). Pages check
   for new messages every few seconds while open.
   ========================================================= */
const router = express.Router();
router.use(requireAuth, requireRole(['student', 'instructor', 'admin']));

const OFFICE = 'admin'; // the contact id students use for the school office
const OFFICE_CONTACT = { userId: OFFICE, name: 'School Administrator', profileImage: '', role: 'admin', course: 'PGCC Institute office' };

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

/** Students (approved/enrolled) in the given courses, or in every course when titles is null. */
async function studentsOf(titles) {
  const filter = { status: { $in: ['approved', 'enrolled'] }, userId: { $ne: null } };
  if (titles) filter.course = { $in: titles };
  const apps = await Application.find(filter).select('userId course');
  const students = await User.find({ _id: { $in: apps.map(a => a.userId) }, role: 'student' }).select('name profileImage');
  return students.map(s => ({
    userId: String(s._id), name: s.name, profileImage: s.profileImage || '', role: 'student',
    course: apps.find(a => String(a.userId) === String(s._id))?.course || ''
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** People this user may message. */
async function contactsFor(reqUser) {
  if (reqUser.role === 'student') {
    const course = await studentCourse(reqUser.uid);
    const tutors = course
      ? await User.find({ role: 'instructor', assignedCourses: course, status: { $ne: 'suspended' } }).select('name profileImage')
      : [];
    return [
      ...tutors.map(t => ({ userId: String(t._id), name: t.name, profileImage: t.profileImage || '', role: 'instructor', course })),
      OFFICE_CONTACT
    ];
  }
  if (reqUser.role === 'admin') return studentsOf(null);
  const me = await User.findById(reqUser.uid).select('assignedCourses');
  const titles = me?.assignedCourses || [];
  return titles.length ? studentsOf(titles) : [];
}

/** Which conversations this user is part of. */
function myFilter(reqUser) {
  if (reqUser.role === 'student') return { studentId: reqUser.uid };
  if (reqUser.role === 'admin') return { kind: 'admin' };
  return { kind: { $ne: 'admin' }, instructorId: reqUser.uid };
}

/** Loads a conversation the user is part of, or sends the error. */
async function myConversation(req, res) {
  const conv = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Conversation.findOne({ _id: req.params.id, ...myFilter(req.user) }) : null;
  if (!conv) { res.status(404).json({ error: 'Conversation not found.' }); return null; }
  return conv;
}

/** Is the other side of this chat still someone this user may talk to? */
async function stillAllowed(reqUser, conv) {
  if (conv.kind === 'admin') return true; // students can always reach the office, and the office every student
  const otherId = String(reqUser.role === 'student' ? conv.instructorId : conv.studentId);
  return (await contactsFor(reqUser)).some(c => c.userId === otherId);
}

const isStaff = reqUser => reqUser.role !== 'student';

function shape(conv, reqUser, other) {
  let withWho;
  if (reqUser.role === 'student') {
    withWho = conv.kind === 'admin'
      ? { userId: OFFICE, name: OFFICE_CONTACT.name, profileImage: '', role: 'admin' }
      : other ? { userId: String(other._id), name: other.name, profileImage: other.profileImage || '', role: 'instructor' } : null;
  } else {
    withWho = other ? { userId: String(other._id), name: other.name, profileImage: other.profileImage || '', role: 'student' } : null;
  }
  return {
    _id: conv._id, kind: conv.kind || 'tutor', course: conv.course, with: withWho,
    lastMessageText: conv.lastMessageText, lastMessageAt: conv.lastMessageAt, lastSenderRole: conv.lastSenderRole,
    unread: isStaff(reqUser) ? conv.unreadForInstructor : conv.unreadForStudent
  };
}

/* GET /api/messages/contacts — who I can start a chat with */
router.get('/contacts', async (req, res) => {
  res.json(await contactsFor(req.user));
});

/* GET /api/messages/conversations — my chats, newest first */
router.get('/conversations', async (req, res) => {
  const convs = await Conversation.find(myFilter(req.user)).sort({ lastMessageAt: -1, createdAt: -1 });
  const otherIds = convs.map(c => (req.user.role === 'student' ? c.instructorId : c.studentId)).filter(Boolean);
  const others = await User.find({ _id: { $in: otherIds } }).select('name profileImage');
  const byId = Object.fromEntries(others.map(o => [String(o._id), o]));
  res.json(convs.map(c => shape(c, req.user, byId[String(req.user.role === 'student' ? c.instructorId : c.studentId)])));
});

/* GET /api/messages/unread — total unread, for the sidebar badge */
router.get('/unread', async (req, res) => {
  const field = isStaff(req.user) ? 'unreadForInstructor' : 'unreadForStudent';
  const convs = await Conversation.find(myFilter(req.user)).select(field);
  res.json({ unread: convs.reduce((t, c) => t + (c[field] || 0), 0) });
});

/* POST /api/messages/conversations — { userId } open (or find) a chat with a contact.
   Students use userId "admin" for the school office. */
router.post('/conversations', async (req, res) => {
  const otherId = String(req.body?.userId || '');
  const contact = (await contactsFor(req.user)).find(c => c.userId === otherId);
  if (!contact) {
    const who = req.user.role === 'student' ? 'your course tutor or the school administrator' : req.user.role === 'admin' ? 'enrolled students' : 'students in your courses';
    return res.status(403).json({ error: `You can only message ${who}.` });
  }
  let pair;
  if (req.user.role === 'student') pair = otherId === OFFICE ? { studentId: req.user.uid, kind: 'admin', instructorId: null } : { studentId: req.user.uid, kind: 'tutor', instructorId: otherId };
  else if (req.user.role === 'admin') pair = { studentId: otherId, kind: 'admin', instructorId: null };
  else pair = { studentId: otherId, kind: 'tutor', instructorId: req.user.uid };

  // Tutor chats saved before "kind" existed have no kind field — match those too.
  const query = pair.kind === 'tutor' ? { studentId: pair.studentId, instructorId: pair.instructorId, kind: { $ne: 'admin' } } : pair;
  let conv = await Conversation.findOne(query);
  if (!conv) {
    try { conv = await Conversation.create({ ...pair, course: contact.course }); }
    catch (err) { conv = await Conversation.findOne(query); } // created at the same moment by the other side
  }
  const other = req.user.role === 'student'
    ? (pair.instructorId ? await User.findById(pair.instructorId).select('name profileImage') : null)
    : await User.findById(otherId).select('name profileImage');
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
  res.json(messages.map(m => ({
    _id: m._id, text: m.text, createdAt: m.createdAt, senderRole: m.senderRole,
    // In the shared office inbox, any admin's message counts as "mine" for admins.
    mine: String(m.senderId) === String(req.user.uid) || (req.user.role === 'admin' && m.senderRole === 'admin'),
    // Students see which admin answered; staff see names on office messages.
    senderName: m.senderRole === 'admin' ? (m.senderName || 'School office') : ''
  })));
});

/* POST /api/messages/conversations/:id/messages — { text } */
router.post('/conversations/:id/messages', sendLimiter, async (req, res) => {
  const conv = await myConversation(req, res);
  if (!conv) return;
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Type a message first.' });
  if (text.length > 2000) return res.status(400).json({ error: 'Messages can be up to 2000 characters.' });
  if (!(await stillAllowed(req.user, conv))) {
    return res.status(403).json({ error: 'You can no longer message this person — they are not your tutor or student any more.' });
  }
  const msg = await Message.create({ conversationId: conv._id, senderId: req.user.uid, senderRole: req.user.role, senderName: req.user.role === 'admin' ? (req.user.name || 'Admin') : '', text });
  conv.lastMessageText = text.slice(0, 140);
  conv.lastMessageAt = msg.createdAt;
  conv.lastSenderRole = req.user.role;
  if (req.user.role === 'student') conv.unreadForInstructor += 1; else conv.unreadForStudent += 1;
  await conv.save();
  res.status(201).json({ _id: msg._id, text: msg.text, createdAt: msg.createdAt, mine: true, senderRole: msg.senderRole, senderName: msg.senderName });
});

/* POST /api/messages/conversations/:id/read — I've seen everything in this chat */
router.post('/conversations/:id/read', async (req, res) => {
  const conv = await myConversation(req, res);
  if (!conv) return;
  if (isStaff(req.user)) conv.unreadForInstructor = 0; else conv.unreadForStudent = 0;
  await conv.save();
  res.json({ success: true });
});

module.exports = router;
