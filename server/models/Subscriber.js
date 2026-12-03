const mongoose = require('mongoose');

// People who asked for announcements by email (News page form).
module.exports = mongoose.model('Subscriber', new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  createdAt: { type: Date, default: Date.now }
}));
