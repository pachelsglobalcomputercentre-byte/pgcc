const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Application = require('../models/Application');
const Payment = require('../models/Payment');
const Course = require('../models/Course');
const Settings = require('../models/Settings');
const { requireAuth, requireRole } = require('../middleware/auth');
const { generatePasskey } = require('../utils/passkey');
const upload = require('../middleware/upload');
const { NOT_TEST, forgetTestIds } = require('../utils/testAccounts');
const { nameFrom } = require('../utils/names');

const router = express.Router();

/* GET /api/admin/stats — powers the Overview dashboard cards, all real data */
router.get('/stats', requireAuth, requireRole('admin'), async (req, res) => {
  const [totalStudents, totalInstructors, pendingApplications, recentPayments, allPayments] = await Promise.all([
    User.countDocuments({ role: 'student', ...NOT_TEST }),
    User.countDocuments({ role: 'instructor' }),
    Application.countDocuments({ status: 'pending' }),
    Payment.find().sort({ date: -1 }).limit(6),
    Payment.find()
  ]);
  const totalRevenue = allPayments.reduce((sum, p) => sum + (p.amount || 0), 0);

  res.json({ totalStudents, totalInstructors, pendingApplications, recentPayments, totalRevenue, totalPayments: allPayments.length });
});

/* GET /api/admin/analytics — real, computed metrics only. Anything this
   school doesn't have a way to actually track yet (completion rate,
   satisfaction) is intentionally left out rather than faked. */
