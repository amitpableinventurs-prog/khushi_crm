const rideModel = require('../models/ride.model');
const mapService = require('./maps.service');
const settingService = require('./setting.service');
const paymentService = require('./payment.service');
const pricingService = require('./pricing.service');
const walletService = require('./wallet.service');
const captainModel = require('../models/captain.model');
const userModel = require('../models/user.model');
const vendorModel = require('../models/vendor.model');
const walletTransactionModel = require('../models/walletTransaction.model');
const crypto = require('crypto');

// Error with an HTTP status (and an optional `code` the apps translate), so controllers can answer 4xx
const httpError = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });
module.exports.httpError = httpError;

const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
const withPeople = (query) => query.populate('user', 'fullname phone rating socketId').populate('captain');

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
    // Free loading/unloading time and the overtime rate, shown before booking
    fare.loadingFreeMinutes = rates.loadingFreeMinutes;
    fare.unloadingFreeMinutes = rates.unloadingFreeMinutes;
    fare.overtimePerMinute = rates.overtimePerMinute;
    // route length decides the payment schedule (advance for long trips)
    fare.distanceKm = Math.round(km * 10) / 10;

    return fare;
}

module.exports.getFare = getFare;


function getOtp(num) {
    return crypto.randomInt(Math.pow(10, num - 1), Math.pow(10, num)).toString();
}


// Price breakdown for one vehicle: fare, helpers, best offer or coupon, commission, payment schedule
async function quoteRide({ user, pickup, destination, vehicleType, helpers = 0, couponCode }) {
    const [ fare, rules ] = await Promise.all([ getFare(pickup, destination), settingService.getPaymentRules() ]);
    const helperCount = Number(helpers) || 0;
    const helperCharge = helperCount * fare.helperCharge;
    const quote = await pricingService.quote({
        userId: user,
        vehicleType,
        amount: fare[ vehicleType ] + helperCharge,
        couponCode,
    });
    return {
        ...quote,
        vehicleFare: fare[ vehicleType ],
        helpers: helperCount,
        helperCharge,
        distanceKm: fare.distanceKm,
        overtime: { loadingFreeMinutes: fare.loadingFreeMinutes, unloadingFreeMinutes: fare.unloadingFreeMinutes, perMinute: fare.overtimePerMinute },
        paymentPlan: pricingService.paymentPlan(quote.fare, fare.distanceKm, rules),
    };
}

module.exports.quoteRide = quoteRide;

// A customer can book once their Aadhaar is verified and their wallet has no unpaid dues
async function bookingBlocker(userId) {
    const account = await userModel.findById(userId).select('wallet aadhaar');
    if (account?.aadhaar?.status !== 'verified') {
        return httpError('Verify your Aadhaar once before your first booking.', 403, { code: 'AADHAAR_REQUIRED' });
    }
    const balance = account.wallet?.balance || 0;
    if (balance < 0) {
        return httpError(`You have unpaid dues of ${money(-balance)}. Add money to your wallet to clear them before booking again.`, 402, { code: 'WALLET_DUES', dues: -balance });
    }
    return null;
}
module.exports.bookingBlocker = bookingBlocker;

module.exports.createRide = async ({
    user, pickup, destination, vehicleType,
    goodsType, goodsWeight, receiverName, receiverPhone, helpers = 0, notes, couponCode
}) => {
    if (!user || !pickup || !destination || !vehicleType) {
        throw new Error('All fields are required');
    }
    const blocker = await bookingBlocker(user);
    if (blocker) throw blocker;

    const [ distanceTime, quote, fareRules ] = await Promise.all([
        mapService.getDistanceTime(pickup, destination),
        quoteRide({ user, pickup, destination, vehicleType, helpers, couponCode }),
        settingService.getFareSettings(),
    ]);
    if (quote.couponError) {
        throw httpError(quote.couponError, 400);
    }
    const { helpers: helperCount, helperCharge, paymentPlan: plan } = quote;

    // Long trips: the advance is taken before the order exists, so a failed payment leaves no order behind
    let advance = null;
    if (plan.advance > 0) {
        advance = await walletService.debit({
            account: 'user', accountId: user, amount: plan.advance, kind: 'advance',
            note: `${plan.advancePercent}% advance for a ${quote.distanceKm} km trip`,
        });
    }

    let ride;
    try {
        ride = await rideModel.create({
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
            loadingFreeMinutes: fareRules.loadingFreeMinutes,
            unloadingFreeMinutes: fareRules.unloadingFreeMinutes,
            overtimePerMinute: fareRules.overtimePerMinute,
            payment: {
                longTrip: plan.longTrip,
                limitKm: plan.limitKm,
                advancePercent: plan.advancePercent,
                beforeDeparturePercent: plan.beforeDeparturePercent,
                advance: plan.advance,
                advancePaidAt: advance ? new Date() : undefined,
                loading: plan.loading,
                delivery: plan.delivery,
            },
            amountPaid: plan.advance,
            paymentMethod: 'wallet',
            paymentStatus: plan.advance > 0 ? 'partial' : 'pending',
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
        });
    } catch (err) {
        if (advance) await walletService.credit({ account: 'user', accountId: user, amount: plan.advance, kind: 'refund', note: 'Booking could not be placed' });
        throw err;
    }
    if (advance) await walletTransactionModel.updateOne({ _id: advance.transaction._id }, { ride: ride._id });

    return ride;
}

