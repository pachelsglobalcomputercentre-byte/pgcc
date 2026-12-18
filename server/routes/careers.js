const express = require('express');
const rateLimit = require('express-rate-limit');
const Position = require('../models/Position');
const JobApplication = require('../models/JobApplication');
const { requireAuth, requireRole } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { sendJobApplicationNotification, sendJobApplicationReceived } = require('../utils/mailer');
const { nameFrom } = require('../utils/names');

const router = express.Router();
const admin = [requireAuth, requireRole('admin')];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DOC_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
];
const FILE_RULES = {
  passport: { label: 'Passport photograph', types: ['image/jpeg', 'image/png'], typesHint: 'must be a JPG or PNG image', maxBytes: 2 * 1024 * 1024 },
  cv: { label: 'CV', types: DOC_TYPES, typesHint: 'must be a PDF or Word document', maxBytes: 5 * 1024 * 1024 },
  letter: { label: 'Application letter', types: DOC_TYPES, typesHint: 'must be a PDF or Word document', maxBytes: 5 * 1024 * 1024 }
};

/** An open position whose deadline (if any) hasn't passed yet. */
function isAccepting(p) {
  if (!p || p.status !== 'open') return false;
  if (!p.deadline) return true;
  const end = new Date(p.deadline);
  end.setHours(23, 59, 59, 999);
  return end >= new Date();
}

function cleanPosition(body) {
  const b = body || {};
  const out = {};
  ['title', 'department', 'location', 'employmentType', 'description', 'requirements'].forEach(k => {
    if (b[k] !== undefined) out[k] = String(b[k]).trim();
  });
  if (b.type !== undefined) out.type = b.type === 'it' ? 'it' : 'job';
  if (b.status !== undefined) out.status = b.status === 'closed' ? 'closed' : 'open';
  if (b.deadline !== undefined) out.deadline = b.deadline ? new Date(b.deadline) : null;
  if (out.deadline && isNaN(out.deadline)) delete out.deadline;
  return out;
}

/* ================= PUBLIC ================= */

/* GET /api/careers/positions — open positions for the home page */
router.get('/positions', async (req, res) => {
  const positions = await Position.find({ status: 'open' }).sort({ createdAt: -1 });
  res.json(positions.filter(isAccepting));
});

// Applying is public, so keep a lid on how often one connection can submit.
// Only successful submissions count toward the first limit, so a genuine
// applicant fixing mistakes isn't locked out; the second caps raw attempts.
const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 6,
  skipFailedRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many applications from this connection — please try again later.' }
});
const attemptLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: false,
  legacyHeaders: false,
  message: { error: 'Too many attempts from this connection — please try again later.' }
});

/* Cheap checks that don't need the files, run BEFORE anything is uploaded
   to storage — so a bad request never leaves orphaned files behind. */
async function precheck(req, res, next) {
  const b = req.body || {};
  if (b.website) return res.status(201).json({ success: true }); // honeypot: bots fill hidden fields

  const position = b.positionId && /^[a-f0-9]{24}$/i.test(b.positionId) ? await Position.findById(b.positionId) : null;
  if (!isAccepting(position)) return res.status(400).json({ error: 'This position is no longer accepting applications.' });

  const name = nameFrom(b);
  if (name.error) return res.status(400).json({ error: name.error });
  req.applicantName = name;
  const required = { email: 'email address', phone: 'phone number', gender: 'gender', dob: 'date of birth', stateOfOrigin: 'state of origin', address: 'address' };
  if (position.type === 'it') Object.assign(required, { institution: 'institution', courseOfStudy: 'course of study', level: 'level', itDuration: 'IT duration' });
  else Object.assign(required, { qualification: 'highest qualification' });
  for (const [k, label] of Object.entries(required)) {
    if (!String(b[k] || '').trim()) return res.status(400).json({ error: `Please enter your ${label}.` });
  }
  if (!EMAIL_RE.test(String(b.email).trim())) return res.status(400).json({ error: 'Please enter a valid email address.' });
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === 'string' && v.length > (k === 'letterText' ? 8000 : 500)) return res.status(400).json({ error: `The ${k} field is too long.` });
  }

  const files = req.files || {};
  if (!files.passport?.[0]) return res.status(400).json({ error: 'Please attach your passport photograph.' });
  if (!files.cv?.[0]) return res.status(400).json({ error: 'Please attach your CV.' });
  if (!files.letter?.[0] && String(b.letterText || '').trim().length < 30) {
    return res.status(400).json({ error: 'Please attach your application letter, or type it in the box (at least a few sentences).' });
  }

  const dup = await JobApplication.findOne({ positionId: position._id, email: String(b.email).trim().toLowerCase() });
  if (dup) return res.status(409).json({ error: 'You have already applied for this position with this email address.' });

  req.position = position;
  next();
}

