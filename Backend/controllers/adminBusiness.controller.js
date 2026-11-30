// Admin: customer wallets, payment rules, driver milestones and two-way ratings
const mongoose = require('mongoose');
const { validationResult } = require('express-validator');
const userModel = require('../models/user.model');
const captainModel = require('../models/captain.model');
const rideModel = require('../models/ride.model');
const milestoneModel = require('../models/milestone.model');
const milestoneRewardModel = require('../models/milestoneReward.model');
const walletTransactionModel = require('../models/walletTransaction.model');
const walletService = require('../services/wallet.service');
const settingService = require('../services/setting.service');
const rideService = require('../services/ride.service');
const { getPagination, paginated } = require('../services/admin.service');

const handle = (fn) => async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ]?.msg });
    try {
        await fn(req, res);
    } catch (err) {
        if (!err.status) console.error('Admin API error:', err);
        if (!res.headersSent) res.status(err.status || 500).json({ message: err.message || 'Something went wrong', code: err.code });
    }
};

// ---------- Wallets ----------

module.exports.getWallet = handle(async (req, res) => {
    const account = req.params.account === 'captains' ? 'captain' : 'user';
    res.status(200).json(await walletService.statement(account, req.params.id, { page: req.query.page }));
});

// Credit (+) or debit (-) a customer's or driver's wallet with a note, e.g. a goodwill credit
module.exports.adjustWallet = handle(async (req, res) => {
    const account = req.params.account === 'captains' ? 'captain' : 'user';
    const amount = Math.round(Number(req.body.amount));
    const common = { account, accountId: req.params.id, kind: 'adjustment', note: req.body.note.trim(), createdBy: req.admin._id };
    const result = amount > 0
        ? await walletService.credit({ ...common, amount })
        : await walletService.debit({ ...common, amount: -amount, allowNegative: true });
    res.status(200).json({ balance: result.balance });
});

// Customers who owe money (negative wallet)
module.exports.listDues = handle(async (req, res) => {
    const users = await userModel.find({ 'wallet.balance': { $lt: 0 } }).select('fullname email phone wallet isBlocked aadhaar.status aadhaar.masked').sort({ 'wallet.balance': 1 }).limit(200).lean();
    res.status(200).json({ items: users, total: users.reduce((sum, u) => sum - u.wallet.balance, 0) });
});

// ---------- Payment rules ----------

module.exports.getPaymentRules = handle(async (req, res) => res.status(200).json(await settingService.getPaymentRules()));

module.exports.updatePaymentRules = handle(async (req, res) => {
    const b = req.body;
    if (Number(b.advancePercent) > Number(b.beforeDeparturePercent)) {
        return res.status(400).json({ message: 'The advance cannot be more than the share paid before the goods leave pickup.' });
    }
    res.status(200).json(await settingService.updatePaymentRules({
        longTripKm: Number(b.longTripKm),
        advancePercent: Number(b.advancePercent),
        beforeDeparturePercent: Number(b.beforeDeparturePercent),
        cancellationFeePercent: Number(b.cancellationFeePercent),
        minTopup: Number(b.minTopup),
        maxTopup: Number(b.maxTopup),
        testTopups: b.testTopups === true,
    }));
});

// ---------- Milestones ----------

const milestoneFields = (b) => ({
    title: b.title.trim(),
    distanceKm: Number(b.distanceKm),
    reward: Math.round(Number(b.reward)),
    repeating: b.repeating === true,
    isActive: b.isActive !== false,
});

module.exports.listMilestones = handle(async (req, res) => {
    const [ milestones, totals ] = await Promise.all([
        milestoneModel.find().sort({ distanceKm: 1 }).lean(),
        milestoneRewardModel.aggregate([ { $group: { _id: '$milestone', count: { $sum: 1 }, paid: { $sum: '$reward' }, drivers: { $addToSet: '$captain' } } } ]),
    ]);
    const byId = new Map(totals.map(t => [ String(t._id), t ]));
    res.status(200).json(milestones.map(m => {
        const t = byId.get(String(m._id));
        return { ...m, rewardsPaid: t?.count || 0, amountPaid: t?.paid || 0, drivers: t?.drivers?.length || 0 };
    }));
});

module.exports.createMilestone = handle(async (req, res) => {
    res.status(201).json(await milestoneModel.create({ ...milestoneFields(req.body), startsAt: new Date() }));
});

