const mongoose = require('mongoose');

// One reward paid to one driver: `cycle` is 1 for a one-time milestone, 1, 2, 3… for a repeating one.
// The unique index makes sure each cycle is paid once.
const milestoneRewardSchema = new mongoose.Schema({
    captain: { type: mongoose.Schema.Types.ObjectId, ref: 'captain', required: true },
    milestone: { type: mongoose.Schema.Types.ObjectId, ref: 'milestone', required: true },
    cycle: { type: Number, required: true, min: 1 },
    title: { type: String },
    distanceKm: { type: Number }, // target reached
    reward: { type: Number, required: true },
    ride: { type: mongoose.Schema.Types.ObjectId, ref: 'ride' }, // the delivery that reached it
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'vendor' }, // fleet at the time, shown to the owner as a record only
}, { timestamps: { createdAt: true, updatedAt: false } });

milestoneRewardSchema.index({ captain: 1, milestone: 1, cycle: 1 }, { unique: true });

module.exports = mongoose.model('milestoneReward', milestoneRewardSchema);
