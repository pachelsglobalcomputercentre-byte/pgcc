require('dotenv').config();
require('express-async-errors'); // Express 4 doesn't catch errors thrown inside async routes: without this, one bad request can crash the whole server (the browser then just shows "Failed to fetch")
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const connectDB = require('./db');

const applicationsRoutes = require('./routes/applications');
const authRoutes = require('./routes/auth');
const paymentsRoutes = require('./routes/payments');
const coursesRoutes = require('./routes/courses');
const announcementsRoutes = require('./routes/announcements');
const adminRoutes = require('./routes/admin');
const studentRoutes = require('./routes/student');
const examsRoutes = require('./routes/exams');
const assignmentsRoutes = require('./routes/assignments');
const broadcastRoutes = require('./routes/broadcast');
const contactRoutes = require('./routes/contact');
const careersRoutes = require('./routes/careers');
const instructorRoutes = require('./routes/instructor');
const messagesRoutes = require('./routes/messages');
const siteRoutes = require('./routes/site');
const reviewsRoutes = require('./routes/reviews');

const app = express();

// Render sits the app behind a proxy; without this every visitor looks like
// the same IP to the rate limiters, so they'd all share one small quota.
app.set('trust proxy', 1);

const allowedOrigins = (process.env.CLIENT_ORIGIN || '*').split(',').map(s => s.trim());
app.use(cors({
  origin: allowedOrigins.includes('*') ? true : allowedOrigins
}));
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // uploaded images/PDFs are fetched from the GitHub Pages frontend, a different origin
  contentSecurityPolicy: false // this is a pure JSON/file API, not an HTML-serving app — CSP has nothing to protect here
}));

// A generous baseline limit across the whole API, so no single client can
// hammer the server. Login and application-submission have their own
// stricter limits layered on top of this.
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false
}));

// Edited Word lessons are sent as HTML with embedded images, so that one
// route accepts a much larger body than the default 100kb.
app.use(/^\/api\/courses\/[^/]+\/modules\/[^/]+\/lessons\/[^/]+\/content$/, express.json({ limit: '15mb' }));
// A student's practice code (three boxes of up to 50 KB) can pass the default too.
app.use(/^\/api\/student\/practice\/[^/]+$/, express.json({ limit: '400kb' }));
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/', (req, res) => res.json({ ok: true, service: 'PGCC Institute API' }));
app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.use('/api/applications', applicationsRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/courses', coursesRoutes);
app.use('/api/announcements', announcementsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/exams', examsRoutes);
app.use('/api/assignments', assignmentsRoutes);
app.use('/api/admin/broadcast', broadcastRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/careers', careersRoutes);
app.use('/api/instructor', instructorRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/site', siteRoutes);
app.use('/api/reviews', reviewsRoutes);

app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => {
  if (err.name === 'MulterError' || err.message === 'Unsupported file type.') {
    return res.status(400).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET is not set. Add it in your environment variables — without it nobody can log in.');
  process.exit(1);
}

connectDB().then(() => {
  app.listen(PORT, () => console.log(`✓ PGCC Institute API running on port ${PORT}`));
});
