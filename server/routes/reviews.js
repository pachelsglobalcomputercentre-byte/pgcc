const express = require('express');
const rateLimit = require('express-rate-limit');
const Review = require('../models/Review');
const User = require('../models/User');
const Application = require('../models/Application');
const { requireAuth, requireRole } = require('../middleware/auth');
const { activeReviews, studentRating } = require('../utils/schoolStats');

/* Ratings and comments about the school, written by students and tutors in
   their portals. They appear on the website straight away; the admin can
   hide or delete one. Public answers carry only a name, role and
   course/department — never an email or photo. */
const router = express.Router();
const admin = [requireAuth, requireRole('admin')];
const writer = [requireAuth, requireRole(['student', 'instructor'])];
const isId = id => /^[a-f0-9]{24}$/i.test(String(id));

const detail = u => (u.role === 'instructor' ? (u.department || (u.assignedCourses || []).join(', ')) : (u.applicationId?.course || ''));

/* GET /api/reviews — for the website. `any` tells the page that real comments
   exist, so its placeholder people must go (even if all are hidden). */
router.get('/', async (req, res) => {
  const list = await activeReviews();
  res.json({
    any: list.length > 0,
    rating: studentRating(list),
    reviews: list.filter(x => !x.review.hidden).slice(0, 30).map(({ review, user }) => ({
      name: user.name, role: review.role, detail: detail(user), rating: review.rating, comment: review.comment, date: review.updatedAt
    }))
  });
});

router.get('/mine', ...writer, async (req, res) => {
  res.json(await Review.findOne({ userId: req.user.uid }).select('rating comment hidden updatedAt'));
});

const saveLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => String(req.user.uid),
  message: { error: 'You have changed your comment many times — please try again later.' }
});

/* PUT /api/reviews/mine — { rating: 1-5, comment } (creates or replaces) */
router.put('/mine', ...writer, saveLimiter, async (req, res) => {
  const rating = Number(req.body?.rating);
  const comment = String(req.body?.comment || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Choose from 1 to 5 stars.' });
  if (comment.length < 10) return res.status(400).json({ error: 'Please write a little more (at least 10 characters).' });
  if (comment.length > 600) return res.status(400).json({ error: 'Comments can be up to 600 characters.' });
  if (req.user.role === 'student') {
    const me = await User.findById(req.user.uid).select('applicationId isTest');
    if (me?.isTest) return res.status(403).json({ error: 'The test account can\'t rate the school — reviews go on the public website.' });
    const app = me?.applicationId ? await Application.findById(me.applicationId).select('status') : null;
    if (!app || app.status !== 'enrolled') return res.status(403).json({ error: 'You can rate the school once you are enrolled.' });
  }
  // An edit does not bring back a comment the admin has hidden.
  const review = await Review.findOneAndUpdate(
    { userId: req.user.uid },
    { $set: { rating, comment, role: req.user.role, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
    { new: true, upsert: true, runValidators: true }
  ).select('rating comment hidden updatedAt');
  res.json(review);
});

router.delete('/mine', ...writer, async (req, res) => {
  await Review.deleteOne({ userId: req.user.uid });
  res.json({ success: true });
});

/* ---------- Admin ---------- */
router.get('/all', ...admin, async (req, res) => {
  const list = await activeReviews();
  res.json({
    rating: studentRating(list),
    reviews: list.map(({ review: r, user }) => ({ _id: r._id, name: user.name, email: user.email, role: r.role, detail: detail(user), rating: r.rating, comment: r.comment, hidden: r.hidden, updatedAt: r.updatedAt }))
  });
});

router.patch('/:id', ...admin, async (req, res) => {
  if (typeof req.body?.hidden !== 'boolean') return res.status(400).json({ error: 'hidden must be true or false.' });
  const review = isId(req.params.id) ? await Review.findByIdAndUpdate(req.params.id, { hidden: req.body.hidden }, { new: true }) : null;
  if (!review) return res.status(404).json({ error: 'Comment not found.' });
  res.json(review);
});

router.delete('/:id', ...admin, async (req, res) => {
  const review = isId(req.params.id) ? await Review.findByIdAndDelete(req.params.id) : null;
  if (!review) return res.status(404).json({ error: 'Comment not found.' });
  res.json({ success: true });
});

module.exports = router;
