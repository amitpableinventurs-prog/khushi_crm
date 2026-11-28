const rideModel = require('../models/ride.model');
const mapService = require('./maps.service');
const settingService = require('./setting.service');
const paymentService = require('./payment.service');
const pricingService = require('./pricing.service');
const captainModel = require('../models/captain.model');
const bcrypt = require('bcrypt');
const crypto = require('crypto');

// Error with an HTTP status, so controllers can answer 400/404/409 instead of 500
const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

async function getFare(pickup, destination) {

    if (!pickup || !destination) {
        throw new Error('Pickup and destination are required');
    }

    const distanceTime = await mapService.getDistanceTime(pickup, destination);

    // Rates are editable from the admin panel (Fare settings)
    const rates = await settingService.getFareSettings();
    const km = distanceTime.distance.value / 1000;
    const minutes = distanceTime.duration.value / 60;

    const fare = Object.fromEntries(settingService.VEHICLE_TYPES.map((type) => {
        const rate = rates[ type ];
        return [ type, Math.round(rate.baseFare + (km * rate.perKm) + (minutes * rate.perMinute)) ];
    }));
    // Per loading helper, added on top of the vehicle fare when the customer asks for helpers
    fare.helperCharge = rates.helperCharge;

    return fare;


}

module.exports.getFare = getFare;


function getOtp(num) {
    function generateOtp(num) {
        const otp = crypto.randomInt(Math.pow(10, num - 1), Math.pow(10, num)).toString();
        return otp;
    }
    return generateOtp(num);
}


// Price breakdown for one vehicle: fare, helpers, best offer or coupon, commission
async function quoteRide({ user, pickup, destination, vehicleType, helpers = 0, couponCode }) {
    const fare = await getFare(pickup, destination);
    const helperCount = Number(helpers) || 0;
    const helperCharge = helperCount * fare.helperCharge;
    const quote = await pricingService.quote({
        userId: user,
        vehicleType,
        amount: fare[ vehicleType ] + helperCharge,
        couponCode,
    });
    return { ...quote, vehicleFare: fare[ vehicleType ], helpers: helperCount, helperCharge };
}

module.exports.quoteRide = quoteRide;

module.exports.createRide = async ({
    user, pickup, destination, vehicleType,
    goodsType, goodsWeight, receiverName, receiverPhone, helpers = 0, notes, couponCode
}) => {
    if (!user || !pickup || !destination || !vehicleType) {
        throw new Error('All fields are required');
    }

    const distanceTime = await mapService.getDistanceTime(pickup, destination);
    const quote = await quoteRide({ user, pickup, destination, vehicleType, helpers, couponCode });
    if (quote.couponError) {
        throw Object.assign(new Error(quote.couponError), { status: 400 });
    }
    const { helpers: helperCount, helperCharge } = quote;

    const ride = rideModel.create({
        user,
        pickup,
        destination,
        otp: getOtp(6),
        fare: quote.fare,
        fareBeforeDiscount: quote.fareBeforeDiscount,
        discount: quote.discount,
        promoId: quote.promo?.id,
        promoKind: quote.promo?.kind,
        promoTitle: quote.promo?.title,
        couponCode: quote.promo?.kind === 'coupon' ? quote.promo.code : undefined,
        commissionPercent: quote.commissionPercent,
        commissionRule: quote.commissionRule,
        commission: quote.commission,
        driverEarning: quote.driverEarning,
        vehicleType,
        goodsType,
        goodsWeight: goodsWeight ? Number(goodsWeight) : undefined,
        receiverName,
        receiverPhone,
        helpers: helperCount,
        helperCharge,
        notes: notes || undefined,
        distance: distanceTime?.distance?.value || 5400,
        duration: distanceTime?.duration?.value || 900
    })

    return ride;
}

