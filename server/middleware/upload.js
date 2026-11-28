const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cloudinary = require('cloudinary').v2;

/* =========================================================
   FILE UPLOADS
   Routes use this exactly like plain multer:
     upload.single('image'), upload.fields([...])
   After it runs, every uploaded file has a `url` property —
   that is the value to store in MongoDB.

   Where files go:
   - If Cloudinary is configured (CLOUDINARY_URL, or the three
     CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET vars), files
     are sent to Cloudinary and `url` is a full https:// link.
     This is what production on Render must use: Render's free
     tier wipes local disk on every restart/redeploy.
   - Otherwise (local development), files are saved to
     server/uploads/ and `url` is "/uploads/<name>", same as before.
   ========================================================= */

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const CLOUDINARY_FOLDER = process.env.CLOUDINARY_FOLDER || 'pgcc';

const cloudinaryEnabled = Boolean(
  process.env.CLOUDINARY_URL ||
  (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
);

if (cloudinaryEnabled) {
  // With CLOUDINARY_URL set, the SDK configures itself; the separate vars
  // are applied here. secure: true makes every returned URL https.
  if (!process.env.CLOUDINARY_URL) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET
    });
  }
  cloudinary.config({ secure: true });
  console.log('✓ File uploads → Cloudinary');
} else {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const warn = process.env.NODE_ENV === 'production' || process.env.RENDER
    ? '⚠ Cloudinary is NOT configured — uploads are saved to local disk and will be LOST on the next restart/redeploy.'
    : '• File uploads → local disk (server/uploads). Set CLOUDINARY_URL to use Cloudinary.';
  console.log(warn);
}

const ALLOWED = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf',
  'application/zip', 'application/x-zip-compressed',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]);

// Files are held in memory first, then written to Cloudinary or disk.
// 25MB covers lesson PDFs/PPTs and ZIPs. Note Cloudinary's free plan caps
// single images at 10MB and other files at 10MB too — larger uploads get
// a clear error back from the route.
const multerInstance = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED.has(file.mimetype)) cb(null, true);
    else cb(new Error('Unsupported file type.'));
  }
});

function safeName(original) {
  return original.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function uploadToCloudinary(file) {
  const isImage = file.mimetype.startsWith('image/');
  const base = `${Date.now()}-${safeName(file.originalname)}`;
  const options = {
    folder: CLOUDINARY_FOLDER,
    // Images go in as images (so Cloudinary can resize/optimise them).
    // Everything else (PDF, PPT, DOCX, ZIP) goes in as "raw": new Cloudinary
    // accounts block delivery of PDFs/ZIPs uploaded as images, and raw files
    // are served back byte-for-byte. Raw public_ids keep their extension so
    // the downloaded file opens correctly.
    resource_type: isImage ? 'image' : 'raw',
    public_id: isImage ? base.replace(/\.[^.]+$/, '') : base,
    overwrite: false
  };
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
    stream.end(file.buffer);
  });
}

async function storeFile(file) {
  if (cloudinaryEnabled) {
    const result = await uploadToCloudinary(file);
    file.url = result.secure_url;
    file.cloudinaryId = result.public_id;
  } else {
    const name = `${Date.now()}-${safeName(file.originalname)}`;
    await fs.promises.writeFile(path.join(UPLOAD_DIR, name), file.buffer);
    file.filename = name;
    file.url = `/uploads/${name}`;
  }
  delete file.buffer; // free the memory once stored
}

// Optional per-field rules, checked BEFORE anything is stored, e.g.
//   upload.fields([{ name: 'cv' }], { cv: { types: ['application/pdf'], maxBytes: 5e6, label: 'CV' } })
function checkRules(files, rules) {
  if (!rules) return null;
  for (const f of files) {
    const rule = rules[f.fieldname];
    if (!rule) continue;
    const label = rule.label || f.fieldname;
    if (rule.types && !rule.types.includes(f.mimetype)) return `${label}: ${rule.typesHint || 'this file type is not allowed'}.`;
    if (rule.maxBytes && f.size > rule.maxBytes) return `${label} is too large (max ${Math.round(rule.maxBytes / 1024 / 1024)}MB).`;
  }
  return null;
}

// Runs after multer has parsed the request: stores every received file.
const storeAll = (rules) => async function storeAll(req, res, next) {
  const files = [];
  if (req.file) files.push(req.file);
  if (req.files) {
    if (Array.isArray(req.files)) files.push(...req.files);
    else Object.values(req.files).forEach(list => files.push(...list));
  }
  const problem = checkRules(files, rules);
  if (problem) return res.status(400).json({ error: problem });
  try {
    await Promise.all(files.map(storeFile));
    next();
  } catch (err) {
    console.error('File upload failed:', err.message || err);
    res.status(502).json({ error: `File upload failed: ${err.message || 'storage service error'}. Please try again.` });
  }
};

// Same API as multer; each returns [parse, store] which Express runs in order.
const upload = {
  single: (field, rules) => [multerInstance.single(field), storeAll(rules)],
  fields: (fields, rules) => [multerInstance.fields(fields), storeAll(rules)],
  array: (field, maxCount, rules) => [multerInstance.array(field, maxCount), storeAll(rules)],
  none: () => multerInstance.none()
};

module.exports = upload;
