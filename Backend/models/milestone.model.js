const mongoose = require('mongoose');

// Distance goal for drivers, e.g. "1,000 km -> ₹500 cashback". Distance counts the driver's completed
// orders from `startsAt` on, so a new milestone doesn't pay out for trips driven before it existed.
const milestoneSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 80 },
    distanceKm: { type: Number, required: true, min: 1 },
    reward: { type: Number, required: true, min: 1 },
    repeating: { type: Boolean, default: false }, // every `distanceKm` again (1,000, 2,000, 3,000 km…)
    isActive: { type: Boolean, default: true },
    startsAt: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = mongoose.model('milestone', milestoneSchema);
