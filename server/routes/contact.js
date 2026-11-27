const express = require('express');
const rateLimit = require('express-rate-limit');
const ContactMessage = require('../models/ContactMessage');
const { requireAuth, requireRole } = require('../middleware/auth');
const { sendContactNotification, sendContactReply } = require('../utils/mailer');

const router = express.Router();

// Public form — limit how often one connection can post, to stop spam floods.
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many messages sent from this connection — please try again later, or call us directly.' }
});

const SUBJECTS = ['General Inquiry', 'Course Information', 'Admission Question', 'Portal / Technical Support', 'Partnership', 'Payment'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* POST /api/contact — public. Saves the message and emails the school. */
router.post('/', contactLimiter, async (req, res) => {
  const b = req.body || {};

  // Honeypot: a hidden field real visitors never see or fill in. Bots that
  // fill every field get a normal-looking success, but nothing is saved.
  if (b.website) return res.status(201).json({ success: true });

  const name = String(b.name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  const phone = String(b.phone || '').trim();
  const message = String(b.message || '').trim();
  const subject = SUBJECTS.includes(b.subject) ? b.subject : 'General Inquiry';

  if (!name || name.length > 120) return res.status(400).json({ error: 'Please enter your full name.' });
  if (!EMAIL_RE.test(email) || email.length > 200) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (phone.length > 40) return res.status(400).json({ error: 'That phone number looks too long.' });
  if (message.length < 5) return res.status(400).json({ error: 'Please write a short message.' });
  if (message.length > 5000) return res.status(400).json({ error: 'Your message is too long (5000 characters max).' });

  const saved = await ContactMessage.create({ name, email, phone, subject, message });

  // The message is saved either way; a failed notification email shouldn't
  // tell the visitor their message was lost.
  try {
    await sendContactNotification(saved);
  } catch (err) {
    console.error('Contact notification email failed:', err.message);
  }

  res.status(201).json({ success: true });
});

/* GET /api/contact — admin inbox, newest first */
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const messages = await ContactMessage.find().sort({ createdAt: -1 }).limit(500);
  res.json(messages);
});

/* PATCH /api/contact/:id — admin marks a message new/read */
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const { status } = req.body || {};
  if (!['new', 'read', 'replied'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const msg = await ContactMessage.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  res.json(msg);
});

/* POST /api/contact/:id/reply — admin replies by email from the dashboard */
router.post('/:id/reply', requireAuth, requireRole('admin'), async (req, res) => {
  const body = String(req.body?.body || '').trim();
  if (!body) return res.status(400).json({ error: 'Write a reply first.' });
  if (body.length > 10000) return res.status(400).json({ error: 'Reply is too long.' });

  const msg = await ContactMessage.findById(req.params.id);
  if (!msg) return res.status(404).json({ error: 'Message not found.' });

  try {
    await sendContactReply(msg, body);
  } catch (err) {
    console.error('Contact reply email failed:', err.message);
    return res.status(502).json({ error: 'The reply email could not be sent. Please try again shortly.' });
  }

  msg.replies.push({ body, sentByAdminName: req.user.name });
  msg.status = 'replied';
  await msg.save();
  res.json(msg);
});

/* DELETE /api/contact/:id — admin removes a message (e.g. spam) */
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const msg = await ContactMessage.findByIdAndDelete(req.params.id);
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  res.json({ success: true });
});

module.exports = router;
