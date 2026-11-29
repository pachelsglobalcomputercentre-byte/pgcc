const express = require('express');
const Course = require('../models/Course');
const { requireAuth, requireRole } = require('../middleware/auth');
const jwt = require('jsonwebtoken');
const upload = require('../middleware/upload');
const { DOCX_MIME, isDocxName, stripPrivateCourseContent } = require('../utils/lessonFiles');

const router = express.Router();

/* ---------- Public: only PUBLISHED courses (marketing site + admission form) ---------- */
// Public responses never include lesson files/links or quiz answers —
// those are only for the admin editor and (file-less) enrolled students.
router.get('/', async (req, res) => {
  const filter = { status: 'published' };
  if (req.query.deliveryMode === 'online' || req.query.deliveryMode === 'physical') filter.deliveryMode = req.query.deliveryMode;
  const courses = await Course.find(filter).sort({ createdAt: -1 });
  res.json(courses.map(c => stripPrivateCourseContent(c.toObject())));
});

function isAdminRequest(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return false;
  try { return jwt.verify(header.slice(7), process.env.JWT_SECRET).role === 'admin'; }
  catch { return false; }
}

/* ---------- Admin: every course regardless of status, with a clear badge in the UI ---------- */
router.get('/admin/all', requireAuth, requireRole('admin'), async (req, res) => {
  const courses = await Course.find().sort({ updatedAt: -1 });
  res.json(courses);
});

router.get('/:id', async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (isAdminRequest(req)) return res.json(course);
  if (course.status !== 'published') return res.status(404).json({ error: 'Course not found.' });
  res.json(stripPrivateCourseContent(course.toObject()));
});

/* ---------- Admin: create / edit / delete ----------
   Every create or edit reverts status to 'draft' — nothing reaches
   students or the public site until the admin explicitly publishes it. */
router.post('/', requireAuth, requireRole('admin'), upload.single('image'), async (req, res) => {
  const b = req.body;
  if (!b.title) return res.status(400).json({ error: 'Course title is required.' });
  const course = await Course.create({
    title: b.title, category: b.category, level: b.level, duration: b.duration,
    price: b.price, description: b.description, deliveryMode: b.deliveryMode === 'physical' ? 'physical' : 'online',
    image: req.file ? req.file.url : (b.image || ''),
    status: 'draft'
  });
  res.status(201).json(course);
});

router.put('/:id', requireAuth, requireRole('admin'), upload.single('image'), async (req, res) => {
  const b = req.body;
  const update = {
    title: b.title, category: b.category, level: b.level, duration: b.duration,
    price: b.price, description: b.description, status: 'draft'
  };
  if (b.deliveryMode) update.deliveryMode = b.deliveryMode === 'physical' ? 'physical' : 'online';
  if (b.moduleWeight !== undefined) update.moduleWeight = Number(b.moduleWeight);
  if (b.examWeight !== undefined) update.examWeight = Number(b.examWeight);
  if (req.file) update.image = req.file.url;
  else if (b.image) update.image = b.image;

  const course = await Course.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  res.json(course);
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findByIdAndDelete(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  res.json({ success: true });
});

/* POST /:id/publish — the explicit approval step. Only this makes a
   course (and any pending edits to it) visible to students/the public. */
router.post('/:id/publish', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findByIdAndUpdate(req.params.id, { status: 'published' }, { new: true });
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  res.json(course);
});

router.post('/:id/unpublish', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findByIdAndUpdate(req.params.id, { status: 'draft' }, { new: true });
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  res.json(course);
});

/* ---------- Admin: modules (also revert the course to draft) ---------- */
router.post('/:id/modules', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  course.modules.push({
    title: req.body.title || 'Untitled Module',
    order: course.modules.length,
    unlockWeek: Number(req.body.unlockWeek) || 1
  });
  course.status = 'draft';
  await course.save();
  res.status(201).json(course);
});

router.put('/:id/modules/:moduleId', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  if (req.body.title) mod.title = req.body.title;
  if (req.body.unlockWeek !== undefined) mod.unlockWeek = Number(req.body.unlockWeek) || 1;
  course.status = 'draft';
  await course.save();
  res.json(course);
});

