const rideService = require('../services/ride.service');
const { validationResult } = require('express-validator');
const mapService = require('../services/maps.service');
const { sendMessageToSocketId } = require('../socket');
const rideModel = require('../models/ride.model');
const captainModel = require('../models/captain.model');
const notificationService = require('../services/notification.service');
const pricingService = require('../services/pricing.service');
const { VEHICLE_TYPES } = require('../config/vehicles');
const milestoneService = require('../services/milestone.service');

// Error answer with the fields the apps use (`code` to translate, wallet shortfall, stage)
const fail = (res, err) => {
    if (!err.status) console.error(err);
    const { code, shortfall, dues, needed, balance, stage } = err;
    return res.status(err.status || 500).json({ message: err.message, code, shortfall, dues, needed, balance, stage });
};

const invalid = (req, res) => {
    const errors = validationResult(req);
    if (errors.isEmpty()) return false;
    res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ]?.msg });
    return true;
};

// The latest state of an order goes to both apps; the driver never gets the OTP
const broadcast = (ride, event = 'ride-updated') => {
    const data = typeof ride.toObject === 'function' ? ride.toObject() : { ...ride };
    delete data.otp;
    if (ride.user?.socketId) sendMessageToSocketId(ride.user.socketId, { event, data });
    if (ride.captain?.socketId) sendMessageToSocketId(ride.captain.socketId, { event: 'ride-updated', data });
};

const forDriver = (ride) => {
    const data = ride.toObject();
    delete data.otp;
    return data;
};

module.exports.createRide = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { pickup, destination, vehicleType, goodsType, goodsWeight, receiverName, receiverPhone, helpers, notes, couponCode } = req.body;

    try {
        const ride = await rideService.createRide({
            user: req.user._id, pickup, destination, vehicleType,
            goodsType, goodsWeight, receiverName, receiverPhone, helpers, notes, couponCode
        });
        res.status(201).json(ride);

        const pickupCoordinates = await mapService.getAddressCoordinate(pickup);
        // Only drivers with the booked vehicle type get the request
        const captainsInRadius = (await mapService.getCaptainsInTheRadius(pickupCoordinates.ltd, pickupCoordinates.lng, 2))
            .filter(captain => captain.vehicle?.vehicleType === vehicleType);

        ride.otp = "";
        const rideWithUser = await rideModel.findOne({ _id: ride._id }).populate('user', 'fullname rating');

        for (let captain of captainsInRadius) {
            const freshCaptain = await captainModel.findById(captain._id);
            if (freshCaptain && freshCaptain.socketId) {
                console.log(`Sending new-ride to captain ${freshCaptain._id} on socket ${freshCaptain.socketId}`);
                sendMessageToSocketId(freshCaptain.socketId, { event: 'new-ride', data: rideWithUser });
            }
        }

        notificationService.notify('captain.new_ride_request', { rideId: ride._id, captainIds: captainsInRadius.map(c => c._id) });
    } catch (err) {
        if (!res.headersSent) return fail(res, err);
        console.error('createRide notify error:', err);
    }
};

module.exports.getFare = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const { pickup, destination } = req.query;
    try {
        const fare = await rideService.getFare(pickup, destination);
        // Best automatic offer per vehicle (without helpers), shown on the vehicle list
        const vehicleFares = Object.fromEntries(Object.entries(fare).filter(([ key ]) => VEHICLE_TYPES.includes(key)));
        fare.offers = await pricingService.offersForFares({ userId: req.user._id, fares: vehicleFares });
        return res.status(200).json(fare);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// Price breakdown for the confirm screen: helpers, best offer or entered coupon
module.exports.getQuote = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const { pickup, destination, vehicleType, helpers, couponCode } = req.body;
    try {
        const quote = await rideService.quoteRide({ user: req.user._id, pickup, destination, vehicleType, helpers, couponCode });
        // Commission is internal; the customer only sees what they pay
        const { commission, commissionPercent, commissionRule, driverEarning, ...forCustomer } = quote;
        return res.status(200).json(forCustomer);
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

module.exports.listOffers = async (req, res) => {
    try {
        return res.status(200).json(await pricingService.listForCustomers());
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

module.exports.confirmRide = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.confirmRide({ rideId: req.body.rideId, captain: req.captain });
        // the customer gets the OTP to hand over at pickup; the driver must not see it
        sendMessageToSocketId(ride.user.socketId, { event: 'ride-confirmed', data: ride });
        notificationService.notify('rider.ride_accepted', { rideId: ride._id });
        return res.status(200).json(forDriver(ride));
    } catch (err) {
        return fail(res, err);
    }
};

// Reached pickup + OTP verified: loading starts
module.exports.startRide = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.startRide({ rideId: req.query.rideId, otp: req.query.otp, captain: req.captain });
        broadcast(ride, 'ride-started');
        notificationService.notify('rider.ride_started', { rideId: ride._id });
        return res.status(200).json(forDriver(ride));
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.loadingComplete = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.loadingComplete({ rideId: req.params.id, captain: req.captain });
        broadcast(ride);
        if (ride.stage === 'awaiting_payment') notificationService.notify('rider.payment_due', { rideId: ride._id });
        return res.status(200).json(forDriver(ride));
    } catch (err) {
        return fail(res, err);
    }
};