module.exports.confirmRide = async ({
    rideId, captain
}) => {
    if (!rideId) {
        throw httpError('Ride id is required');
    }

    // Atomic: only a still-pending order can be taken, so two drivers can't
    // both accept it and a cancelled order can't come back to life
    const accepted = await rideModel.findOneAndUpdate({
        _id: rideId,
        status: 'pending',
    }, {
        status: 'accepted',
        captain: captain._id
    })

    if (!accepted) {
        const exists = await rideModel.exists({ _id: rideId });
        throw exists
            ? httpError('This order was already taken by another driver or cancelled by the customer.', 409)
            : httpError('Ride not found', 404);
    }

    // includes the OTP; the controller sends it to the customer only
    const ride = await rideModel.findOne({
        _id: rideId
    }).populate('user').populate('captain').select('+otp');

    return ride;

}

module.exports.startRide = async ({ rideId, otp, captain }) => {
    // status lets the controller answer with 400/404 instead of a generic 500
    const fail = (message, status = 400) => Object.assign(new Error(message), { status });

    if (!rideId || !otp) {
        throw fail('Ride id and OTP are required');
    }

    // only the driver who accepted the order may start it
    const ride = await rideModel.findOne({
        _id: rideId,
        captain: captain._id
    }).populate('user').populate('captain').select('+otp');

    if (!ride) {
        throw fail('Ride not found', 404);
    }

    if (ride.status !== 'accepted') {
        throw fail('Ride not accepted');
    }

    if (ride.otp !== otp) {
        throw fail('Invalid OTP');
    }

    await rideModel.findOneAndUpdate({
        _id: rideId
    }, {
        status: 'ongoing'
    })

    return ride;
}

module.exports.endRide = async ({ rideId, captain }) => {
    if (!rideId) {
        throw httpError('Ride id is required')
    }

    const ride = await rideModel.findOne({
        _id: rideId,
        captain: captain._id
    }).populate('user').populate('captain').select('+otp')

    if (!ride) {
        throw httpError('Ride not found', 404)
    }

    if (ride.status !== 'ongoing') {
        throw httpError('Ride not ongoing')
    }

    // Not paid online -> the captain finishing the ride confirms the cash was collected
    const payment = {}
    if (ride.paymentStatus !== 'paid') {
        const { allowCash, online } = await paymentService.getConfig()
        if (online && !allowCash) {
            throw httpError('The rider has not paid online yet')
        }
        Object.assign(payment, { paymentMethod: 'cash', paymentStatus: 'paid', paidAt: new Date() })
    }

    // Use findOneAndUpdate with timestamps option to ensure updatedAt is set
    await rideModel.findOneAndUpdate(
        { _id: rideId },
        { status: 'completed', completedAt: new Date(), ...payment },
        { new: true, timestamps: true }
    )

    return ride
}

module.exports.cancelRide = async ({ rideId, userId }) => {
    if (!rideId) {
        throw new Error('Ride id is required');
    }

    const ride = await rideModel.findOne({
        _id: rideId,
        user: userId,
        status: { $in: ['pending', 'accepted'] }
    }).populate('user').populate('captain');

    if (!ride) {
        throw httpError('This order can no longer be cancelled.', 409);
    }

    // status condition again so a driver starting the order at the same moment wins
    const cancelled = await rideModel.findOneAndUpdate(
        { _id: rideId, status: { $in: [ 'pending', 'accepted' ] } },
        { status: 'cancelled', cancelledBy: 'user' }
    );
    if (!cancelled) {
        throw httpError('This order can no longer be cancelled.', 409);
    }

    return ride;
};

// Recomputes a driver's average from all rated orders
async function refreshCaptainRating(captainId) {
    const [ summary ] = await rideModel.aggregate([
        { $match: { captain: captainId, 'rating.stars': { $gte: 1 } } },
        { $group: { _id: null, average: { $avg: '$rating.stars' }, count: { $sum: 1 } } },
    ]);
    const rating = summary
        ? { average: Math.round(summary.average * 10) / 10, count: summary.count }
        : { average: 0, count: 0 };
    await captainModel.updateOne({ _id: captainId }, { rating });
    return rating;
}

module.exports.refreshCaptainRating = refreshCaptainRating;