router.delete('/:id/modules/:moduleId', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  course.modules.id(req.params.moduleId)?.deleteOne();
  course.status = 'draft';
  await course.save();
  res.json(course);
});

/* ---------- Admin: module quiz (question pool, shuffled per attempt) ---------- */
router.get('/:id/modules/:moduleId/quiz', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  res.json(mod.quiz || { enabled: false, questionPool: [], questionsPerAttempt: 10, passScore: 80 });
});

router.put('/:id/modules/:moduleId/quiz', requireAuth, requireRole('admin'), async (req, res) => {
  const { enabled, questionPool, questionsPerAttempt, passScore } = req.body;
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });

  if (Array.isArray(questionPool)) {
    for (const q of questionPool) {
      if (!q.questionText || !Array.isArray(q.options) || q.options.length !== 4 || q.correctIndex === undefined) {
        return res.status(400).json({ error: 'Every quiz question needs text, exactly 4 options, and a correct answer.' });
      }
    }
  }

  mod.quiz = {
    enabled: !!enabled,
    questionPool: Array.isArray(questionPool) ? questionPool : (mod.quiz?.questionPool || []),
    questionsPerAttempt: questionsPerAttempt ? Number(questionsPerAttempt) : (mod.quiz?.questionsPerAttempt || 10),
    passScore: passScore ? Number(passScore) : (mod.quiz?.passScore || 80)
  };
  course.status = 'draft';
  await course.save();
  res.json(mod.quiz);
});

/* ---------- Admin: lessons (accepts an optional file upload for pdf/doc/zip/ppt types) ---------- */
const [parseLessonFile, storeLessonFile] = upload.single('file');
// Word lessons must be .docx (the modern format the student viewer can
// draw). Checked before anything is uploaded to storage.
function checkLessonFile(req, res, next) {
  if (req.body?.contentType === 'doc' && req.file && !(req.file.mimetype === DOCX_MIME || isDocxName(req.file.originalname))) {
    return res.status(400).json({ error: 'Word lessons must be a .docx file. Open old .doc files in Word and use "Save As" → Word Document (.docx).' });
  }
  next();
}
const lessonUpload = [parseLessonFile, checkLessonFile, storeLessonFile];

router.post('/:id/modules/:moduleId/lessons', requireAuth, requireRole('admin'), lessonUpload, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });

  const b = req.body;
  mod.lessons.push({
    title: b.title || 'Untitled Lesson',
    order: mod.lessons.length,
    contentType: b.contentType || 'text',
    richTextHtml: b.richTextHtml || '',
    videoUrl: b.videoUrl || '',
    fileUrl: req.file ? req.file.url : '',
    fileName: req.file ? req.file.originalname : ''
  });
  course.status = 'draft';
  await course.save();
  res.status(201).json(course);
});

router.put('/:id/modules/:moduleId/lessons/:lessonId', requireAuth, requireRole('admin'), lessonUpload, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  const lesson = mod.lessons.id(req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });

  const b = req.body;
  if (b.title) lesson.title = b.title;
  if (b.contentType) lesson.contentType = b.contentType;
  if (b.richTextHtml !== undefined) lesson.richTextHtml = b.richTextHtml;
  if (b.videoUrl !== undefined) lesson.videoUrl = b.videoUrl;
  if (req.file) { lesson.fileUrl = req.file.url; lesson.fileName = req.file.originalname; }
  if (lesson.contentType === 'doc' && lesson.fileUrl && !isDocxName(lesson.fileName) && !isDocxName(lesson.fileUrl)) {
    return res.status(400).json({ error: 'This lesson\'s current file is not a .docx — upload a .docx file to make it a Word lesson.' });
  }

  course.status = 'draft';
  await course.save();
  res.json(course);
});

router.delete('/:id/modules/:moduleId/lessons/:lessonId', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  mod.lessons.id(req.params.lessonId)?.deleteOne();
  course.status = 'draft';
  await course.save();
  res.json(course);
});

module.exports = router;