module.exports.updateMilestone = handle(async (req, res) => {
    const milestone = await milestoneModel.findByIdAndUpdate(req.params.id, milestoneFields(req.body), { new: true, runValidators: true });
    if (!milestone) return res.status(404).json({ message: 'Milestone not found' });
    res.status(200).json(milestone);
});

// Rewards already paid stay with the drivers
module.exports.deleteMilestone = handle(async (req, res) => {
    const milestone = await milestoneModel.findByIdAndDelete(req.params.id);
    if (!milestone) return res.status(404).json({ message: 'Milestone not found' });
    res.status(200).json({ message: 'Milestone deleted' });
});

module.exports.listRewards = handle(async (req, res) => {
    const pagination = getPagination(req.query);
    const filter = req.query.captain ? { captain: req.query.captain } : {};
    const [ items, total ] = await Promise.all([
        milestoneRewardModel.find(filter).sort({ createdAt: -1 }).skip(pagination.skip).limit(pagination.limit)
            .populate('captain', 'fullname vehicle.plate').populate('vendor', 'businessName').lean(),
        milestoneRewardModel.countDocuments(filter),
    ]);
    res.status(200).json(paginated(items, total, pagination));
});

// ---------- Ratings ----------

const SIDES = {
    driver: { field: 'rating', label: 'Customer → driver' },
    customer: { field: 'customerRating', label: 'Driver → customer' },
};

module.exports.listRatings = handle(async (req, res) => {
    const side = SIDES[ req.query.side ] ? req.query.side : 'driver';
    const { field } = SIDES[ side ];
    const pagination = getPagination(req.query);
    const filter = { [ `${field}.stars` ]: { $gte: 1 } };
    if (req.query.maxStars) filter[ `${field}.stars` ] = { $gte: 1, $lte: Number(req.query.maxStars) };
    if (req.query.withComment === 'true') filter[ `${field}.comment` ] = { $exists: true, $ne: '' };

    const [ items, total ] = await Promise.all([
        rideModel.find(filter).sort({ [ `${field}.ratedAt` ]: -1 }).skip(pagination.skip).limit(pagination.limit)
            .select(`${field} pickup destination completedAt user captain`)
            .populate('user', 'fullname email rating').populate('captain', 'fullname email rating vehicle.plate').lean(),
        rideModel.countDocuments(filter),
    ]);
    res.status(200).json({ side, ...paginated(items.map(r => ({ ...r, review: r[ field ] })), total, pagination) });
});

// Removes an abusive comment; the stars stay
module.exports.removeRatingComment = handle(async (req, res) => {
    const field = SIDES[ req.body.side ]?.field;
    if (!field) return res.status(400).json({ message: 'side must be driver or customer' });
    const ride = await rideModel.findOneAndUpdate(
        { _id: req.params.id, [ `${field}.stars` ]: { $gte: 1 } },
        { $unset: { [ `${field}.comment` ]: '' }, $set: { [ `${field}.commentRemoved`]: true } },
        { new: true }
    );
    if (!ride) return res.status(404).json({ message: 'Rating not found' });
    res.status(200).json({ review: ride[ field ] });
});

// Drivers and customers whose average is below the admin's threshold
module.exports.flagged = handle(async (req, res) => {
    const rules = await settingService.getRatingRules();
    const below = { 'rating.average': { $gt: 0, $lt: rules.flagBelow }, 'rating.count': { $gte: rules.minRatings } };
    const [ drivers, customers ] = await Promise.all([
        captainModel.find(below).select('fullname email phone rating isBlocked vehicle.plate vendor').populate('vendor', 'businessName').sort({ 'rating.average': 1 }).lean(),
        userModel.find(below).select('fullname email phone rating isBlocked').sort({ 'rating.average': 1 }).lean(),
    ]);
    res.status(200).json({ rules, drivers, customers });
});

module.exports.getRatingRules = handle(async (req, res) => res.status(200).json(await settingService.getRatingRules()));

module.exports.updateRatingRules = handle(async (req, res) => {
    res.status(200).json(await settingService.updateRatingRules({ flagBelow: Number(req.body.flagBelow), minRatings: Number(req.body.minRatings) }));
});

module.exports.ratingTags = (req, res) => res.status(200).json(rideService.RATING_TAGS);

