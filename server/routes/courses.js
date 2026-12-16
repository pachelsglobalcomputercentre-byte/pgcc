const express = require('express');
const Course = require('../models/Course');
const { requireAuth, requireRole } = require('../middleware/auth');
const { requireCourseStaff, canManageCourse, editorStamp } = require('../utils/staff');
const jwt = require('jsonwebtoken');
const upload = require('../middleware/upload');
const LessonContent = require('../models/LessonContent');
const { DOCX_MIME, isDocxName, isWordLesson, readLessonFile, stripPrivateCourseContent, sanitizeLessonHtml, sanitizeLessonCss, MAX_CONTENT_BYTES } = require('../utils/lessonFiles');

// Lesson text and video links are shown inside students' pages, so they are
// cleaned on the way in: no scripts in text, and only https video links
// (a javascript: link in a video frame would run code in the student's browser).
const cleanLessonText = html => sanitizeLessonHtml(html || '');
function cleanVideoUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  return /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null;
}

/* Practice editor fields of a lesson form. Code is kept exactly as typed:
   it is only ever shown in a text box and run in the student's sandboxed
   practice frame, never inside the site's own pages. */
const PRACTICE_LIMIT = 50 * 1024; // per box
function practiceFrom(b, current = {}) {
  if (b.practiceEnabled === undefined) return null; // form without practice fields: leave as is
  const pick = (k, v) => (v === undefined ? (current[k] || '') : String(v));
  const p = {
    enabled: b.practiceEnabled === 'true' || b.practiceEnabled === true,
    instructions: pick('instructions', b.practiceInstructions).trim(),
    html: pick('html', b.practiceHtml), css: pick('css', b.practiceCss), js: pick('js', b.practiceJs)
  };
  if (['instructions', 'html', 'css', 'js'].some(k => p[k].length > PRACTICE_LIMIT)) return { error: 'Practice starter code is too long (50 KB per box at most).' };
  return p;
}

const router = express.Router();

/* ---------- Public: only PUBLISHED courses (marketing site + admission form) ---------- */
// Public responses never include lesson files/links or quiz answers —
// those are only for the admin editor and (file-less) enrolled students.
const courseMode = v => (v === 'physical' || v === 'both' ? v : 'online');

router.get('/', async (req, res) => {
  const filter = { status: 'published' };
  // ?deliveryMode=online / physical also lists the courses offered both ways.
  const q = req.query.deliveryMode;
  if (q === 'online' || q === 'physical') filter.deliveryMode = { $in: [q, 'both'] };
  else if (q === 'both') filter.deliveryMode = 'both';
  const courses = await Course.find(filter).sort({ createdAt: -1 });
  res.json(courses.map(c => stripPrivateCourseContent(c.toObject())));
});

/** Logged-in admin, or the tutor assigned to this course (full content incl. quiz answers). */
async function isStaffRequest(req, courseTitle) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return false;
  let user;
  try { user = jwt.verify(header.slice(7), process.env.JWT_SECRET); }
  catch { return false; }
  return canManageCourse(user, courseTitle);
}

/* ---------- Admin: every course regardless of status, with a clear badge in the UI ---------- */
router.get('/admin/all', requireAuth, requireRole('admin'), async (req, res) => {
  const courses = await Course.find().sort({ updatedAt: -1 });
  res.json(courses);
});

router.get('/:id', async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (await isStaffRequest(req, course.title)) return res.json(course);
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
    price: b.price, description: b.description, deliveryMode: courseMode(b.deliveryMode),
    codingCourse: b.codingCourse === 'true',
    image: req.file ? req.file.url : (b.image || ''),
    status: 'draft', lastEditedBy: editorStamp(req.user)
  });
  res.status(201).json(course);
});

router.put('/:id', requireAuth, requireRole('admin'), upload.single('image'), async (req, res) => {
  const b = req.body;
  const update = {
    title: b.title, category: b.category, level: b.level, duration: b.duration,
    price: b.price, description: b.description, status: 'draft', lastEditedBy: editorStamp(req.user)
  };
  if (b.deliveryMode) update.deliveryMode = courseMode(b.deliveryMode);
  if (b.codingCourse !== undefined) update.codingCourse = b.codingCourse === 'true';
  if (b.weightModules !== undefined || b.weightModuleExams !== undefined || b.weightFinalExam !== undefined) {
    const w = { modules: Number(b.weightModules), moduleExams: Number(b.weightModuleExams), finalExam: Number(b.weightFinalExam) };
    if (Object.values(w).some(v => !Number.isFinite(v) || v < 0 || v > 100)) return res.status(400).json({ error: 'Each grade weight must be a number from 0 to 100.' });
    if (w.modules + w.moduleExams + w.finalExam !== 100) return res.status(400).json({ error: `The three grade weights must add up to 100 (they add up to ${w.modules + w.moduleExams + w.finalExam}).` });
    update.gradeWeights = w;
  }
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
  const course = await Course.findByIdAndUpdate(req.params.id, { status: 'published', $unset: { lastEditedBy: 1 } }, { new: true });
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  res.json(course);
});