router.get('/analytics', requireAuth, requireRole('admin'), async (req, res) => {
  const [totalStudents, totalInstructors, totalCourses, applications, payments, courses] = await Promise.all([
    User.countDocuments({ role: 'student', ...NOT_TEST }),
    User.countDocuments({ role: 'instructor' }),
    Course.countDocuments(),
    Application.find({ status: { $in: ['approved', 'enrolled'] }, ...NOT_TEST }),
    Payment.find(),
    Course.find().select('title category deliveryMode')
  ]);

  const enrollmentByCourse = {};
  applications.forEach(a => { enrollmentByCourse[a.course] = (enrollmentByCourse[a.course] || 0) + 1; });

  // Real category breakdown — joins each application's course to its actual
  // admin-managed category, rather than a placeholder list.
  const courseToCategory = {};
  courses.forEach(c => { courseToCategory[c.title] = c.category || 'Uncategorized'; });
  const enrollmentByCategory = {};
  applications.forEach(a => {
    const cat = courseToCategory[a.course] || 'Uncategorized';
    enrollmentByCategory[cat] = (enrollmentByCategory[cat] || 0) + 1;
  });

  const enrollmentByDeliveryMode = { online: 0, physical: 0 };
  const courseToMode = {};
  courses.forEach(c => { courseToMode[c.title] = c.deliveryMode || 'online'; });
  // For a course offered both ways, count each student under the mode they chose.
  applications.forEach(a => {
    const mode = courseToMode[a.course] === 'both' ? (a.deliveryMode === 'physical' ? 'physical' : 'online') : (courseToMode[a.course] || 'online');
    enrollmentByDeliveryMode[mode]++;
  });

  const revenueByMonth = {};
  payments.forEach(p => {
    const key = new Date(p.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
    revenueByMonth[key] = (revenueByMonth[key] || 0) + p.amount;
  });

  const totalRevenue = payments.reduce((s, p) => s + p.amount, 0);
  const cashTotal = payments.filter(p => p.method === 'cash').reduce((s, p) => s + p.amount, 0);
  const onlineTotal = payments.filter(p => p.method === 'flutterwave').reduce((s, p) => s + p.amount, 0);

  res.json({
    totalStudents, totalInstructors, totalCourses, totalRevenue,
    enrollmentByCourse, enrollmentByCategory, enrollmentByDeliveryMode,
    revenueByMonth, cashTotal, onlineTotal
  });
});

/* GET /api/admin/students — real, registered students only, with computed
   payment history (cost/paid/balance) and enrollment timing. */
router.get('/students', requireAuth, requireRole('admin'), async (req, res) => {
  const [students, payments, courses] = await Promise.all([
    User.find({ role: 'student', ...NOT_TEST }).populate('applicationId').sort({ createdAt: -1 }),
    Payment.find(),
    Course.find().select('title duration category')
  ]);

  const enriched = students.map(s => {
    const app = s.applicationId;
    const studentPayments = payments.filter(p => app && String(p.applicationId) === String(app._id));
    const paid = studentPayments.reduce((sum, p) => sum + p.amount, 0);
    const cost = app?.courseCost || 0;
    const course = courses.find(c => c.title === app?.course);
    return {
      _id: s._id, applicationId: app?._id || null, name: s.name, email: s.email, profileImage: s.profileImage, createdAt: s.createdAt,
      course: app?.course || '—', courseCategory: course?.category || 'Uncategorized', courseDuration: course?.duration || '', deliveryMode: app?.deliveryMode || 'online', enrollmentType: app?.enrollmentType || 'new', currentStage: app?.currentStage || '',
      enrolledAt: app?.approvedAt || app?.paidAt || s.createdAt,
      passportPhotoUrl: app?.passportPhotoUrl || '', phone: app?.phone || '', nin: app?.nin || '', address: app?.address || '',
      courseCost: cost, amountPaid: paid, balanceDue: Math.max(0, cost - paid),
      payments: studentPayments.map(p => ({ amount: p.amount, method: p.method, date: p.date }))
    };
  });

  res.json(enriched);
});

/* GET/PUT /api/admin/profile */
router.get('/profile', requireAuth, requireRole('admin'), async (req, res) => {
  const admin = await User.findById(req.user.uid).select('-passwordHash');
  if (!admin) return res.status(404).json({ error: 'Account not found.' });
  res.json(admin);
});

router.put('/profile', requireAuth, requireRole('admin'), upload.single('image'), async (req, res) => {
  const update = {};
  if (req.body.name) update.name = req.body.name;
  if (req.file) update.profileImage = req.file.url;

  const admin = await User.findByIdAndUpdate(req.user.uid, update, { new: true }).select('-passwordHash');
  if (!admin) return res.status(404).json({ error: 'Account not found.' });
  res.json(admin);
});

/* GET/PUT /api/admin/settings — a single shared settings document */
router.get('/settings', requireAuth, requireRole('admin'), async (req, res) => {
  let settings = await Settings.findOne();
  if (!settings) settings = await Settings.create({});
  res.json(settings);
});

router.put('/settings', requireAuth, requireRole('admin'), upload.single('logo'), async (req, res) => {
  const b = req.body;
  const update = {
    schoolName: b.schoolName, shortName: b.shortName, address: b.address,
    phone: b.phone, email: b.email, primaryColor: b.primaryColor,
    emailNotifications: b.emailNotifications === 'true' || b.emailNotifications === 'on',
    smsAlerts: b.smsAlerts === 'true' || b.smsAlerts === 'on',
    weeklyDigest: b.weeklyDigest === 'true' || b.weeklyDigest === 'on',
    twoFactorRequired: b.twoFactorRequired === 'true' || b.twoFactorRequired === 'on',
    autoLogoutMinutes: b.autoLogoutMinutes ? Number(b.autoLogoutMinutes) : undefined,
    updatedAt: new Date()
  };
  if (req.file) update.logoUrl = req.file.url;
  Object.keys(update).forEach(k => update[k] === undefined && delete update[k]);

  let settings = await Settings.findOne();
  if (!settings) settings = await Settings.create(update);
  else { Object.assign(settings, update); await settings.save(); }
  res.json(settings);
});

/* POST /api/admin/students/manual — register a walk-in / cash-paying student,
   with full parity to the online application form plus financial tracking. */
router.post('/students/manual', requireAuth, requireRole('admin'), upload.single('passportPhoto'), async (req, res) => {
  const b = req.body;
  const name = nameFrom(b);
  if (name.error) return res.status(400).json({ error: name.error });
  if (!b.email || !b.course) {
    return res.status(400).json({ error: 'Email and course are required.' });
  }

  const existing = await User.findOne({ email: b.email.toLowerCase().trim() });
  if (existing) return res.status(409).json({ error: 'A student with that email already exists.' });

  const isOld = b.enrollmentType === 'old';
  const finalPasskey = b.passkey && b.passkey.length >= 8 ? b.passkey : generatePasskey();
  const passwordHash = await bcrypt.hash(finalPasskey, 10);

  const courseCost = Number(b.courseCost) || 0;
  const amountPaid = Number(b.amountPaid) || 0;

  const application = await Application.create({
    ...name, email: b.email, phone: b.phone, dob: b.dob, gender: b.gender,
    nationality: b.nationality, state: b.state, lga: b.lga, address: b.address, nin: b.nin,
    qualification: b.qualification, goal: b.goal, course: b.course,
    deliveryMode: b.deliveryMode === 'physical' ? 'physical' : 'online',
    passportPhotoName: req.file ? req.file.originalname : '',
    passportPhotoUrl: req.file ? req.file.url : '',
    status: 'enrolled', source: 'manual', enrollmentType: isOld ? 'old' : 'new',
    currentStage: isOld ? (b.currentStage || '') : '',
    courseCost,
    officialEmail: b.email, passkey: finalPasskey, approvedAt: new Date(), paidAt: new Date()
  });

  const user = await User.create({
    email: b.email.toLowerCase().trim(), passwordHash, role: 'student',
    name: name.fullName, applicationId: application._id
  });
  application.userId = user._id;
  await application.save();

  if (amountPaid > 0) {
    await Payment.create({
      studentName: name.fullName, studentEmail: b.email, course: b.course,
      amount: amountPaid, method: 'cash',
      applicationId: application._id, recordedByAdminName: req.user.name
    });
  }

  res.status(201).json({ success: true, officialEmail: b.email, passkey: finalPasskey });
});

/* ---------- Instructors (minimal real version — mirrors student manual reg) ---------- */
router.get('/instructors', requireAuth, requireRole('admin'), async (req, res) => {
  const instructors = await User.find({ role: 'instructor' }).select('-passwordHash').sort({ createdAt: -1 });
  res.json(instructors);
});

/* PATCH /api/admin/instructors/:id/status — { status: 'active' | 'suspended' }
   Pausing blocks login straight away (see requireAuth); resuming restores it. */
router.patch('/instructors/:id/status', requireAuth, requireRole('admin'), async (req, res) => {
  const status = req.body?.status;
  if (!['active', 'suspended'].includes(status)) return res.status(400).json({ error: 'Status must be active or suspended.' });
  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'instructor' },
    { status, suspendedAt: status === 'suspended' ? new Date() : null },
    { new: true }
  ).select('-passwordHash');
  if (!user) return res.status(404).json({ error: 'Tutor not found.' });
  res.json(user);
});

