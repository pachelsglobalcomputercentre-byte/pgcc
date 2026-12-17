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
   - A tutor can message only students of their assigned courses,
     and the school office (administrator).
   - Admins share one school-office inbox: they can read and
     answer every student's and every tutor's office chat, and
     start one with any enrolled student or any tutor.
     The admin page shows students and tutors separately:
     ?scope=tutors switches an admin request to tutor chats.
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
  const filter = { status: { $in: ['approved', 'enrolled'] }, userId: { $ne: null }, isTest: { $ne: true } };
  if (titles) filter.course = { $in: titles };
  const apps = await Application.find(filter).select('userId course');
  const students = await User.find({ _id: { $in: apps.map(a => a.userId) }, role: 'student' }).select('name profileImage');
  return students.map(s => ({
    userId: String(s._id), name: s.name, profileImage: s.profileImage || '', role: 'student',
    course: apps.find(a => String(a.userId) === String(s._id))?.course || ''
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Admin requests are about student chats unless ?scope=tutors (or body.scope). */
const adminScope = req => (String(req.query?.scope || req.body?.scope || '') === 'tutors' ? 'tutors' : 'students');

/** Every tutor who can still log in, for the admins' Tutor Chat. */
async function tutorContacts() {
  const tutors = await User.find({ role: 'instructor', status: { $ne: 'suspended' } }).select('name profileImage assignedCourses');
  return tutors.map(t => ({ userId: String(t._id), name: t.name, profileImage: t.profileImage || '', role: 'instructor', course: (t.assignedCourses || []).join(', ') }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** People this user may message (for admins: students, or tutors with scope 'tutors'). */
async function contactsFor(reqUser, scope = 'students') {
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
  if (reqUser.role === 'admin') return scope === 'tutors' ? tutorContacts() : studentsOf(null);
  const me = await User.findById(reqUser.uid).select('assignedCourses');
  const titles = me?.assignedCourses || [];
  return [OFFICE_CONTACT, ...(titles.length ? await studentsOf(titles) : [])];
}

/** Which conversations this user is part of. Admins see every office chat;
    `scope` picks the student ones or the tutor ones (null = both). */
function myFilter(reqUser, scope = null) {
  if (reqUser.role === 'student') return { studentId: reqUser.uid };
  if (reqUser.role === 'admin') return scope ? { kind: scope === 'tutors' ? 'staff' : 'admin' } : { kind: { $in: ['admin', 'staff'] } };
  return { kind: { $ne: 'admin' }, instructorId: reqUser.uid }; // their student chats + their office chat
}

/** The counter that holds this user's unread count in this chat. */
function unreadField(conv, role) {
  if (role === 'student') return 'unreadForStudent';
  if (role === 'admin') return conv.kind === 'staff' ? 'unreadForOffice' : 'unreadForInstructor';
  return 'unreadForInstructor';
}
/** The counter for the other side, bumped when this user sends. */
function otherSideField(conv, role) {
  if (conv.kind === 'staff') return role === 'admin' ? 'unreadForInstructor' : 'unreadForOffice';
  return role === 'student' ? 'unreadForInstructor' : 'unreadForStudent';
}
/** The person on the other side of the chat (null for the school office). */
function otherIdOf(conv, reqUser) {
  if (reqUser.role === 'student') return conv.instructorId;
  if (reqUser.role === 'admin') return conv.kind === 'staff' ? conv.instructorId : conv.studentId;
  return conv.kind === 'staff' ? null : conv.studentId;
}

/** Loads a conversation the user is part of, or sends the error. */
async function myConversation(req, res) {
  const conv = /^[a-f0-9]{24}$/i.test(req.params.id) ? await Conversation.findOne({ _id: req.params.id, ...myFilter(req.user) }) : null;
  if (!conv) { res.status(404).json({ error: 'Conversation not found.' }); return null; }
  return conv;
}

/** Is the other side of this chat still someone this user may talk to? */
async function stillAllowed(reqUser, conv) {
  if (conv.kind === 'admin' || conv.kind === 'staff') return true; // the office can always be reached, and can reach everyone
  const otherId = String(otherIdOf(conv, reqUser));
  return (await contactsFor(reqUser)).some(c => c.userId === otherId);
}

function shape(conv, reqUser, other) {
  const office = { userId: OFFICE, name: OFFICE_CONTACT.name, profileImage: '', role: 'admin' };
  let withWho;
  if (reqUser.role === 'student') withWho = conv.kind === 'admin' ? office : (other ? { userId: String(other._id), name: other.name, profileImage: other.profileImage || '', role: 'instructor' } : null);
  else if (reqUser.role === 'instructor' && conv.kind === 'staff') withWho = office;
  else {
    const otherRole = conv.kind === 'staff' ? 'instructor' : 'student';
    withWho = other ? { userId: String(other._id), name: other.name, profileImage: other.profileImage || '', role: otherRole } : null;
  }
  return {
    _id: conv._id, kind: conv.kind || 'tutor', course: conv.course, with: withWho,
    lastMessageText: conv.lastMessageText, lastMessageAt: conv.lastMessageAt, lastSenderRole: conv.lastSenderRole,
    unread: conv[unreadField(conv, reqUser.role)] || 0
  };
}
const scopeOf = req => (req.user.role === 'admin' ? adminScope(req) : null);

/* GET /api/messages/contacts — who I can start a chat with */
router.get('/contacts', async (req, res) => {
  res.json(await contactsFor(req.user, adminScope(req)));
});

/* GET /api/messages/conversations — my chats, newest first */
router.get('/conversations', async (req, res) => {
  const convs = await Conversation.find(myFilter(req.user, scopeOf(req))).sort({ lastMessageAt: -1, createdAt: -1 });
  const otherIds = convs.map(c => otherIdOf(c, req.user)).filter(Boolean);
  const others = await User.find({ _id: { $in: otherIds } }).select('name profileImage');
  const byId = Object.fromEntries(others.map(o => [String(o._id), o]));
  res.json(convs.map(c => shape(c, req.user, byId[String(otherIdOf(c, req.user))])));
});

/* GET /api/messages/unread — total unread, for the sidebar badge */
router.get('/unread', async (req, res) => {
  const convs = await Conversation.find(myFilter(req.user, scopeOf(req))).select('kind unreadForStudent unreadForInstructor unreadForOffice');
  res.json({ unread: convs.reduce((t, c) => t + (c[unreadField(c, req.user.role)] || 0), 0) });
});

/* POST /api/messages/conversations — { userId, scope? } open (or find) a chat with a contact.
   Students and tutors use userId "admin" for the school office; admins
   pass scope "tutors" to open a chat with a tutor. */
router.post('/conversations', async (req, res) => {
  const otherId = String(req.body?.userId || '');
  const scope = scopeOf(req);
  const contact = (await contactsFor(req.user, scope || 'students')).find(c => c.userId === otherId);
  if (!contact) {
    const who = req.user.role === 'student' ? 'your course tutor or the school administrator'
      : req.user.role === 'admin' ? (scope === 'tutors' ? 'active tutors' : 'enrolled students')
      : 'students in your courses or the school administrator';
    return res.status(403).json({ error: `You can only message ${who}.` });
  }
  let pair;
  if (req.user.role === 'student') pair = otherId === OFFICE ? { studentId: req.user.uid, kind: 'admin', instructorId: null } : { studentId: req.user.uid, kind: 'tutor', instructorId: otherId };
  else if (req.user.role === 'admin') pair = scope === 'tutors' ? { studentId: null, kind: 'staff', instructorId: otherId } : { studentId: otherId, kind: 'admin', instructorId: null };
  else pair = otherId === OFFICE ? { studentId: null, kind: 'staff', instructorId: req.user.uid } : { studentId: otherId, kind: 'tutor', instructorId: req.user.uid };

  // Tutor chats saved before "kind" existed have no kind field — match those too.
  const query = pair.kind === 'tutor' ? { studentId: pair.studentId, instructorId: pair.instructorId, kind: { $nin: ['admin', 'staff'] } } : pair;
  // A tutor ↔ office chat is labelled with the tutor's current courses.
  const course = pair.kind === 'staff'
    ? ((await User.findById(pair.instructorId).select('assignedCourses'))?.assignedCourses || []).join(', ')
    : contact.course;
  let conv = await Conversation.findOne(query);
  if (!conv) {
    try { conv = await Conversation.create({ ...pair, course }); }
    catch (err) { conv = await Conversation.findOne(query); } // created at the same moment by the other side
  }
  if (pair.kind === 'staff' && conv.course !== course) { conv.course = course; await conv.save(); }
  const otherUserId = otherIdOf(conv, req.user);
  const other = otherUserId ? await User.findById(otherUserId).select('name profileImage') : null;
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
  const bump = otherSideField(conv, req.user.role);
  conv[bump] = (conv[bump] || 0) + 1;
  await conv.save();
  res.status(201).json({ _id: msg._id, text: msg.text, createdAt: msg.createdAt, mine: true, senderRole: msg.senderRole, senderName: msg.senderName });
});

/* POST /api/messages/conversations/:id/read — I've seen everything in this chat */
router.post('/conversations/:id/read', async (req, res) => {
  const conv = await myConversation(req, res);
  if (!conv) return;
  conv[unreadField(conv, req.user.role)] = 0;
  await conv.save();
  res.json({ success: true });
});

module.exports = router;