router.post('/:id/unpublish', requireAuth, requireRole('admin'), async (req, res) => {
  const course = await Course.findByIdAndUpdate(req.params.id, { status: 'draft' }, { new: true });
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  res.json(course);
});

/* ---------- Admin: modules (also revert the course to draft) ---------- */
router.post('/:id/modules', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  course.modules.push({
    title: req.body.title || 'Untitled Module',
    order: course.modules.length,
    unlockWeek: Number(req.body.unlockWeek) || 1
  });
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.status(201).json(course);
});

router.put('/:id/modules/:moduleId', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  if (req.body.title) mod.title = req.body.title;
  if (req.body.unlockWeek !== undefined) mod.unlockWeek = Number(req.body.unlockWeek) || 1;
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json(course);
});

router.delete('/:id/modules/:moduleId', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  course.modules.id(req.params.moduleId)?.deleteOne();
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json(course);
});

/* ---------- Admin: module quiz (question pool, shuffled per attempt) ---------- */
router.get('/:id/modules/:moduleId/quiz', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  res.json(mod.quiz || { enabled: false, questionPool: [], questionsPerAttempt: 10, passScore: 80 });
});

router.put('/:id/modules/:moduleId/quiz', requireAuth, requireCourseStaff, async (req, res) => {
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
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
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

/* PUT /:id/module-order — { moduleIds: [every module id of the course, in the new order] }
   Modules unlock one after another, so this also changes which module
   opens next for students. Their finished lessons and quiz passes are kept. */
router.put('/:id/module-order', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const ids = Array.isArray(req.body?.moduleIds) ? req.body.moduleIds.map(String) : null;
  const current = course.modules.map(m => String(m._id));
  if (!ids || ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every(id => current.includes(id))) {
    return res.status(400).json({ error: 'The module list has changed since you opened it — refresh and try again.' });
  }
  if (ids.every((id, i) => id === current[i])) return res.json(course); // nothing changed
  const byId = Object.fromEntries(course.modules.map(m => [String(m._id), m.toObject()]));
  course.modules = ids.map((id, i) => ({ ...byId[id], order: i }));
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json(course);
});

/* PUT /:id/modules/:moduleId/lesson-order — { lessonIds: [every lesson id of the module, in the new order] }
   (Its own path, so it can never be mistaken for ".../lessons/:lessonId".) */
router.put('/:id/modules/:moduleId/lesson-order', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  const ids = Array.isArray(req.body?.lessonIds) ? req.body.lessonIds.map(String) : null;
  const current = mod.lessons.map(l => String(l._id));
  // Must be exactly this module's lessons, each once — so nothing can be lost or duplicated.
  if (!ids || ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every(id => current.includes(id))) {
    return res.status(400).json({ error: 'The lesson list has changed since you opened it — refresh and try again.' });
  }
  if (ids.every((id, i) => id === current[i])) return res.json(course); // nothing changed
  const byId = Object.fromEntries(mod.lessons.map(l => [String(l._id), l.toObject()]));
  mod.lessons = ids.map((id, i) => ({ ...byId[id], order: i }));
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json(course);
});

router.post('/:id/modules/:moduleId/lessons', requireAuth, requireCourseStaff, lessonUpload, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });

  const b = req.body;
  const videoUrl = cleanVideoUrl(b.videoUrl);
  if (videoUrl === null) return res.status(400).json({ error: 'The video link must be a full https:// address (e.g. https://www.youtube.com/embed/...).' });
  const practice = practiceFrom(b);
  if (practice?.error) return res.status(400).json({ error: practice.error });
  mod.lessons.push({
    ...(practice ? { practice } : {}),
    title: b.title || 'Untitled Lesson',
    order: mod.lessons.length,
    contentType: b.contentType || 'text',
    richTextHtml: cleanLessonText(b.richTextHtml),
    videoUrl,
    fileUrl: req.file ? req.file.url : '',
    fileName: req.file ? req.file.originalname : ''
  });
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.status(201).json(course);
});

