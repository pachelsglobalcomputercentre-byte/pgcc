const mongoose = require('mongoose');

// Campus photos the admin uploads; shown on the public Gallery, Home and About pages.
module.exports = mongoose.model('GalleryPhoto', new mongoose.Schema({
  imageUrl: { type: String, required: true },
  caption: { type: String, default: '', maxlength: 140 },
  createdAt: { type: Date, default: Date.now }
}));