// Owner's share set on the fleet vehicle this driver is using (0 for independent drivers)
async function ownerPercentFor(captain) {
    if (!captain.vendor) return 0;
    const vendor = await vendorModel.findOne({ _id: captain.vendor, 'vehicles.driver': captain._id }, { 'vehicles.$': 1 }).lean();
    return vendor?.vehicles?.[ 0 ]?.ownerCommissionPercent || 0;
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
        stage: 'to_pickup',
        captain: captain._id,
        ...(captain.vendor ? { vendor: captain.vendor } : {}),
    }, { new: true })

    if (!accepted) {
        const exists = await rideModel.exists({ _id: rideId });
        throw exists
            ? httpError('This order was already taken by another driver or cancelled by the customer.', 409, { code: 'ORDER_TAKEN' })
            : httpError('Ride not found', 404);
    }

    // the split now that the driver (and their fleet owner) is known
    if (accepted.commissionPercent !== undefined && accepted.commissionPercent !== null) {
        const split = pricingService.splitFare({
            fare: accepted.fare,
            commissionPercent: accepted.commissionPercent,
            ownerPercent: await ownerPercentFor(captain),
        });
        await rideModel.updateOne({ _id: rideId }, split);
    }

    // includes the OTP; the controller sends it to the customer only
    return withPeople(rideModel.findOne({ _id: rideId })).select('+otp');
}

// Driver reached pickup and entered the customer's OTP: the loading clock starts
module.exports.startRide = async ({ rideId, otp, captain }) => {
    if (!rideId || !otp) {
        throw httpError('Ride id and OTP are required');
    }

    // only the driver who accepted the order may start it
    const ride = await rideModel.findOne({
        _id: rideId,
        captain: captain._id
    }).select('+otp');

    if (!ride) {
        throw httpError('Ride not found', 404);
    }
    if (ride.status !== 'accepted') {
        throw httpError('Ride not accepted', 400, { code: 'WRONG_STAGE' });
    }
    if (ride.otp !== otp) {
        throw httpError('Invalid OTP', 400, { code: 'OTP_WRONG' });
    }

    const started = await rideModel.findOneAndUpdate(
        { _id: rideId, status: 'accepted' },
        { status: 'ongoing', stage: 'loading', reachedPickupAt: new Date() },
        { new: true }
    );
    if (!started) throw httpError('Ride not accepted', 400, { code: 'WRONG_STAGE' });
    return withPeople(rideModel.findById(rideId));
}

// Minutes past the free time between two moments, and what they cost
function overtimeBetween(from, to, freeMinutes, perMinute) {
    if (!from) return { minutes: 0, charge: 0 };
    const elapsed = Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 60000);
    const minutes = Math.max(0, elapsed - (Number.isFinite(freeMinutes) ? freeMinutes : 60));
    return { minutes, charge: Math.round(minutes * (Number.isFinite(perMinute) ? perMinute : 2)) };
}
module.exports.overtimeBetween = overtimeBetween;