/* DELETE /api/admin/instructors/:id — permanently removes the tutor's login
   and their private chats. Course content, grades and attendance they
   recorded stay (they belong to the school and the students). */
router.delete('/instructors/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: 'instructor' });
  if (!user) return res.status(404).json({ error: 'Tutor not found.' });
  const Conversation = require('../models/Conversation');
  const Message = require('../models/Message');
  const convs = await Conversation.find({ instructorId: user._id }).select('_id');
  const removedMessages = (await Message.deleteMany({ conversationId: { $in: convs.map(c => c._id) } })).deletedCount;
  await Conversation.deleteMany({ instructorId: user._id });
  await require('../models/Review').deleteOne({ userId: user._id });
  await user.deleteOne();
  res.json({ success: true, removedConversations: convs.length, removedMessages });
});

/* PUT /api/admin/instructors/:id — { assignedCourses: [course titles], name? } */
router.put('/instructors/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: 'instructor' });
  if (!user) return res.status(404).json({ error: 'Tutor not found.' });
  const b = req.body || {};
  if (b.assignedCourses !== undefined) {
    if (!Array.isArray(b.assignedCourses)) return res.status(400).json({ error: 'assignedCourses must be a list of course titles.' });
    const titles = [...new Set(b.assignedCourses.map(String))];
    const found = await Course.find({ title: { $in: titles } }).select('title');
    if (found.length !== titles.length) return res.status(400).json({ error: 'One or more of those courses no longer exist.' });
    user.assignedCourses = titles;
  }
  if (b.name && String(b.name).trim()) user.name = String(b.name).trim().slice(0, 120);
  if (b.department !== undefined) user.department = String(b.department).trim().slice(0, 120);
  if (b.phone !== undefined) user.phone = String(b.phone).trim().slice(0, 40);
  await user.save();
  const out = user.toObject(); delete out.passwordHash;
  res.json(out);
});