// Customer pays the amount due after loading from the wallet
module.exports.payLoading = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.payLoading({ rideId: req.params.id, userId: req.user._id });
        broadcast(ride);
        if (ride.captain?.socketId) {
            sendMessageToSocketId(ride.captain.socketId, { event: 'payment-received', data: { rideId: ride._id, paid: true, method: 'wallet', amount: ride.payment.loading } });
        }
        notificationService.notify('captain.payment_received', { rideId: ride._id });
        return res.status(200).json(ride);
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.depart = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.depart({ rideId: req.params.id, captain: req.captain });
        broadcast(ride);
        return res.status(200).json(forDriver(ride));
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.reachedDrop = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.reachedDrop({ rideId: req.params.id, captain: req.captain });
        broadcast(ride);
        return res.status(200).json(forDriver(ride));
    } catch (err) {
        return fail(res, err);
    }
};

// Unloading complete: overtime added, the rest taken from the wallet, milestones checked
module.exports.endRide = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const ride = await rideService.endRide({ rideId: req.body.rideId, captain: req.captain });
        broadcast(ride, 'ride-ended');
        notificationService.notify('rider.ride_completed', { rideId: ride._id });
        notificationService.notify('captain.ride_completed', { rideId: ride._id });
        if (ride.payment?.unpaid > 0) notificationService.notify('rider.wallet_dues', { rideId: ride._id });
        res.status(200).json(forDriver(ride));

        // milestone rewards go straight to the driver's wallet
        const rewards = await milestoneService.checkAfterDelivery(req.captain._id, ride._id);
        for (const reward of rewards) {
            if (req.captain.socketId) sendMessageToSocketId(req.captain.socketId, { event: 'milestone-reached', data: reward });
            notificationService.notify('captain.milestone_reached', { rideId: ride._id, extra: reward });
        }
    } catch (err) {
        if (!res.headersSent) return fail(res, err);
        console.error('Milestone check failed:', err);
    }
};

