const express = require('express');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Course = require('../models/Course');
const Application = require('../models/Application');
const Position = require('../models/Position');
const Settings = require('../models/Settings');
const GalleryPhoto = require('../models/GalleryPhoto');
const Subscriber = require('../models/Subscriber');
const upload = require('../middleware/upload');
const { outcomes, activeReviews, studentRating } = require('../utils/schoolStats');
const { requireAuth, requireRole } = require('../middleware/auth');

/* =========================================================
   PUBLIC WEBSITE DATA — live figures for the marketing pages.
   Totals, the school's own contact details, and its tutors
   (name, photo, department, courses). Never student details.
   ========================================================= */
const router = express.Router();
const admin = [requireAuth, requireRole('admin')];
// Same rule as the Careers list: open until the end of its deadline day.
const isAccepting = p => !p.deadline || new Date(p.deadline).setHours(23, 59, 59, 999) >= Date.now();
const isId = id => /^[a-f0-9]{24}$/i.test(String(id));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* GET /api/site — { stats, school } */
router.get('/', async (req, res) => {
  const [students, tutors, courses, positions, outcome, reviews, settings] = await Promise.all([
    Application.countDocuments({ status: 'enrolled', isTest: { $ne: true } }),
    User.countDocuments({ role: 'instructor', status: { $ne: 'suspended' } }),
    Course.find({ status: 'published' }).select('modules.lessons._id'),
    Position.find({ status: 'open' }).select('deadline'),
    outcomes(),
    activeReviews(),
    Settings.findOne().select('address phone email')
  ]);
  res.json({
    // rating / completionRate are null until there is something to work from.
    stats: {
      students, tutors, courses: courses.length,
      modules: courses.reduce((n, c) => n + c.modules.length, 0),
      lessons: courses.reduce((n, c) => n + c.modules.reduce((k, m) => k + m.lessons.length, 0), 0),
      positions: positions.filter(isAccepting).length,
      graduates: outcome.graduates, completionRate: outcome.completionRate, rating: studentRating(reviews)
    },
    // Blank until the admin fills in Website Settings; pages then keep their own text.
    school: { address: settings?.address || '', phone: settings?.phone || '', email: settings?.email || '' }
  });
});

/* GET /api/site/tutors — the About page's faculty: every active tutor's name,
   photo, department and published courses. Never an email, phone or id. */
router.get('/tutors', async (req, res) => {
  const [tutors, courses] = await Promise.all([
    User.find({ role: 'instructor', status: { $ne: 'suspended' } }).select('name profileImage department assignedCourses').sort({ name: 1 }),
    Course.find({ status: 'published' }).select('title')
  ]);
  const live = new Set(courses.map(c => c.title));
  res.json(tutors.map(t => ({
    name: t.name, photo: t.profileImage || '', department: t.department || '',
    courses: (t.assignedCourses || []).filter(c => live.has(c))
  })));
});

/* ---------- Gallery ---------- */
router.get('/gallery', async (req, res) => {
  res.json(await GalleryPhoto.find().sort({ createdAt: -1 }).limit(200).select('imageUrl caption createdAt'));
});

router.post('/gallery', ...admin, ...upload.array('photos', 20, {
  photos: { label: 'Photo', types: ['image/jpeg', 'image/png', 'image/webp'], typesHint: 'must be a JPG, PNG or WebP image', maxBytes: 8 * 1024 * 1024 }
}), async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one photo.' });
  const caption = String(req.body?.caption || '').trim().slice(0, 140);
  res.status(201).json(await GalleryPhoto.insertMany(req.files.map(f => ({ imageUrl: f.url, caption }))));
});

router.delete('/gallery/:id', ...admin, async (req, res) => {
  const photo = isId(req.params.id) ? await GalleryPhoto.findByIdAndDelete(req.params.id) : null;
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });
  res.json({ success: true });
});

/* ---------- Newsletter ---------- */
const subscribeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many sign-ups from this connection — please try again later.' }
});

router.post('/subscribe', subscribeLimiter, async (req, res) => {
  if (req.body?.website) return res.status(201).json({ success: true }); // spam trap
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) return res.status(400).json({ error: 'Please enter a valid email address.' });
  // Same answer whether or not the address was already on the list.
  try { await Subscriber.updateOne({ email }, { $setOnInsert: { email, createdAt: new Date() } }, { upsert: true }); }
  catch (err) { if (err.code !== 11000) throw err; }
  res.status(201).json({ success: true });
});

router.get('/subscribers', ...admin, async (req, res) => {
  res.json(await Subscriber.find().sort({ createdAt: -1 }).limit(5000));
});

router.delete('/subscribers/:id', ...admin, async (req, res) => {
  const sub = isId(req.params.id) ? await Subscriber.findByIdAndDelete(req.params.id) : null;
  if (!sub) return res.status(404).json({ error: 'Subscriber not found.' });
  res.json({ success: true });
});

module.exports = router;