router.put('/:id/modules/:moduleId/lessons/:lessonId', requireAuth, requireCourseStaff, lessonUpload, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  const lesson = mod.lessons.id(req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });

  const b = req.body;
  if (b.title) lesson.title = b.title;
  if (b.contentType) lesson.contentType = b.contentType;
  if (b.richTextHtml !== undefined) lesson.richTextHtml = cleanLessonText(b.richTextHtml);
  const practice = practiceFrom(b, lesson.practice || {});
  if (practice?.error) return res.status(400).json({ error: practice.error });
  if (practice) lesson.practice = practice;
  if (b.videoUrl !== undefined) {
    const v = cleanVideoUrl(b.videoUrl);
    if (v === null) return res.status(400).json({ error: 'The video link must be a full https:// address (e.g. https://www.youtube.com/embed/...).' });
    lesson.videoUrl = v;
  }
  if (req.file) {
    lesson.fileUrl = req.file.url; lesson.fileName = req.file.originalname;
    // A new file replaces the old one, so any edited version of the old file is dropped.
    if (lesson.processedAt) { await LessonContent.deleteOne({ lessonId: lesson._id }); lesson.processedAt = null; }
  }
  if (lesson.contentType === 'doc' && lesson.fileUrl && !isDocxName(lesson.fileName) && !isDocxName(lesson.fileUrl)) {
    return res.status(400).json({ error: 'This lesson\'s current file is not a .docx — upload a .docx file to make it a Word lesson.' });
  }

  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json(course);
});

router.delete('/:id/modules/:moduleId/lessons/:lessonId', requireAuth, requireCourseStaff, async (req, res) => {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  const mod = course.modules.id(req.params.moduleId);
  if (!mod) return res.status(404).json({ error: 'Module not found.' });
  mod.lessons.id(req.params.lessonId)?.deleteOne();
  await LessonContent.deleteOne({ lessonId: req.params.lessonId }).catch(() => {});
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json(course);
});

/* ---------- Admin: preview & edit processed Word lessons ---------- */
async function findWordLesson(req, res) {
  const course = await Course.findById(req.params.id);
  if (!course) { res.status(404).json({ error: 'Course not found.' }); return null; }
  const mod = course.modules.id(req.params.moduleId);
  const lesson = mod?.lessons.id(req.params.lessonId);
  if (!lesson) { res.status(404).json({ error: 'Lesson not found.' }); return null; }
  if (!isWordLesson(lesson)) { res.status(400).json({ error: 'This lesson is not a Word document.' }); return null; }
  return { course, lesson };
}

/* GET .../document — the original .docx bytes, for the admin preview/editor */
router.get('/:id/modules/:moduleId/lessons/:lessonId/document', requireAuth, requireCourseStaff, async (req, res) => {
  const found = await findWordLesson(req, res);
  if (!found) return;
  try {
    const bytes = await readLessonFile(found.lesson.fileUrl);
    res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store, private' });
    res.send(bytes);
  } catch (err) {
    console.error('Could not read lesson document:', err.message);
    res.status(502).json({ error: 'The original Word file could not be loaded — it may need to be uploaded again.' });
  }
});

/* GET .../content — the edited version, if there is one */
router.get('/:id/modules/:moduleId/lessons/:lessonId/content', requireAuth, requireCourseStaff, async (req, res) => {
  const found = await findWordLesson(req, res);
  if (!found) return;
  const content = await LessonContent.findOne({ lessonId: found.lesson._id });
  if (!content) return res.json({ edited: false });
  res.set('Cache-Control', 'no-store, private');
  res.json({ edited: true, html: content.html, css: content.css, updatedAt: content.updatedAt, updatedByName: content.updatedByName });
});

/* PUT .../content — save the admin's edited version (what students will see) */
router.put('/:id/modules/:moduleId/lessons/:lessonId/content', requireAuth, requireCourseStaff, async (req, res) => {
  const found = await findWordLesson(req, res);
  if (!found) return;
  const { course, lesson } = found;
  const rawHtml = String(req.body?.html || '');
  if (!rawHtml.trim()) return res.status(400).json({ error: 'There is no content to save.' });
  const html = sanitizeLessonHtml(rawHtml);
  const css = sanitizeLessonCss(req.body?.css);
  if (Buffer.byteLength(html) + Buffer.byteLength(css) > MAX_CONTENT_BYTES) {
    return res.status(413).json({ error: 'This document is too large to save (12MB max). Try smaller images.' });
  }
  const content = await LessonContent.findOneAndUpdate(
    { lessonId: lesson._id },
    { courseId: course._id, lessonId: lesson._id, html, css, sourceFileUrl: lesson.fileUrl, updatedByName: req.user.name, updatedAt: new Date() },
    { upsert: true, new: true }
  );
  lesson.processedAt = content.updatedAt;
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user); // same approval workflow as every other course edit
  await course.save();
  res.json({ success: true, updatedAt: content.updatedAt, course });
});

/* DELETE .../content — discard edits; students see the original Word file again */
router.delete('/:id/modules/:moduleId/lessons/:lessonId/content', requireAuth, requireCourseStaff, async (req, res) => {
  const found = await findWordLesson(req, res);
  if (!found) return;
  const { course, lesson } = found;
  await LessonContent.deleteOne({ lessonId: lesson._id });
  lesson.processedAt = null;
  course.status = 'draft'; course.lastEditedBy = editorStamp(req.user);
  await course.save();
  res.json({ success: true, course });
});

module.exports = router;