// The driver's order in progress (trip screen after a refresh)
module.exports.getCaptainActiveRide = async (req, res) => {
    try {
        const ride = await rideService.captainActiveRide(req.captain._id);
        return res.status(200).json(ride ? forDriver(ride) : null);
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.getCaptainStats = async (req, res) => {
    try {
        const captainId = req.captain._id;

        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        // All completed rides for this captain
        const completedRides = await rideModel.find({
            captain: captainId,
            status: 'completed'
        });

        // All rides captain was assigned to (for total count)
        const allRides = await rideModel.find({
            captain: captainId,
            status: { $in: ['completed', 'ongoing', 'accepted'] }
        });

        // Filter today's rides using completedAt (set explicitly on endRide), 
        // fallback to updatedAt, createdAt, then ObjectId built-in timestamp
        // (ObjectId always has a timestamp regardless of schema options)
        const todayRides = completedRides.filter(r => {
            const rideDate = r.completedAt || r.updatedAt || r.createdAt || r._id.getTimestamp();
            return new Date(rideDate) >= todayStart;
        });

        // Driver's share after platform commission (older orders without commission count in full)
        const earning = (r) => r.driverEarning ?? r.fare ?? 0;
        const todayEarnings = todayRides.reduce((sum, r) => sum + earning(r), 0);
        const totalEarnings = completedRides.reduce((sum, r) => sum + earning(r), 0);

        console.log(`[Stats] Captain ${captainId}: todayRides=${todayRides.length}, todayEarnings=${todayEarnings}, totalRides=${allRides.length}, totalEarnings=${totalEarnings}`);

        return res.status(200).json({
            todayRides: todayRides.length,
            todayEarnings: Math.round(todayEarnings),
            totalRides: Math.max(allRides.length, todayRides.length),
            totalEarnings: Math.max(Math.round(totalEarnings), Math.round(todayEarnings)),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

// Captain polls this endpoint to find new pending rides nearby
module.exports.getPendingRides = async (req, res) => {
    try {
        const captain = req.captain;

        // Get captain's last known location from DB
        const freshCaptain = await captainModel.findById(captain._id);
        const ltd = freshCaptain?.location?.ltd;
        const lng = freshCaptain?.location?.lng;

        let pendingRides;

        if (ltd && lng) {
            // Find pending rides and check proximity via map service
            const allPending = await rideModel
                .find({ status: 'pending', vehicleType: freshCaptain?.vehicle?.vehicleType })
                .populate('user', 'fullname rating')
                .sort({ createdAt: -1 })
                .limit(10);

            // Filter rides within ~5km using basic lat/lng delta (~0.045 degrees ≈ 5km)
            pendingRides = allPending.filter(ride => {
                // We don't have coordinates stored per ride, so return all pending
                // (the radius filter happens on creation via getCaptainsInTheRadius)
                return true;
            });

            // Return only the most recent pending ride
            pendingRides = pendingRides.slice(0, 1);
        } else {
            pendingRides = await rideModel
                .find({ status: 'pending', vehicleType: freshCaptain?.vehicle?.vehicleType })
                .populate('user', 'fullname rating')
                .sort({ createdAt: -1 })
                .limit(1);
        }

        return res.status(200).json(pendingRides);
    } catch (err) {
        console.error('getPendingRides error:', err);
        return res.status(500).json({ message: err.message });
    }
};

// User cancels a ride before loading (pending or driver on the way); any advance goes back to the wallet
module.exports.cancelRide = async (req, res) => {
    const { rideId } = req.body;
    if (!rideId) {
        return res.status(400).json({ message: 'rideId is required' });
    }
    try {
        const ride = await rideService.cancelRide({ rideId, userId: req.user._id });

        // If a captain had already accepted, notify them
        if (ride.captain && ride.captain.socketId) {
            sendMessageToSocketId(ride.captain.socketId, {
                event: 'ride-cancelled',
                data: { rideId }
            });
        }
        if (ride.captain) {
            notificationService.notify('captain.ride_cancelled_by_rider', { rideId: ride._id });
        }

        const updated = await rideModel.findById(rideId).select('payment amountPaid').lean();
        return res.status(200).json({
            message: 'Ride cancelled successfully',
            refunded: updated?.payment?.refunded || 0,
            cancellationFee: updated?.payment?.cancellationFee || 0,
        });
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.ratingTags = (req, res) => res.status(200).json(rideService.RATING_TAGS);

// Customer rates the driver after a completed delivery
module.exports.rateRide = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const result = await rideService.rateRide({
            rideId: req.params.id, userId: req.user._id, stars: req.body.stars, comment: req.body.comment, tags: req.body.tags,
        });
        return res.status(200).json(result);
    } catch (err) {
        return fail(res, err);
    }
};

// Latest delivered order of the last 3 days that the customer hasn't rated yet
module.exports.getUnratedRide = async (req, res) => {
    try {
        return res.status(200).json(await rideService.unratedForCustomer(req.user._id) || null);
    } catch (err) {
        return fail(res, err);
    }
};

// Customer chose "Not now": asked once more later, then not again
module.exports.skipRating = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        await rideService.skipRating(req.params.id, { user: req.user._id }, 'ratingSkips');
        return res.status(204).end();
    } catch (err) {
        return fail(res, err);
    }
};

// Driver rates the customer
module.exports.rateCustomer = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const result = await rideService.rateCustomer({
            rideId: req.params.id, captainId: req.captain._id, stars: req.body.stars, comment: req.body.comment, tags: req.body.tags,
        });
        return res.status(200).json(result);
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.getCaptainUnratedRide = async (req, res) => {
    try {
        return res.status(200).json(await rideService.unratedForDriver(req.captain._id) || null);
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.skipCustomerRating = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        await rideService.skipRating(req.params.id, { captain: req.captain._id }, 'customerRatingSkips');
        return res.status(204).end();
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.getUserHistory = async (req, res) => {
    try {
        return res.status(200).json(await rideService.userHistory({ userId: req.user._id, page: req.query.page }));
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

module.exports.getCaptainHistory = async (req, res) => {
    try {
        return res.status(200).json(await rideService.captainHistory({ captainId: req.captain._id, page: req.query.page }));
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};


// Returns the current pending, accepted, or ongoing ride for the logged-in user (including OTP)
module.exports.getUserActiveRide = async (req, res) => {
    try {
        const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);

        const ride = await rideModel.findOne({
            user: req.user._id,
            status: { $in: ['pending', 'accepted', 'ongoing'] },
            createdAt: { $gte: twelveHoursAgo }
        })
        .sort({ createdAt: -1 })
        .populate('user')
        .populate('captain')
        .select('+otp');

        return res.status(200).json(ride || null);
    } catch (err) {
        console.error('getUserActiveRide error:', err);
        return res.status(500).json({ message: err.message });
    }
};