const mongoose = require('mongoose');

// Someone applying for a Position from the home page Careers section.
const jobApplicationSchema = new mongoose.Schema({
  positionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Position', required: true },
  positionTitle: String, // snapshot, so the record still reads well if the position is deleted
  applicantType: { type: String, enum: ['job', 'it'], required: true },

  // Personal information
  fullName: { type: String, required: true },
  // The name as typed in its three boxes (fullName above is them joined).
  firstName: String,
  middleName: String,
  surname: String,
  email: { type: String, required: true },
  phone: { type: String, required: true },
  gender: String,
  dob: String,
  stateOfOrigin: String,
  address: String,

  // Job applicants
  qualification: String,
  yearsExperience: String,

  // IT / SIWES students
  institution: String,
  courseOfStudy: String,
  level: String,
  itDuration: String,
  startDate: String,

  // Documents (URLs on Cloudinary, or /uploads/... locally)
  passportUrl: String,
  cvUrl: String,
  cvName: String,
  letterUrl: String,
  letterName: String,
  letterText: String, // if they typed the letter instead of uploading it

  status: { type: String, enum: ['new', 'reviewed', 'shortlisted', 'rejected', 'hired'], default: 'new' },
  adminNote: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('JobApplication', jobApplicationSchema);
