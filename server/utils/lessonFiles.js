const fs = require('fs');
const path = require('path');

/* Word (.docx) lessons are "view-only" for students: the file's real
   location is never sent to them. They get the bytes only through an
   authenticated endpoint, and the page draws the document on screen
   without offering a download. */

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function isDocxName(s) {
  return /\.docx(?:$|\?)/i.test(String(s || ''));
}

/** A lesson shown with the protected Word viewer. Older lessons uploaded
    under another type (e.g. "PDF") are detected by their .docx file. */
function isWordLesson(lesson) {
  if (!lesson || !lesson.fileUrl) return false;
  return lesson.contentType === 'doc' || isDocxName(lesson.fileName) || isDocxName(lesson.fileUrl);
}

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

/** Reads a stored lesson file into a Buffer, from Cloudinary or local disk. */
async function readLessonFile(fileUrl) {
  if (/^https:\/\//.test(fileUrl)) {
    const res = await fetch(fileUrl, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`storage returned ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (fileUrl.startsWith('/uploads/')) {
    const file = path.join(UPLOAD_DIR, path.basename(fileUrl));
    return fs.promises.readFile(file);
  }
  throw new Error('unsupported file location');
}

/** Removes everything students/the public must not see from a course
    object: file links, quiz answer pools. Keeps titles for curriculum
    display. Works on a plain object (course.toObject()). */
function stripPrivateCourseContent(courseObj) {
  (courseObj.modules || []).forEach(m => {
    if (m.quiz) delete m.quiz.questionPool;
    (m.lessons || []).forEach(l => {
      delete l.fileUrl;
      delete l.fileName;
      delete l.videoUrl;
      delete l.richTextHtml;
    });
  });
  return courseObj;
}

module.exports = { DOCX_MIME, isDocxName, isWordLesson, readLessonFile, stripPrivateCourseContent };
