// Driver milestone rewards: distance goals set by the admin, paid into the driver's own wallet.
// Distance is the route distance of the driver's completed orders (per driver, so it follows them
// across vehicles and fleets), counted from the milestone's start date. Rewards are never split
// with the fleet owner; the owner panel only lists them as a record.
const mongoose = require('mongoose');
const rideModel = require('../models/ride.model');
const captainModel = require('../models/captain.model');
const milestoneModel = require('../models/milestone.model');
const milestoneRewardModel = require('../models/milestoneReward.model');
const walletService = require('./wallet.service');

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const km = (meters) => Math.round((meters || 0) / 100) / 10;

// Completed distance (km) of one driver since `since`
async function distanceSince(captainId, since) {
    const [ row ] = await rideModel.aggregate([
        { $match: { captain: oid(captainId), status: 'completed', ...(since ? { completedAt: { $gte: since } } : {}) } },
        { $group: { _id: null, meters: { $sum: { $ifNull: [ '$distance', 0 ] } } } },
    ]);
    return km(row?.meters);
}

// How far the driver is on every active milestone
async function progressFor(captainId) {
    const [ milestones, rewards, totalKm ] = await Promise.all([
        milestoneModel.find({ isActive: true }).sort({ distanceKm: 1 }).lean(),
        milestoneRewardModel.find({ captain: captainId }).sort({ createdAt: -1 }).lean(),
        distanceSince(captainId),
    ]);
    const items = await Promise.all(milestones.map(async (m) => {
        const doneKm = await distanceSince(captainId, m.startsAt);
        const reached = m.repeating ? Math.floor(doneKm / m.distanceKm) : (doneKm >= m.distanceKm ? 1 : 0);
        const paid = rewards.filter(r => String(r.milestone) === String(m._id));
        const finished = !m.repeating && reached >= 1;
        const target = m.repeating ? (reached + 1) * m.distanceKm : m.distanceKm;
        const from = m.repeating ? reached * m.distanceKm : 0;
        return {
            _id: m._id,
            title: m.title,
            distanceKm: m.distanceKm,
            reward: m.reward,
            repeating: m.repeating,
            doneKm,
            target,
            finished,
            percent: finished ? 100 : Math.min(100, Math.round(((doneKm - from) / (target - from)) * 100)),
            leftKm: finished ? 0 : Math.max(0, Math.round((target - doneKm) * 10) / 10),
            earned: paid.reduce((sum, r) => sum + r.reward, 0),
            times: paid.length,
        };
    }));
    // the closest goal not yet reached comes first
    const next = items.filter(i => !i.finished).sort((a, b) => a.leftKm - b.leftKm)[ 0 ] || null;
    return { totalKm, next, milestones: items, rewards: rewards.slice(0, 20) };
}

/**
 * After a completed order: pays every milestone cycle the driver has now reached and not been paid
 * for. Returns the new rewards (each is paid once thanks to the unique index on the reward).
 */
async function checkAfterDelivery(captainId, rideId) {
    const [ milestones, captain ] = await Promise.all([
        milestoneModel.find({ isActive: true }).lean(),
        captainModel.findById(captainId).select('vendor').lean(),
    ]);
    const paid = [];
    for (const m of milestones) {
        const doneKm = await distanceSince(captainId, m.startsAt);
        const reached = m.repeating ? Math.floor(doneKm / m.distanceKm) : (doneKm >= m.distanceKm ? 1 : 0);
        for (let cycle = 1; cycle <= reached; cycle++) {
            let reward;
            try {
                reward = await milestoneRewardModel.create({
                    captain: captainId, milestone: m._id, cycle, title: m.title,
                    distanceKm: m.repeating ? cycle * m.distanceKm : m.distanceKm,
                    reward: m.reward, ride: rideId, vendor: captain?.vendor,
                });
            } catch (err) {
                if (err.code === 11000) continue; // already paid
                throw err;
            }
            await walletService.credit({
                account: 'captain', accountId: captainId, amount: m.reward, kind: 'reward', ride: rideId, milestone: m._id,
                note: `${m.title}: ${reward.distanceKm.toLocaleString('en-IN')} km reached`,
            });
            paid.push(reward.toObject());
        }
    }
    return paid;
}

module.exports = { distanceSince, progressFor, checkAfterDelivery };
