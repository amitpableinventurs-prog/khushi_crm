const settingModel = require('../models/setting.model');
const {
    VEHICLES, VEHICLE_TYPES, DEFAULT_HELPER_CHARGE,
    DEFAULT_LOADING_FREE_MINUTES, DEFAULT_UNLOADING_FREE_MINUTES, DEFAULT_OVERTIME_PER_MINUTE, DEFAULT_OVERTIME_WARN_MINUTES,
} = require('../config/vehicles');

// Used until an admin saves custom rates
const DEFAULT_FARES = Object.fromEntries(VEHICLES.map(v => [ v.key, v.fare ]));

module.exports.VEHICLE_TYPES = VEHICLE_TYPES;

// Returns { <vehicleType>: { baseFare, perKm, perMinute }, ..., helperCharge, loading/unloading overtime rules }
module.exports.getFareSettings = async () => {
    const setting = await settingModel.findOne({ key: 'fares' }).lean();
    const saved = setting?.value || {};

    const fares = Object.fromEntries(Object.entries(DEFAULT_FARES).map(([ type, defaults ]) => (
        [ type, { ...defaults, ...saved[ type ] } ]
    )));
    // Charged per loading helper
    fares.helperCharge = Number.isFinite(saved.helperCharge) ? saved.helperCharge : DEFAULT_HELPER_CHARGE;
    // Overtime: free minutes for loading and for unloading, then a charge per minute
    const num = (value, fallback) => Number.isFinite(value) ? value : fallback;
    fares.loadingFreeMinutes = num(saved.loadingFreeMinutes, DEFAULT_LOADING_FREE_MINUTES);
    fares.unloadingFreeMinutes = num(saved.unloadingFreeMinutes, DEFAULT_UNLOADING_FREE_MINUTES);
    fares.overtimePerMinute = num(saved.overtimePerMinute, DEFAULT_OVERTIME_PER_MINUTE);
    fares.overtimeWarnMinutes = num(saved.overtimeWarnMinutes, DEFAULT_OVERTIME_WARN_MINUTES);
    return fares;
}

module.exports.updateFareSettings = async (fares) => {
    await settingModel.findOneAndUpdate(
        { key: 'fares' },
        { value: fares },
        { upsert: true }
    );
    return module.exports.getFareSettings();
}

// ---------- Platform commission ----------
// { defaultPercent, slots: [ { name, start: 'HH:MM', end: 'HH:MM', days: [0-6], vehicleTypes: [], percent } ] }
// The first slot that matches the booking time (India time) wins; otherwise defaultPercent.
const DEFAULT_COMMISSION = { defaultPercent: 20, slots: [] };

module.exports.getCommissionSettings = async () => {
    const setting = await settingModel.findOne({ key: 'commission' }).lean();
    return { ...DEFAULT_COMMISSION, ...setting?.value };
}

module.exports.updateCommissionSettings = async (value) => {
    await settingModel.findOneAndUpdate({ key: 'commission' }, { value }, { upsert: true });
    return module.exports.getCommissionSettings();
}

// ---------- Payment rules (wallet, payment schedule by distance, cancellation) ----------
// Trips longer than `longTripKm` pay `advancePercent` at booking. Every trip must have paid
// `beforeDeparturePercent` of the fare before the goods leave pickup; the rest (plus overtime)
// is taken at delivery.
const DEFAULT_PAYMENT_RULES = {
    longTripKm: 100,
    advancePercent: 20,
    beforeDeparturePercent: 80,
    cancellationFeePercent: 0, // of the advance, when a customer cancels after paying it
    minTopup: 100,
    maxTopup: 100000,
    // lets customers add money without a payment gateway, for testing only
    testTopups: false,
};

module.exports.getPaymentRules = async () => {
    const setting = await settingModel.findOne({ key: 'paymentRules' }).lean();
    return { ...DEFAULT_PAYMENT_RULES, ...setting?.value };
}

module.exports.updatePaymentRules = async (value) => {
    await settingModel.findOneAndUpdate({ key: 'paymentRules' }, { value }, { upsert: true });
    return module.exports.getPaymentRules();
}

// ---------- Ratings ----------
// Drivers and customers whose average falls below `flagBelow` (after at least `minRatings`) are flagged in admin
const DEFAULT_RATING_RULES = { flagBelow: 3, minRatings: 3 };

module.exports.getRatingRules = async () => {
    const setting = await settingModel.findOne({ key: 'ratingRules' }).lean();
    return { ...DEFAULT_RATING_RULES, ...setting?.value };
}

module.exports.updateRatingRules = async (value) => {
    await settingModel.findOneAndUpdate({ key: 'ratingRules' }, { value }, { upsert: true });
    return module.exports.getRatingRules();
}