// Moves a driver's order from one stage to the next, or explains why it can't
async function advanceStage({ rideId, captain, from, update }) {
    const ride = await rideModel.findOneAndUpdate(
        { _id: rideId, captain: captain._id, status: 'ongoing', stage: { $in: [].concat(from) } },
        update,
        { new: true }
    );
    if (ride) return withPeople(rideModel.findById(ride._id));

    const current = await rideModel.findOne({ _id: rideId, captain: captain._id }).select('stage status').lean();
    if (!current) throw httpError('Ride not found', 404);
    if (current.stage === 'awaiting_payment') {
        throw httpError('The customer has not paid 80% of the fare yet. You can start once the app shows it as paid.', 409, { code: 'PAYMENT_PENDING' });
    }
    throw httpError('This step is already done or not possible right now.', 409, { code: 'WRONG_STAGE', stage: current.stage });
}

// Driver: loading complete. Loading overtime is fixed now; the customer is asked to pay up to 80%.
module.exports.loadingComplete = async ({ rideId, captain }) => {
    const ride = await rideModel.findOne({ _id: rideId, captain: captain._id, status: 'ongoing', stage: 'loading' });
    if (!ride) return advanceStage({ rideId, captain, from: 'loading', update: {} });

    const now = new Date();
    const overtime = overtimeBetween(ride.reachedPickupAt, now, ride.loadingFreeMinutes, ride.overtimePerMinute);
    const due = ride.payment?.loadingPaidAt ? 0 : (ride.payment?.loading || 0);
    return advanceStage({
        rideId, captain, from: 'loading',
        update: {
            stage: due > 0 ? 'awaiting_payment' : 'ready',
            loadingCompletedAt: now,
            loadingOvertimeMinutes: overtime.minutes,
            loadingOvertimeCharge: overtime.charge,
        },
    });
}

// Customer: pays the amount due after loading from the wallet (no going below zero here)
module.exports.payLoading = async ({ rideId, userId }) => {
    // claim the step first, so a double tap can't charge twice
    const claimed = await rideModel.findOneAndUpdate(
        { _id: rideId, user: userId, stage: 'awaiting_payment', 'payment.loadingPaidAt': null },
        { stage: 'ready', 'payment.loadingPaidAt': new Date() },
        { new: true }
    );
    if (!claimed) {
        const exists = await rideModel.exists({ _id: rideId, user: userId });
        throw exists ? httpError('There is nothing to pay for this order right now.', 409, { code: 'NOTHING_DUE' }) : httpError('Order not found', 404);
    }
    try {
        await walletService.debit({
            account: 'user', accountId: userId, amount: claimed.payment.loading, kind: 'loading', ride: claimed._id,
            note: `Paid after loading (${claimed.payment.beforeDeparturePercent}% of the fare in total)`,
        });
    } catch (err) {
        await rideModel.updateOne({ _id: rideId }, { stage: 'awaiting_payment', $unset: { 'payment.loadingPaidAt': '' } });
        throw err;
    }
    return withPeople(rideModel.findByIdAndUpdate(rideId, {
        $inc: { amountPaid: claimed.payment.loading },
        paymentStatus: 'partial',
        paymentMethod: 'wallet',
    }, { new: true }));
}

// Driver: start the trip (only once 80% is paid)
module.exports.depart = ({ rideId, captain }) => advanceStage({
    rideId, captain, from: 'ready', update: { stage: 'in_transit', departedAt: new Date() },
});

// Driver: reached the drop; the unloading clock starts
module.exports.reachedDrop = ({ rideId, captain }) => advanceStage({
    rideId, captain, from: 'in_transit', update: { stage: 'unloading', reachedDropAt: new Date() },
});

