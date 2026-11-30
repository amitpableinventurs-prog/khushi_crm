const mongoose = require('mongoose');
const { VEHICLE_TYPES, MAX_HELPERS } = require('../config/vehicles');


const rideSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'user',
        required: true
    },
    captain: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'captain',
    },
    // Fleet owner of the driver when the order was accepted, so a driver who
    // changes fleets doesn't take their past orders along to the new owner
    vendor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'vendor',
        index: true,
    },
    pickup: {
        type: String,
        required: true,
    },
    destination: {
        type: String,
        required: true,
    },
    fare: {
        type: Number,
        required: true,
    }, // what the customer pays, after any discount

    // Discount (an automatic offer or a coupon), fixed when the order is placed
    fareBeforeDiscount: { type: Number },
    discount: { type: Number, default: 0 },
    promoId: { type: mongoose.Schema.Types.ObjectId, ref: 'promo' },
    promoKind: { type: String, enum: [ 'offer', 'coupon' ] },
    promoTitle: { type: String },
    couponCode: { type: String },

    // Split of `fare`: platform commission first (rate for the booking time), then the fleet owner's
    // share for the vehicle (a % of the full fare, set per vehicle); the rest is the driver's payout
    commissionPercent: { type: Number },
    commissionRule: { type: String }, // name of the matching time slot, or 'Default'
    commission: { type: Number },
    ownerCommissionPercent: { type: Number, default: 0 },
    ownerCommission: { type: Number, default: 0 },
    driverEarning: { type: Number },

    status: {
        type: String,
        enum: [ 'pending', 'accepted', "ongoing", 'completed', 'cancelled' ],
        default: 'pending',
    },

    duration: {
        type: Number,
    }, // in seconds

    distance: {
        type: Number,
    }, // in meters

    paymentID: {
        type: String,
    },
    orderId: {
        type: String,
    },
    signature: {
        type: String,
    },

    otp: {
        type: String,
        select: false,
        required: true,
    },
    completedAt: {
        type: Date,
    },
    vehicleType: {
        type: String,
        enum: VEHICLE_TYPES,
    },
    // What is being moved and who receives it at the drop location
    goodsType: {
        type: String,
        trim: true,
    },
    goodsWeight: {
        type: Number,
        min: 0,
    }, // in kg
    receiverName: {
        type: String,
        trim: true,
    },
    receiverPhone: {
        type: String,
        trim: true,
    },
    helpers: {
        type: Number,
        default: 0,
        min: 0,
        max: MAX_HELPERS,
    }, // loading helpers requested
    helperCharge: {
        type: Number,
        default: 0,
    }, // total helper amount already included in fare
    notes: {
        type: String,
        trim: true,
    },
    // Where an accepted order is, step by step (status stays 'accepted' / 'ongoing' for older screens):
    // to_pickup -> loading (OTP verified at pickup) -> awaiting_payment (loading complete, customer pays
    // up to 80%) -> ready -> in_transit -> unloading (reached drop) -> done (unloading complete)
    stage: { type: String, enum: [ 'to_pickup', 'loading', 'awaiting_payment', 'ready', 'in_transit', 'unloading', 'done' ] },
    reachedPickupAt: { type: Date }, // reached pickup and the customer's OTP was verified: loading clock starts
    loadingCompletedAt: { type: Date },
    departedAt: { type: Date },
    reachedDropAt: { type: Date }, // unloading clock starts

    // Loading/unloading overtime: rule fixed at booking, amounts worked out when each clock stops
    loadingFreeMinutes: { type: Number },
    unloadingFreeMinutes: { type: Number },
    overtimePerMinute: { type: Number },
    loadingOvertimeMinutes: { type: Number, default: 0 },
    loadingOvertimeCharge: { type: Number, default: 0 },
    unloadingOvertimeMinutes: { type: Number, default: 0 },
    unloadingOvertimeCharge: { type: Number, default: 0 },
    overtimeCharge: { type: Number, default: 0 }, // both together; added to `fare` when the order is completed
    overtimeAlerts: { // when the customer was told: 10 min of free time left / overtime started
        loadingWarned: Date, loadingStarted: Date, unloadingWarned: Date, unloadingStarted: Date,
    },

    // What the customer pays from the wallet, and when (rule fixed at booking; see payment.service)
    payment: {
        longTrip: Boolean, // route longer than the admin's limit (100 km): advance at booking
        limitKm: Number,
        advancePercent: Number,
        beforeDeparturePercent: Number, // share of the fare paid before the goods leave pickup (80%)
        advance: { type: Number, default: 0 },
        advancePaidAt: Date,
        loading: { type: Number, default: 0 }, // asked for when loading is complete
        loadingPaidAt: Date,
        delivery: { type: Number, default: 0 }, // the rest plus overtime, taken at delivery
        deliveryPaidAt: Date,
        unpaid: { type: Number, default: 0 }, // part of the delivery amount that pushed the wallet below zero
        refunded: { type: Number, default: 0 },
        cancellationFee: { type: Number, default: 0 },
    },
    amountPaid: { type: Number, default: 0 },
    cancelledBy: {
        type: String,
        enum: [ 'user', 'admin' ],
    },
    cancelReason: {
        type: String,
    },
    paymentMethod: {
        type: String,
        enum: [ 'cash', 'online', 'wallet' ],
    },
    paymentStatus: {
        type: String,
        enum: [ 'pending', 'partial', 'paid', 'refunded' ],
        default: 'pending',
    },
    paidAt: {
        type: Date,
    },
    refundId: {
        type: String,
    },
    refundedAt: {
        type: Date,
    },
    // Customer's rating of the driver, given once after the delivery is completed
    rating: {
        stars: { type: Number, min: 1, max: 5 },
        comment: { type: String, trim: true, maxlength: 300 },
        tags: [ String ],
        ratedAt: { type: Date },
        commentRemoved: { type: Boolean }, // an admin removed an abusive comment
    },
    ratingSkipped: { type: Boolean }, // older orders: customer chose "Not now"
    ratingSkips: { type: Number, default: 0 }, // "Not now" taps; the customer is asked once more
    // Driver's rating of the customer
    customerRating: {
        stars: { type: Number, min: 1, max: 5 },
        comment: { type: String, trim: true, maxlength: 300 },
        tags: [ String ],
        ratedAt: { type: Date },
        commentRemoved: { type: Boolean },
    },
    customerRatingSkips: { type: Number, default: 0 },
}, { timestamps: true })

module.exports = mongoose.model('ride', rideSchema);