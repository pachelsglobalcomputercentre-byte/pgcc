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
      delete l.practice;
    });
  });
  return courseObj;
}

module.exports = { DOCX_MIME, isDocxName, isWordLesson, readLessonFile, stripPrivateCourseContent };

/* ---------- Edited (processed) Word lesson content ---------- */
const sanitizeHtml = require('sanitize-html');

const MAX_CONTENT_BYTES = 12 * 1024 * 1024;

// Inline styles carry all the formatting (fonts, colours, sizes), so they
// are kept — minus anything that could load or run something.
function cleanStyle(style) {
  return String(style || '')
    .replace(/expression\s*\(/gi, '')
    .replace(/(?:-moz-binding|behavior)\s*:[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!data:image\/)[^)]*\)/gi, 'none');
}

function sanitizeLessonHtml(html) {
  return sanitizeHtml(String(html || ''), {
    allowedTags: [
      'div', 'section', 'article', 'header', 'footer', 'p', 'span', 'br', 'hr',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'mark', 'small',
      'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col',
      'img', 'a', 'blockquote', 'pre', 'code', 'figure', 'figcaption'
    ],
    allowedAttributes: {
      '*': ['class', 'style', 'id', 'dir', 'lang', 'title', 'align', 'valign', 'width', 'height'],
      img: ['src', 'alt'],
      a: ['href', 'name', 'target', 'rel'],
      td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], col: ['span'], colgroup: ['span'],
      ol: ['start', 'type'], li: ['value']
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['data', 'https'] },
    allowProtocolRelative: false,
    // Embedded images are data URLs; only allow image types.
    exclusiveFilter: frame => frame.tag === 'img' && !/^(data:image\/[a-z0-9.+-]+;base64,|data:application\/octet-stream;base64,|https:\/\/)/i.test(frame.attribs.src || ''),
    transformTags: {
      '*': (tagName, attribs) => {
        if (attribs.style) attribs.style = cleanStyle(attribs.style);
        delete attribs.contenteditable;
        return { tagName, attribs };
      },
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' } })
    }
  });
}

// The page styles generated from the .docx (fonts, page sizes, list
// numbering). Injected via textContent, but still stripped of anything that
// could fetch or run code.
function sanitizeLessonCss(css) {
  return String(css || '')
    .replace(/<\/?[a-z!][^>]*>/gi, '')  // whole tags first (e.g. </style>, <script>)
    .replace(/</g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/(?:-moz-binding|behavior)\s*:[^;}]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!data:(?:image|font|application\/(?:font|x-font|octet-stream)))[^)]*\)/gi, 'none');
}

module.exports.sanitizeLessonHtml = sanitizeLessonHtml;
module.exports.sanitizeLessonCss = sanitizeLessonCss;
module.exports.MAX_CONTENT_BYTES = MAX_CONTENT_BYTES;
