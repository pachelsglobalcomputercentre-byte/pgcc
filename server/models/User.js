const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['student', 'instructor', 'admin'], required: true },
  name: { type: String, required: true },
  profileImage: { type: String, default: '' }, // URL path under /uploads
  applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Application' },
  assignedCourses: { type: [String], default: [] },
  department: { type: String, default: '' },  // tutors: set by the admin
  phone: { type: String, default: '' },       // tutors: set by the admin
  status: { type: String, enum: ['active', 'suspended'], default: 'active' }, // 'suspended' = paused by admin: cannot log in
  suspendedAt: { type: Date, default: null }, // instructors only: Course titles they teach (set by admin)
  streakCount: { type: Number, default: 0 },
  lastActiveDate: { type: Date, default: null },
  isTest: { type: Boolean, default: false }, // the school's hidden test student (see utils/testAccounts.js)
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('User', userSchema);
