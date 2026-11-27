const mongoose = require('mongoose');

// A message sent through the public Contact page.
const contactMessageSchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 120 },
  email: { type: String, required: true, maxlength: 200 },
  phone: { type: String, default: '', maxlength: 40 },
  subject: { type: String, default: 'General Inquiry', maxlength: 120 },
  message: { type: String, required: true, maxlength: 5000 },
  status: { type: String, enum: ['new', 'read', 'replied'], default: 'new' },
  replies: [{
    body: String,
    sentByAdminName: String,
    sentAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ContactMessage', contactMessageSchema);