router.post('/instructors', requireAuth, requireRole('admin'), async (req, res) => {
  const b = req.body;
  if (!b.name || !b.email) return res.status(400).json({ error: 'Name and email are required.' });

  const existing = await User.findOne({ email: b.email.toLowerCase().trim() });
  if (existing) return res.status(409).json({ error: 'An account with that email already exists.' });

  const finalPasskey = b.passkey && b.passkey.length >= 8 ? b.passkey : generatePasskey();
  const passwordHash = await bcrypt.hash(finalPasskey, 10);
  let assignedCourses = [];
  if (Array.isArray(b.assignedCourses) && b.assignedCourses.length) {
    const found = await Course.find({ title: { $in: b.assignedCourses.map(String) } }).select('title');
    assignedCourses = found.map(c => c.title);
  }
  const user = await User.create({
    email: b.email.toLowerCase().trim(), passwordHash, role: 'instructor', name: String(b.name).trim().slice(0, 120), assignedCourses,
    department: String(b.department || '').trim().slice(0, 120), phone: String(b.phone || '').trim().slice(0, 40)
  });

  res.status(201).json({ success: true, officialEmail: user.email, passkey: finalPasskey });
});

/* ---------- The school's test student account ----------
   One student login the school uses to check courses as a student would.
   It can switch to any course (live or draft) and is never counted or
   listed as a student anywhere. The admin sets its password here. */
const testView = async user => {
  const app = user && await Application.findById(user.applicationId).select('course testUnlockAll');
  return user ? { exists: true, name: user.name, email: user.email, course: app?.course || '', unlockAll: !!app?.testUnlockAll, createdAt: user.createdAt } : { exists: false };
};

router.get('/test-student', requireAuth, requireRole('admin'), async (req, res) => {
  res.json(await testView(await User.findOne({ isTest: true })));
});

/* PUT /api/admin/test-student — { name, email, password } creates it, or changes its details */
router.put('/test-student', requireAuth, requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim() || 'Test Student';
  const email = String(b.email || '').toLowerCase().trim();
  const password = String(b.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email for the test account.' });
  if (name.length > 80) return res.status(400).json({ error: 'That name is too long.' });
  let user = await User.findOne({ isTest: true });
  if (!user && password.length < 8) return res.status(400).json({ error: 'Choose a password of at least 8 characters.' });
  if (password && password.length < 8) return res.status(400).json({ error: 'The new password must be at least 8 characters.' });
  const clash = await User.findOne({ email, ...(user ? { _id: { $ne: user._id } } : {}) });
  if (clash) return res.status(409).json({ error: 'Another account already uses that email.' });

  if (!user) {
    const first = await Course.findOne({ status: 'published' }).sort({ title: 1 }) || await Course.findOne().sort({ title: 1 });
    const app = await Application.create({
      fullName: name, email, course: first?.title || '', status: 'enrolled', source: 'manual',
      isTest: true, testUnlockAll: true, approvedAt: new Date()
    });
    user = await User.create({ email, name, role: 'student', isTest: true, applicationId: app._id, passwordHash: await bcrypt.hash(password, 10) });
    app.userId = user._id;
    await app.save();
  } else {
    user.name = name; user.email = email;
    if (password) user.passwordHash = await bcrypt.hash(password, 10);
    user.status = 'active';
    await user.save();
    await Application.updateOne({ _id: user.applicationId }, { fullName: name, email });
  }
  forgetTestIds();
  res.json(await testView(user));
});

/* DELETE /api/admin/test-student — removes the test account and everything it did */
router.delete('/test-student', requireAuth, requireRole('admin'), async (req, res) => {
  const user = await User.findOne({ isTest: true });
  if (!user) return res.json({ exists: false });
  const appId = user.applicationId;
  const del = (name, filter) => require(`../models/${name}`).deleteMany(filter);
  await Promise.all([
    del('ExamAttempt', { userId: user._id }), del('QuizAttempt', { applicationId: appId }),
    del('AssignmentSubmission', { $or: [{ userId: user._id }, { applicationId: appId }] }),
    del('Attendance', { applicationId: appId }),
    del('PracticeWork', { userId: user._id }), del('Review', { userId: user._id }),
    Application.deleteOne({ _id: appId }), user.deleteOne()
  ]);
  forgetTestIds();
  res.json({ exists: false });
});

module.exports = router;