// Driver: unloading complete. Overtime is added, the split recalculated and the rest taken from the
// wallet, even if that pushes it below zero (unpaid dues).
module.exports.endRide = async ({ rideId, captain }) => {
    if (!rideId) {
        throw httpError('Ride id is required')
    }

    const ride = await rideModel.findOne({ _id: rideId, captain: captain._id });
    if (!ride) {
        throw httpError('Ride not found', 404)
    }
    if (ride.status !== 'ongoing') {
        throw httpError('Ride not ongoing', 400, { code: 'WRONG_STAGE' })
    }
    if (!ride.stage) return endLegacyRide(ride);
    if (ride.stage !== 'unloading') {
        throw httpError('Mark "Reached drop" first; unloading is finished after that.', 409, { code: 'WRONG_STAGE', stage: ride.stage });
    }

    const completedAt = new Date();
    const unloading = overtimeBetween(ride.reachedDropAt, completedAt, ride.unloadingFreeMinutes, ride.overtimePerMinute);
    const overtimeCharge = (ride.loadingOvertimeCharge || 0) + unloading.charge;
    const fare = ride.fare + overtimeCharge;
    const split = pricingService.splitFare({ fare, commissionPercent: ride.commissionPercent, ownerPercent: ride.ownerCommissionPercent });
    const delivery = Math.max(0, fare - (ride.amountPaid || 0));

    // only an order still in unloading can be finished, so finishing twice can't charge twice
    const claimed = await rideModel.findOneAndUpdate(
        { _id: rideId, status: 'ongoing', stage: 'unloading' },
        {
            status: 'completed', stage: 'done', completedAt,
            unloadingOvertimeMinutes: unloading.minutes, unloadingOvertimeCharge: unloading.charge,
            overtimeCharge, fare, ...split,
            'payment.delivery': delivery, paymentMethod: 'wallet',
        },
        { new: true }
    );
    if (!claimed) throw httpError('Ride not ongoing', 400, { code: 'WRONG_STAGE' });

    const paid = await walletService.debit({
        account: 'user', accountId: ride.user, amount: delivery, kind: 'delivery', ride: ride._id, allowNegative: true,
        note: overtimeCharge ? `Rest of the fare + ${money(overtimeCharge)} overtime` : 'Rest of the fare at delivery',
    });
    const unpaid = paid.balance < 0 ? Math.min(delivery, -paid.balance) : 0;
    return withPeople(rideModel.findByIdAndUpdate(rideId, {
        'payment.deliveryPaidAt': completedAt,
        'payment.unpaid': unpaid,
        amountPaid: (ride.amountPaid || 0) + delivery,
        paymentStatus: 'paid',
        paidAt: completedAt,
    }, { new: true }));
}

// Orders booked before the wallet existed: the driver confirms the cash (or online payment)
async function endLegacyRide(ride) {
    const payment = {}
    if (ride.paymentStatus !== 'paid') {
        const { allowCash, online } = await paymentService.getConfig()
        if (online && !allowCash) {
            throw httpError('The rider has not paid online yet')
        }
        Object.assign(payment, { paymentMethod: 'cash', paymentStatus: 'paid', paidAt: new Date() })
    }
    const updated = await rideModel.findOneAndUpdate(
        { _id: ride._id, status: 'ongoing' },
        { status: 'completed', completedAt: new Date(), ...payment },
        { new: true, timestamps: true }
    )
    if (!updated) throw httpError('Ride not ongoing')
    return withPeople(rideModel.findById(ride._id))
}

// Money back to the customer's wallet (cancellations, refunds)
async function refundToWallet(ride, amount, note) {
    const value = Math.round(amount || 0);
    if (value <= 0) return 0;
    await walletService.credit({ account: 'user', accountId: ride.user._id || ride.user, amount: value, kind: 'refund', ride: ride._id, note });
    await rideModel.updateOne({ _id: ride._id }, { $inc: { 'payment.refunded': value } });
    return value;
}
module.exports.refundToWallet = refundToWallet;

// The driver's order in progress, for the trip screen after a refresh
module.exports.captainActiveRide = (captainId) => rideModel
    .findOne({ captain: captainId, status: { $in: [ 'accepted', 'ongoing' ] } })
    .sort({ createdAt: -1 })
    .populate('user', 'fullname phone rating');

// Customer cancels before the goods are loaded. Any advance comes back to the wallet, minus the
// cancellation fee (only charged once a driver has accepted).
module.exports.cancelRide = async ({ rideId, userId }) => {
    if (!rideId) {
        throw new Error('Ride id is required');
    }

    // status condition again so a driver starting the order at the same moment wins
    const ride = await rideModel.findOneAndUpdate(
        { _id: rideId, user: userId, status: { $in: [ 'pending', 'accepted' ] } },
        { status: 'cancelled', cancelledBy: 'user' },
        { new: false }
    ).populate('user').populate('captain');
    if (!ride) {
        throw httpError('This order can no longer be cancelled.', 409);
    }

    const paid = ride.amountPaid || 0;
    if (paid > 0) {
        const rules = await settingService.getPaymentRules();
        const fee = ride.status === 'accepted' ? Math.min(paid, Math.round(paid * (rules.cancellationFeePercent || 0) / 100)) : 0;
        await refundToWallet(ride, paid - fee, fee ? `Advance refunded, ${money(fee)} cancellation fee kept` : 'Advance refunded');
        await rideModel.updateOne({ _id: rideId }, { 'payment.cancellationFee': fee, paymentStatus: fee ? 'partial' : 'refunded' });
    }
    return ride;
};