// Customer rates the driver of one of their completed orders, once
module.exports.rateRide = async ({ rideId, userId, stars, comment }) => {
    const ride = await rideModel.findOne({ _id: rideId, user: userId });
    if (!ride) {
        throw httpError('Order not found', 404);
    }
    if (ride.status !== 'completed' || !ride.captain) {
        throw httpError('You can rate an order after it is delivered.');
    }
    if (ride.rating?.stars) {
        throw httpError('You have already rated this order.', 409);
    }

    const updated = await rideModel.findOneAndUpdate(
        { _id: rideId, 'rating.stars': { $exists: false } },
        { rating: { stars: Number(stars), comment: comment?.trim() || undefined, ratedAt: new Date() } },
        { new: true }
    );
    if (!updated) {
        throw httpError('You have already rated this order.', 409);
    }
    const captainRating = await refreshCaptainRating(ride.captain);
    return { rating: updated.rating, captainRating };
};

const HISTORY_PAGE_SIZE = 10;
const pageOf = (page) => Math.max(1, Number(page) || 1);

// A customer's past orders, newest first
module.exports.userHistory = async ({ userId, page }) => {
    const filter = { user: userId };
    const current = pageOf(page);
    const [ orders, total, completed ] = await Promise.all([
        rideModel.find(filter)
            .sort({ createdAt: -1 })
            .skip((current - 1) * HISTORY_PAGE_SIZE)
            .limit(HISTORY_PAGE_SIZE)
            .populate('captain', 'fullname vehicle rating phone')
            .select('-commission -commissionPercent -commissionRule -driverEarning -signature -orderId'),
        rideModel.countDocuments(filter),
        rideModel.aggregate([
            { $match: { user: userId, status: 'completed' } },
            { $group: { _id: null, count: { $sum: 1 }, spent: { $sum: '$fare' }, saved: { $sum: { $ifNull: [ '$discount', 0 ] } } } },
        ]),
    ]);
    return {
        orders,
        page: current,
        pages: Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE)),
        total,
        summary: { delivered: completed[ 0 ]?.count || 0, spent: completed[ 0 ]?.spent || 0, saved: completed[ 0 ]?.saved || 0 },
    };
};

// A driver's deliveries and earnings, newest first
module.exports.captainHistory = async ({ captainId, page }) => {
    const filter = { captain: captainId, status: { $in: [ 'completed', 'cancelled' ] } };
    const current = pageOf(page);
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - 6);

    const earningExpr = { $ifNull: [ '$driverEarning', '$fare' ] };
    const [ orders, total, totals, week ] = await Promise.all([
        rideModel.find(filter)
            .sort({ createdAt: -1 })
            .skip((current - 1) * HISTORY_PAGE_SIZE)
            .limit(HISTORY_PAGE_SIZE)
            .populate('user', 'fullname')
            .select('-signature -orderId -receiverPhone'),
        rideModel.countDocuments(filter),
        rideModel.aggregate([
            { $match: { captain: captainId, status: 'completed' } },
            { $group: { _id: null, count: { $sum: 1 }, earned: { $sum: earningExpr }, commission: { $sum: { $ifNull: [ '$commission', 0 ] } } } },
        ]),
        rideModel.aggregate([
            { $match: { captain: captainId, status: 'completed', completedAt: { $gte: weekStart } } },
            { $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$completedAt', timezone: 'Asia/Kolkata' } },
                earned: { $sum: earningExpr },
                count: { $sum: 1 },
            } },
        ]),
    ]);

    // last 7 days, oldest first, including days without deliveries
    const byDay = Object.fromEntries(week.map(d => [ d._id, d ]));
    const days = Array.from({ length: 7 }, (_, i) => {
        const date = new Date(weekStart.getTime() + i * 24 * 60 * 60 * 1000);
        const key = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        return { date: key, earned: Math.round(byDay[ key ]?.earned || 0), count: byDay[ key ]?.count || 0 };
    });

    return {
        orders,
        page: current,
        pages: Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE)),
        total,
        summary: {
            delivered: totals[ 0 ]?.count || 0,
            earned: Math.round(totals[ 0 ]?.earned || 0),
            commission: Math.round(totals[ 0 ]?.commission || 0),
        },
        week: days,
    };
};