/* POST /api/careers/apply — multipart form with passport, cv, letter files */
const [parseFiles, storeFiles] = upload.fields(
  [{ name: 'passport', maxCount: 1 }, { name: 'cv', maxCount: 1 }, { name: 'letter', maxCount: 1 }],
  FILE_RULES
);
// Order: parse → validate fields/files → store files → save record.
// storeFiles re-checks the file rules before uploading anything.
router.post('/apply', attemptLimiter, applyLimiter, parseFiles, precheck, storeFiles, async (req, res) => {
  const b = req.body;
  const f = req.files;
  const p = req.position;
  const pick = k => String(b[k] || '').trim();

  const application = await JobApplication.create({
    positionId: p._id,
    positionTitle: p.title,
    applicantType: p.type,
    ...req.applicantName,
    email: pick('email').toLowerCase(),
    phone: pick('phone'),
    gender: pick('gender'),
    dob: pick('dob'),
    stateOfOrigin: pick('stateOfOrigin'),
    address: pick('address'),
    ...(p.type === 'it'
      ? { institution: pick('institution'), courseOfStudy: pick('courseOfStudy'), level: pick('level'), itDuration: pick('itDuration'), startDate: pick('startDate') }
      : { qualification: pick('qualification'), yearsExperience: pick('yearsExperience') }),
    passportUrl: f.passport[0].url,
    cvUrl: f.cv[0].url,
    cvName: f.cv[0].originalname,
    letterUrl: f.letter?.[0]?.url || '',
    letterName: f.letter?.[0]?.originalname || '',
    letterText: f.letter?.[0] ? '' : pick('letterText')
  });

  // Saved either way; a failed email must not tell the applicant it was lost.
  try { await sendJobApplicationNotification(application); }
  catch (err) { console.error('Job application notification email failed:', err.message); }
  try { await sendJobApplicationReceived(application); }
  catch (err) { console.error('Job application confirmation email failed:', err.message); }

  res.status(201).json({ success: true });
});

/* ================= ADMIN: POSITIONS ================= */

router.get('/positions/all', admin, async (req, res) => {
  const positions = await Position.find().sort({ createdAt: -1 }).lean();
  const counts = await JobApplication.aggregate([{ $group: { _id: '$positionId', total: { $sum: 1 }, fresh: { $sum: { $cond: [{ $eq: ['$status', 'new'] }, 1, 0] } } } }]);
  const byId = Object.fromEntries(counts.map(c => [String(c._id), c]));
  res.json(positions.map(p => ({ ...p, applicants: byId[String(p._id)]?.total || 0, newApplicants: byId[String(p._id)]?.fresh || 0, accepting: isAccepting(p) })));
});

router.post('/positions', admin, async (req, res) => {
  const data = cleanPosition(req.body);
  if (!data.title) return res.status(400).json({ error: 'A position title is required.' });
  const position = await Position.create(data);
  res.status(201).json(position);
});

router.put('/positions/:id', admin, async (req, res) => {
  const data = cleanPosition(req.body);
  if (data.title === '') return res.status(400).json({ error: 'A position title is required.' });
  const position = await Position.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
  if (!position) return res.status(404).json({ error: 'Position not found.' });
  res.json(position);
});

router.delete('/positions/:id', admin, async (req, res) => {
  const applicants = await JobApplication.countDocuments({ positionId: req.params.id });
  if (applicants && req.query.force !== 'true') {
    return res.status(409).json({ error: `This position has ${applicants} applicant(s). Close it instead, or delete their applications first.` });
  }
  const position = await Position.findByIdAndDelete(req.params.id);
  if (!position) return res.status(404).json({ error: 'Position not found.' });
  res.json({ success: true });
});

/* ================= ADMIN: APPLICATIONS ================= */

router.get('/applications', admin, async (req, res) => {
  const filter = {};
  if (req.query.positionId) filter.positionId = req.query.positionId;
  const applications = await JobApplication.find(filter).sort({ createdAt: -1 }).limit(1000);
  res.json(applications);
});

router.patch('/applications/:id', admin, async (req, res) => {
  const update = {};
  const { status, adminNote } = req.body || {};
  if (status !== undefined) {
    if (!['new', 'reviewed', 'shortlisted', 'rejected', 'hired'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    update.status = status;
  }
  if (adminNote !== undefined) update.adminNote = String(adminNote).slice(0, 2000);
  const application = await JobApplication.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!application) return res.status(404).json({ error: 'Application not found.' });
  res.json(application);
});

router.delete('/applications/:id', admin, async (req, res) => {
  const application = await JobApplication.findByIdAndDelete(req.params.id);
  if (!application) return res.status(404).json({ error: 'Application not found.' });
  res.json({ success: true });
});

module.exports = router;
