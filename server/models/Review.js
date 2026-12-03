const mongoose = require('mongoose');

// A student's or tutor's rating of the school, with a comment. One per person;
// they can change it. `hidden` takes the comment off the website, but a
// student's star rating still counts towards the average, so hiding a low
// rating can't raise the score.
module.exports = mongoose.model('Review', new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  role: { type: String, enum: ['student', 'instructor'], required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true, maxlength: 600 },
  hidden: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}));
