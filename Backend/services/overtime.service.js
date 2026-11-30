// Tells customers (and drivers) about loading/unloading free time: once when `overtimeWarnMinutes`
// (10) are left and once when overtime starts. Runs every 30 seconds inside the long-running server
// (server.js); the apps also show a live countdown, so a missed tick only delays the alert.
const rideModel = require('../models/ride.model');
const settingService = require('./setting.service');
const notificationService = require('./notification.service');
const { sendMessageToSocketId } = require('../socket');

const PHASES = [
    { stage: 'loading', from: 'reachedPickupAt', free: 'loadingFreeMinutes', warned: 'loadingWarned', started: 'loadingStarted' },
    { stage: 'unloading', from: 'reachedDropAt', free: 'unloadingFreeMinutes', warned: 'unloadingWarned', started: 'unloadingStarted' },
];

async function tick() {
    const { overtimeWarnMinutes } = await settingService.getFareSettings();
    const rides = await rideModel.find({ status: 'ongoing', stage: { $in: PHASES.map(p => p.stage) } })
        .select('stage reachedPickupAt reachedDropAt loadingFreeMinutes unloadingFreeMinutes overtimePerMinute overtimeAlerts user captain')
        .populate('user', 'socketId').populate('captain', 'socketId').lean();

    for (const ride of rides) {
        const phase = PHASES.find(p => p.stage === ride.stage);
        if (!ride[ phase.from ]) continue;
        const free = Number.isFinite(ride[ phase.free ]) ? ride[ phase.free ] : 60;
        const elapsed = (Date.now() - new Date(ride[ phase.from ]).getTime()) / 60000;
        const alerts = ride.overtimeAlerts || {};

        let kind = null;
        if (elapsed >= free && !alerts[ phase.started ]) kind = 'started';
        else if (overtimeWarnMinutes > 0 && elapsed >= free - overtimeWarnMinutes && elapsed < free && !alerts[ phase.warned ]) kind = 'warned';
        if (!kind) continue;

        // claim the alert so two servers (or ticks) never send it twice
        const field = `overtimeAlerts.${kind === 'started' ? phase.started : phase.warned}`;
        const claimed = await rideModel.updateOne({ _id: ride._id, [ field ]: null }, { [ field ]: new Date() });
        if (!claimed.modifiedCount) continue;

        const data = { rideId: ride._id, phase: phase.stage, kind, minutesLeft: Math.max(0, Math.ceil(free - elapsed)), perMinute: ride.overtimePerMinute };
        if (ride.user?.socketId) sendMessageToSocketId(ride.user.socketId, { event: 'overtime-alert', data });
        if (ride.captain?.socketId) sendMessageToSocketId(ride.captain.socketId, { event: 'overtime-alert', data });
        notificationService.notify(kind === 'started' ? 'rider.overtime_started' : 'rider.overtime_warning', {
            rideId: ride._id, extra: { phase: phase.stage, minutesLeft: data.minutesLeft },
        });
    }
}

let timer = null;
module.exports.start = (everyMs = 30000) => {
    if (timer) return;
    timer = setInterval(() => tick().catch(err => console.error('Overtime alerts failed:', err.message)), everyMs);
};
module.exports.tick = tick;