// Quick tags each side can add to a rating
const DRIVER_TAGS = [ 'On time', 'Careful with goods', 'Polite', 'Helped with loading', 'Arrived late', 'Rough handling', 'Asked for extra money' ];
const CUSTOMER_TAGS = [ 'Ready on time', 'Goods packed well', 'Helpful', 'Delayed loading', 'Payment issue', 'Rude behaviour' ];
module.exports.RATING_TAGS = { driver: DRIVER_TAGS, customer: CUSTOMER_TAGS };
const cleanTags = (tags, allowed) => [ ...new Set((Array.isArray(tags) ? tags : []).filter(t => allowed.includes(t))) ];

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

// Recomputes a customer's average from the stars drivers gave
async function refreshUserRating(userId) {
    const [ summary ] = await rideModel.aggregate([
        { $match: { user: userId, 'customerRating.stars': { $gte: 1 } } },
        { $group: { _id: null, average: { $avg: '$customerRating.stars' }, count: { $sum: 1 } } },
    ]);
    const rating = summary
        ? { average: Math.round(summary.average * 10) / 10, count: summary.count }
        : { average: 0, count: 0 };
    await userModel.updateOne({ _id: userId }, { rating });
    return rating;
}

module.exports.refreshUserRating = refreshUserRating;

// Customer rates the driver of one of their completed orders, once
module.exports.rateRide = async ({ rideId, userId, stars, comment, tags }) => {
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
        { rating: { stars: Number(stars), comment: comment?.trim() || undefined, tags: cleanTags(tags, DRIVER_TAGS), ratedAt: new Date() } },
        { new: true }
    );
    if (!updated) {
        throw httpError('You have already rated this order.', 409);
    }
    const captainRating = await refreshCaptainRating(ride.captain);
    return { rating: updated.rating, captainRating };
};

// Driver rates the customer of one of their completed orders, once
module.exports.rateCustomer = async ({ rideId, captainId, stars, comment, tags }) => {
    const ride = await rideModel.findOne({ _id: rideId, captain: captainId });
    if (!ride) throw httpError('Order not found', 404);
    if (ride.status !== 'completed') throw httpError('You can rate the customer after the delivery is finished.');

    const updated = await rideModel.findOneAndUpdate(
        { _id: rideId, 'customerRating.stars': { $exists: false } },
        { customerRating: { stars: Number(stars), comment: comment?.trim() || undefined, tags: cleanTags(tags, CUSTOMER_TAGS), ratedAt: new Date() } },
        { new: true }
    );
    if (!updated) throw httpError('You have already rated this customer for this order.', 409);
    const customerRating = await refreshUserRating(ride.user);
    return { rating: updated.customerRating, customerRating };
};

// "Not now" on a rating prompt: asked once more, then not again
module.exports.skipRating = (rideId, filter, field) => rideModel.updateOne({ _id: rideId, ...filter }, { $inc: { [ field ]: 1 } });

// Latest delivered order of the last 3 days still waiting for this side's rating
const RECENT_MS = 3 * 24 * 60 * 60 * 1000;
module.exports.unratedForCustomer = (userId) => rideModel.findOne({
    user: userId,
    status: 'completed',
    captain: { $exists: true },
    'rating.stars': { $exists: false },
    ratingSkipped: { $ne: true },
    ratingSkips: { $not: { $gte: 2 } },
    completedAt: { $gte: new Date(Date.now() - RECENT_MS) },
}).sort({ completedAt: -1 }).populate('captain', 'fullname vehicle rating');

module.exports.unratedForDriver = (captainId) => rideModel.findOne({
    captain: captainId,
    status: 'completed',
    'customerRating.stars': { $exists: false },
    customerRatingSkips: { $not: { $gte: 2 } },
    completedAt: { $gte: new Date(Date.now() - RECENT_MS) },
}).sort({ completedAt: -1 }).populate('user', 'fullname rating').select('pickup destination fare completedAt user goodsType goodsWeight');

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
            .populate('user', 'fullname rating')
            .select('-signature -orderId -receiverPhone -otp'),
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



