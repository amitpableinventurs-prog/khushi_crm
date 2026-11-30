const mongoose = require('mongoose');

// Aadhaar numbers (as keyed hashes) of blocked customers: they can't be used to verify any account,
// even after the blocked account is deleted.
const aadhaarBlockSchema = new mongoose.Schema({
    hash: { type: String, required: true, unique: true },
    masked: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'user' },
    reason: { type: String, trim: true, maxlength: 300 },
    blockedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' },
}, { timestamps: true });

module.exports = mongoose.model('aadhaarBlock', aadhaarBlockSchema);
