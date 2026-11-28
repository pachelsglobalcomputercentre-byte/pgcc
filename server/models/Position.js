const mongoose = require('mongoose');

// An opening the admin advertises on the home page Careers section:
// either a staff job, or an IT (industrial training / SIWES) placement.
const positionSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 150 },
  type: { type: String, enum: ['job', 'it'], default: 'job' },
  department: { type: String, default: '', maxlength: 100 },
  location: { type: String, default: 'Benin City', maxlength: 100 },
  employmentType: { type: String, default: '', maxlength: 60 }, // e.g. Full-time, Part-time, 3–6 months
  description: { type: String, default: '', maxlength: 5000 },
  requirements: { type: String, default: '', maxlength: 5000 },
  deadline: Date,                                                // applications close at the end of this day
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Position', positionSchema);
