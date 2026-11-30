const adminModel = require('../models/admin.model');
const userModel = require('../models/user.model');
const captainModel = require('../models/captain.model');
const vendorModel = require('../models/vendor.model');
const vendorService = require('../services/vendor.service');
const walletService = require('../services/wallet.service');
const aadhaarService = require('../services/aadhaar.service');
const milestoneService = require('../services/milestone.service');
const rideService = require('../services/ride.service');
const rideModel = require('../models/ride.model');
const promoModel = require('../models/promo.model');
const blackListTokenModel = require('../models/blackListToken.model');
const adminService = require('../services/admin.service');
const settingService = require('../services/setting.service');
const { sendMessageToSocketId } = require('../socket');
const notificationService = require('../services/notification.service');
const notificationLogModel = require('../models/notificationLog.model');
const paymentService = require('../services/payment.service');
const twilioService = require('../services/twilio.service');
const fcmService = require('../services/fcm.service');
const { validationResult } = require('express-validator');
const { vehicleLabel } = require('../config/vehicles');

const { RIDE_STATUSES, ACTIVE_STATUSES, escapeRegex, getPagination, paginated } = adminService;

const USER_FIELDS = 'fullname email phone isBlocked createdAt wallet aadhaar.status aadhaar.name aadhaar.masked aadhaar.verifiedAt aadhaar.provider rating';
const CAPTAIN_FIELDS = 'fullname email phone status isBlocked vehicle location createdAt kyc.status kyc.documentsSubmitted kyc.submittedAt kyc.reviewedAt kyc.reviewNote rating vendor vendorJoinedAt wallet language';
const VENDOR_REF = 'businessName fullname phone email fleetCode isBlocked';

const validate = (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ]?.msg });
        return false;
    }
    return true;
}

// Wraps a handler so unexpected errors become a 500 JSON response
const handle = (fn) => async (req, res) => {
    try {
        if (!validate(req, res)) return;
        await fn(req, res);
    } catch (err) {
        console.error('Admin API error:', err);
        if (!res.headersSent) {
            res.status(500).json({ message: err.message || 'Something went wrong' });
        }
    }
}

const populateRide = (query) => query
    .populate('user', 'fullname email')
    .populate('captain', 'fullname email vehicle')
    .populate('vendor', 'businessName');

// ---------- Auth & admin accounts ----------

module.exports.loginAdmin = handle(async (req, res) => {
    const { email, password } = req.body;
    const admin = await adminModel.findOne({ email: email.toLowerCase().trim() }).select('+password');

    if (!admin || !(await admin.comparePassword(password))) {
        return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = admin.generateAuthToken();
    admin.password = undefined;

    res.status(200).json({ token, admin });
});

module.exports.getAdminProfile = handle(async (req, res) => {
    res.status(200).json(req.admin);
});

module.exports.updateAdminProfile = handle(async (req, res) => {
    const admin = await adminModel.findByIdAndUpdate(req.admin._id, { fullname: req.body.fullname.trim() }, { new: true });
    res.status(200).json(admin);
});

module.exports.changePassword = handle(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const admin = await adminModel.findById(req.admin._id).select('+password');

    if (!(await admin.comparePassword(currentPassword))) {
        return res.status(400).json({ message: 'Current password is incorrect' });
    }

    admin.password = await adminModel.hashPassword(newPassword);
    await admin.save();

    res.status(200).json({ message: 'Password updated' });
});

module.exports.logoutAdmin = handle(async (req, res) => {
    await blackListTokenModel.create({ token: req.token });
    res.status(200).json({ message: 'Logged out' });
});

module.exports.listAdmins = handle(async (req, res) => {
    const admins = await adminModel.find().sort({ _id: 1 });
    res.status(200).json(admins);
});

module.exports.createAdmin = handle(async (req, res) => {
    const email = req.body.email.toLowerCase().trim();

    if (await adminModel.findOne({ email })) {
        return res.status(400).json({ message: 'An admin with this email already exists' });
    }

    const admin = await adminModel.create({
        fullname: req.body.fullname.trim(),
        email,
        password: await adminModel.hashPassword(req.body.password),
    });
    admin.password = undefined;

    res.status(201).json(admin);
});

module.exports.deleteAdmin = handle(async (req, res) => {
    if (String(req.params.id) === String(req.admin._id)) {
        return res.status(400).json({ message: 'You cannot delete your own account' });
    }
    if (await adminModel.countDocuments() <= 1) {
        return res.status(400).json({ message: 'At least one admin must remain' });
    }

    const admin = await adminModel.findByIdAndDelete(req.params.id);
    if (!admin) {
        return res.status(404).json({ message: 'Admin not found' });
    }

    res.status(200).json({ message: 'Admin deleted' });
});

// ---------- Dashboard & live ----------

module.exports.getDashboard = handle(async (req, res) => {
    const days = [ 7, 30, 90 ].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
    const todayStart = adminService.startOfToday();

    const [ report, today, totalUsers, blockedUsers, totalCaptains, onlineCaptains, blockedCaptains, allTimeStatus, allTimeRevenue, recentRides ] = await Promise.all([
        adminService.buildReport(adminService.parseRange(null, null, days)),
        adminService.buildReport({ start: todayStart, end: new Date() }),
        userModel.countDocuments(),
        userModel.countDocuments({ isBlocked: true }),
        captainModel.countDocuments(),
        captainModel.countDocuments({ status: 'active', isBlocked: { $ne: true } }),
        captainModel.countDocuments({ isBlocked: true }),
        rideModel.aggregate([ { $group: { _id: '$status', count: { $sum: 1 } } } ]),
        rideModel.aggregate([ { $match: { status: 'completed' } }, { $group: { _id: null, total: { $sum: '$fare' }, count: { $sum: 1 } } } ]),
        populateRide(rideModel.find().sort({ createdAt: -1 }).limit(8)),
    ]);

    const ridesByStatus = Object.fromEntries(RIDE_STATUSES.map(s => [ s, 0 ]));
    allTimeStatus.forEach(s => { ridesByStatus[ s._id ] = s.count; });

    res.status(200).json({
        days,
        users: { total: totalUsers, blocked: blockedUsers },
        captains: { total: totalCaptains, online: onlineCaptains, blocked: blockedCaptains },
        rides: {
            total: Object.values(ridesByStatus).reduce((a, b) => a + b, 0),
            active: ACTIVE_STATUSES.reduce((sum, s) => sum + ridesByStatus[ s ], 0),
            byStatus: ridesByStatus,
        },
        revenue: {
            total: allTimeRevenue[ 0 ]?.total || 0,
            completedRides: allTimeRevenue[ 0 ]?.count || 0,
        },
        today: today.summary,
        period: report,
        recentRides,
    });
});

module.exports.getLive = handle(async (req, res) => {
    const [ activeRides, onlineCaptains ] = await Promise.all([
        populateRide(rideModel.find({ status: { $in: ACTIVE_STATUSES } }).sort({ createdAt: -1 })),
        captainModel.find({ status: 'active', isBlocked: { $ne: true } }).select(CAPTAIN_FIELDS + ' updatedAt').sort({ updatedAt: -1 }),
    ]);

    const busy = new Set(activeRides.filter(r => r.captain && r.status !== 'pending').map(r => String(r.captain._id)));

    res.status(200).json({
        activeRides,
        onlineCaptains: onlineCaptains.map(c => ({ ...c.toObject(), isBusy: busy.has(String(c._id)) })),
        generatedAt: new Date(),
    });
});

// ---------- Rides ----------

const buildRideFilter = async (query) => {
    const filter = {};
    if (query.status) filter.status = query.status;
    if (query.vehicleType) filter.vehicleType = query.vehicleType;
    if (query.user) filter.user = query.user;
    if (query.captain) filter.captain = query.captain;
    if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
    if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
    if (query.from || query.to) {
        const { start, end } = adminService.parseRange(query.from, query.to, 36500);
        filter.createdAt = { $gte: start, $lte: end };
    }

    if (query.search?.trim()) {
        const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
        const personMatch = { $or: [ { email: regex }, { phone: regex }, { 'fullname.firstname': regex }, { 'fullname.lastname': regex } ] };
        const [ users, captains ] = await Promise.all([
            userModel.find(personMatch).select('_id').limit(200),
            captainModel.find({ $or: [ ...personMatch.$or, { 'vehicle.plate': regex } ] }).select('_id').limit(200),
        ]);
        filter.$or = [
            { pickup: regex },
            { destination: regex },
            { receiverName: regex },
            { receiverPhone: regex },
            { goodsType: regex },
            { user: { $in: users.map(u => u._id) } },
            { captain: { $in: captains.map(c => c._id) } },
        ];
    }

    return filter;
}

module.exports.listRides = handle(async (req, res) => {
    const pagination = getPagination(req.query);
    const filter = await buildRideFilter(req.query);

    const [ items, total ] = await Promise.all([
        populateRide(rideModel.find(filter).sort({ createdAt: -1 }).skip(pagination.skip).limit(pagination.limit)),
        rideModel.countDocuments(filter),
    ]);

    res.status(200).json(paginated(items, total, pagination));
});

const csvCell = (value) => {
    const text = value === undefined || value === null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const personName = (p) => p ? [ p.fullname?.firstname, p.fullname?.lastname ].filter(Boolean).join(' ') : '';

module.exports.exportRides = handle(async (req, res) => {
    const filter = await buildRideFilter(req.query);
    const rides = await populateRide(rideModel.find(filter).sort({ createdAt: -1 }).limit(5000));

    const header = [ 'Order ID', 'Created', 'Completed', 'Status', 'Vehicle', 'Customer', 'Customer email', 'Driver', 'Driver email', 'Plate', 'Pickup', 'Drop', 'Goods', 'Weight (kg)', 'Helpers', 'Receiver', 'Receiver phone', 'Distance (km)', 'Duration (min)', 'Fare before discount (INR)', 'Discount (INR)', 'Offer / coupon', 'Fare (INR)', 'Commission %', 'Commission (INR)', 'Driver earning (INR)', 'Payment method', 'Payment status', 'Razorpay payment ID', 'Cancelled by', 'Cancel reason' ];
    const rows = rides.map(r => [
        r._id,
        r.createdAt?.toISOString(),
        r.completedAt?.toISOString(),
        r.status,
        vehicleLabel(r.vehicleType),
        personName(r.user),
        r.user?.email,
        personName(r.captain),
        r.captain?.email,
        r.captain?.vehicle?.plate,
        r.pickup,
        r.destination,
        r.goodsType,
        r.goodsWeight,
        r.helpers || 0,
        r.receiverName,
        r.receiverPhone,
        r.distance ? (r.distance / 1000).toFixed(1) : '',
        r.duration ? Math.round(r.duration / 60) : '',
        r.fareBeforeDiscount ?? r.fare,
        r.discount || 0,
        r.couponCode || r.promoTitle,
        r.fare,
        r.commissionPercent,
        r.commission,
        r.driverEarning ?? r.fare,
        r.paymentMethod,
        r.paymentStatus,
        r.paymentID,
        r.cancelledBy,
        r.cancelReason,
    ]);

    const csv = [ header, ...rows ].map(row => row.map(csvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rides-${adminService.toDayKey(new Date())}.csv"`);
    res.status(200).send('﻿' + csv);
});

module.exports.getRide = handle(async (req, res) => {
    const ride = await populateRide(rideModel.findById(req.params.id));
    if (!ride) {
        return res.status(404).json({ message: 'Ride not found' });
    }
    res.status(200).json(ride);
});

module.exports.cancelRide = handle(async (req, res) => {
    const ride = await rideModel.findOneAndUpdate(
        { _id: req.params.id, status: { $in: ACTIVE_STATUSES } },
        { status: 'cancelled', cancelledBy: 'admin', cancelReason: req.body.reason?.trim() || 'Cancelled by admin' },
        { new: true }
    ).populate('user').populate('captain');

    if (!ride) {
        return res.status(400).json({ message: 'Ride not found or already finished' });
    }
    if (ride.paymentMethod === 'wallet' && ride.amountPaid > 0) {
        await rideService.refundToWallet(ride, ride.amountPaid, `Order cancelled by support: ${ride.cancelReason}`);
        await rideModel.updateOne({ _id: ride._id }, { paymentStatus: 'refunded', refundedAt: new Date() });
    }

    const payload = { event: 'ride-cancelled', data: { rideId: ride._id, cancelledBy: 'admin', reason: ride.cancelReason } };
    if (ride.user?.socketId) sendMessageToSocketId(ride.user.socketId, payload);
    if (ride.captain?.socketId) sendMessageToSocketId(ride.captain.socketId, payload);
    notificationService.notify('rider.ride_cancelled_by_admin', { rideId: ride._id });
    if (ride.captain) notificationService.notify('captain.ride_cancelled_by_admin', { rideId: ride._id });

    res.status(200).json(await populateRide(rideModel.findById(ride._id)));
});

// ---------- Captains ----------

module.exports.listCaptains = handle(async (req, res) => {
    const pagination = getPagination(req.query);
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.kycStatus) {
        filter[ 'kyc.status' ] = req.query.kycStatus === 'pending' ? { $in: [ 'pending', null ] } : req.query.kycStatus;
    }
    if (req.query.vehicleType) filter[ 'vehicle.vehicleType' ] = req.query.vehicleType;
    if (req.query.vendor === 'none') filter.vendor = null;
    else if (req.query.vendor === 'any') filter.vendor = { $ne: null };
    else if (req.query.vendor) filter.vendor = req.query.vendor;
    if (req.query.blocked === 'true') filter.isBlocked = true;
    if (req.query.blocked === 'false') filter.isBlocked = { $ne: true };
    if (req.query.search?.trim()) {
        const regex = new RegExp(escapeRegex(req.query.search.trim()), 'i');
        filter.$or = [ { email: regex }, { phone: regex }, { 'fullname.firstname': regex }, { 'fullname.lastname': regex }, { 'vehicle.plate': regex } ];
    }

    const [ captains, total ] = await Promise.all([
        captainModel.find(filter).select(CAPTAIN_FIELDS).populate('vendor', 'businessName').sort({ _id: -1 }).skip(pagination.skip).limit(pagination.limit).lean(),
        captainModel.countDocuments(filter),
    ]);
    const stats = await adminService.getRideStatsFor('captain', captains.map(c => c._id));

    res.status(200).json(paginated(
        captains.map(c => ({ ...c, stats: stats[ String(c._id) ] || adminService.emptyStats })),
        total,
        pagination
    ));
});

module.exports.getCaptain = handle(async (req, res) => {
    const captain = await captainModel.findById(req.params.id).select(CAPTAIN_FIELDS + ' updatedAt').populate('vendor', VENDOR_REF).lean();
    if (!captain) {
        return res.status(404).json({ message: 'Captain not found' });
    }

    const [ stats, recentRides, milestones ] = await Promise.all([
        adminService.getRideStatsFor('captain', [ captain._id ]),
        populateRide(rideModel.find({ captain: captain._id }).sort({ createdAt: -1 }).limit(20)),
        milestoneService.progressFor(captain._id),
    ]);

    res.status(200).json({ ...captain, stats: stats[ String(captain._id) ] || adminService.emptyStats, recentRides, milestones });
});

module.exports.getCaptainKycDocument = handle(async (req, res) => {
    const documentType = req.params.document
    if (![ 'license', 'identity' ].includes(documentType)) {
        return res.status(404).json({ message: 'KYC document not found.' })
    }

    const captain = await captainModel.findById(req.params.id)
        // the parent path is select:false too, so it has to be selected along with its content
        .select(`+kyc.documents.${documentType} +kyc.documents.${documentType}.content`)
    const document = captain?.kyc?.documents?.[ documentType ]
    if (!document?.content || !document.contentType) {
        return res.status(404).json({ message: 'KYC document not found.' })
    }

    res.set('Content-Type', document.contentType)
    res.set('Cache-Control', 'private, no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    return res.status(200).send(document.content)
})

module.exports.reviewCaptainKyc = handle(async (req, res) => {
    const { status, reviewNote } = req.body
    const captain = await captainModel.findById(req.params.id)
        .select('+kyc.documents.license +kyc.documents.license.content +kyc.documents.identity +kyc.documents.identity.content')
    if (!captain) return res.status(404).json({ message: 'Driver not found.' })
    if (status === 'rejected' && !reviewNote?.trim()) {
        return res.status(400).json({ message: 'Add a reason when rejecting KYC.' })
    }
    if (status === 'verified' && (!captain.kyc?.documents?.license?.content || !captain.kyc?.documents?.identity?.content)) {
        return res.status(400).json({ message: 'Both KYC documents must be submitted before approval.' })
    }
    if (status === 'rejected' && await rideModel.exists({
        captain: captain._id,
        status: { $in: [ 'accepted', 'ongoing' ] },
    })) {
        return res.status(409).json({ message: "Finish or cancel this driver's active ride before rejecting KYC." })
    }

    captain.kyc.status = status
    captain.kyc.reviewedAt = new Date()
    captain.kyc.reviewedBy = req.admin._id
    captain.kyc.reviewNote = status === 'rejected' ? reviewNote.trim() : ''
    captain.status = 'inactive'
    await captain.save()
    return res.status(200).json({
        kyc: {
            status: captain.kyc.status,
            submittedAt: captain.kyc.submittedAt,
            reviewedAt: captain.kyc.reviewedAt,
            reviewNote: captain.kyc.reviewNote,
        },
    })
})

module.exports.updateCaptain = handle(async (req, res) => {
    const { fullname, email, vehicle, status, phone } = req.body;
    const update = {};

    if (fullname?.firstname !== undefined) update[ 'fullname.firstname' ] = fullname.firstname.trim();
    if (fullname?.lastname !== undefined) update[ 'fullname.lastname' ] = fullname.lastname.trim();
    if (phone !== undefined) update.phone = phone.trim();
    if (status) update.status = status;
    if (vehicle) {
        [ 'color', 'plate', 'capacity', 'vehicleType' ].forEach(key => {
            if (vehicle[ key ] !== undefined) update[ `vehicle.${key}` ] = vehicle[ key ];
        });
    }
    if (email) {
        const cleanEmail = email.toLowerCase().trim();
        if (await captainModel.findOne({ email: cleanEmail, _id: { $ne: req.params.id } })) {
            return res.status(400).json({ message: 'Another captain already uses this email' });
        }
        update.email = cleanEmail;
    }

    const captain = await captainModel.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true }).select(CAPTAIN_FIELDS).populate('vendor', VENDOR_REF);
    if (!captain) {
        return res.status(404).json({ message: 'Captain not found' });
    }
    res.status(200).json(captain);
});

module.exports.setCaptainBlocked = handle(async (req, res) => {
    const blocked = Boolean(req.body.blocked);
    const update = blocked ? { isBlocked: true, status: 'inactive' } : { isBlocked: false };

    const captain = await captainModel.findByIdAndUpdate(req.params.id, update, { new: true }).select(CAPTAIN_FIELDS).populate('vendor', VENDOR_REF);
    if (!captain) {
        return res.status(404).json({ message: 'Captain not found' });
    }
    res.status(200).json(captain);
});

// Puts a driver in a fleet ({ vendorId }) or makes them independent ({ vendorId: null })
module.exports.setCaptainVendor = handle(async (req, res) => {
    const captain = await captainModel.findById(req.params.id);
    if (!captain) return res.status(404).json({ message: 'Driver not found' });

    const vendorId = req.body.vendorId || null;
    if (String(captain.vendor || '') !== String(vendorId || '')) {
        const vendor = vendorId ? await vendorModel.findById(vendorId) : null;
        if (vendorId && !vendor) return res.status(404).json({ message: 'Fleet owner not found' });
        if (captain.vendor) await vendorService.unlinkDriver(captain);
        if (vendor) await vendorService.linkDriver(vendor, captain);
    }

    const updated = await captainModel.findById(captain._id).select(CAPTAIN_FIELDS).populate('vendor', VENDOR_REF);
    res.status(200).json(updated);
});

module.exports.deleteCaptain = handle(async (req, res) => {
    if (await rideModel.exists({ captain: req.params.id, status: { $in: [ 'accepted', 'ongoing' ] } })) {
        return res.status(400).json({ message: 'This captain has an active ride. Cancel or finish it first.' });
    }

    const captain = await captainModel.findByIdAndDelete(req.params.id);
    if (!captain) {
        return res.status(404).json({ message: 'Captain not found' });
    }
    if (captain.vendor) await vendorService.releaseVehicles(captain.vendor, captain._id);
    res.status(200).json({ message: 'Captain deleted' });
});

// ---------- Fleet owners (vendors) ----------

const VENDOR_FIELDS = 'fullname businessName email phone address city gstin fleetCode isBlocked createdAt updatedAt';

const driverCounts = async (vendorIds) => {
    const counts = await captainModel.aggregate([
        { $match: { vendor: { $in: vendorIds } } },
        { $group: { _id: '$vendor', total: { $sum: 1 }, online: { $sum: { $cond: [ { $and: [ { $eq: [ '$status', 'active' ] }, { $ne: [ '$isBlocked', true ] } ] }, 1, 0 ] } } } },
    ]);
    return Object.fromEntries(counts.map(c => [ String(c._id), c ]));
};

module.exports.listVendors = handle(async (req, res) => {
    const pagination = getPagination(req.query);
    const filter = {};
    if (req.query.blocked === 'true') filter.isBlocked = true;
    if (req.query.blocked === 'false') filter.isBlocked = { $ne: true };
    if (req.query.search?.trim()) {
        const regex = new RegExp(escapeRegex(req.query.search.trim()), 'i');
        filter.$or = [ { businessName: regex }, { email: regex }, { phone: regex }, { city: regex }, { fleetCode: regex },
            { 'fullname.firstname': regex }, { 'fullname.lastname': regex }, { 'vehicles.plate': regex } ];
    }

    const [ vendors, total ] = await Promise.all([
        vendorModel.find(filter).select(`${VENDOR_FIELDS} vehicles`).sort({ _id: -1 }).skip(pagination.skip).limit(pagination.limit).lean(),
        vendorModel.countDocuments(filter),
    ]);
    const ids = vendors.map(v => v._id);
    const [ stats, drivers ] = await Promise.all([
        adminService.getRideStatsFor('vendor', ids),
        driverCounts(ids),
    ]);

    res.status(200).json(paginated(vendors.map(({ vehicles, ...v }) => ({
        ...v,
        vehicleCount: vehicles.length,
        drivers: { total: drivers[ String(v._id) ]?.total || 0, online: drivers[ String(v._id) ]?.online || 0 },
        stats: stats[ String(v._id) ] || adminService.emptyStats,
    })), total, pagination));
});

module.exports.getVendor = handle(async (req, res) => {
    const vendor = await vendorModel.findById(req.params.id).select(`${VENDOR_FIELDS} vehicles`);
    if (!vendor) return res.status(404).json({ message: 'Fleet owner not found' });

    const [ stats, drivers, vehicles, report, recentRides ] = await Promise.all([
        adminService.getRideStatsFor('vendor', [ vendor._id ]),
        vendorService.listDrivers(vendor._id),
        vendorService.vehiclesWithDrivers(vendor),
        vendorService.fleetReport(vendor._id, adminService.parseRange(null, null, 30)),
        populateRide(rideModel.find({ vendor: vendor._id }).sort({ createdAt: -1 }).limit(20)),
    ]);

    const profile = vendor.toObject();
    delete profile.vehicles;
    res.status(200).json({
        ...profile,
        stats: stats[ String(vendor._id) ] || adminService.emptyStats,
        drivers,
        vehicles,
        last30Days: { summary: report.summary, daily: report.daily },
        recentRides,
    });
});

module.exports.updateVendor = handle(async (req, res) => {
    const { fullname, businessName, email, phone, address, city, gstin } = req.body;
    const update = {};
    const unset = {};
    const setText = (key, value) => {
        if (value === undefined) return;
        const text = String(value).trim();
        if (text) update[ key ] = text; else unset[ key ] = '';
    };

    if (fullname?.firstname !== undefined) update[ 'fullname.firstname' ] = fullname.firstname.trim();
    setText('fullname.lastname', fullname?.lastname);
    if (businessName !== undefined) update.businessName = businessName.trim();
    if (phone !== undefined) update.phone = phone.trim();
    setText('address', address);
    setText('city', city);
    setText('gstin', gstin === undefined ? undefined : String(gstin).toUpperCase());
    if (email) {
        const cleanEmail = email.toLowerCase().trim();
        if (await vendorModel.exists({ email: cleanEmail, _id: { $ne: req.params.id } })) {
            return res.status(400).json({ message: 'Another fleet owner already uses this email' });
        }
        update.email = cleanEmail;
    }

    const changes = { $set: update };
    if (Object.keys(unset).length) changes.$unset = unset;
    const vendor = await vendorModel.findByIdAndUpdate(req.params.id, changes, { new: true, runValidators: true }).select(VENDOR_FIELDS);
    if (!vendor) return res.status(404).json({ message: 'Fleet owner not found' });
    res.status(200).json(vendor);
});

module.exports.setVendorBlocked = handle(async (req, res) => {
    const vendor = await vendorModel.findByIdAndUpdate(req.params.id, { isBlocked: Boolean(req.body.blocked) }, { new: true }).select(VENDOR_FIELDS);
    if (!vendor) return res.status(404).json({ message: 'Fleet owner not found' });
    res.status(200).json(vendor);
});

// Drivers of a deleted owner keep their accounts and become independent; past orders keep the owner id
module.exports.deleteVendor = handle(async (req, res) => {
    const vendor = await vendorModel.findByIdAndDelete(req.params.id);
    if (!vendor) return res.status(404).json({ message: 'Fleet owner not found' });
    await captainModel.updateMany({ vendor: vendor._id }, { $unset: { vendor: '', vendorJoinedAt: '' } });
    res.status(200).json({ message: 'Fleet owner deleted' });
});

// ---------- Riders (users) ----------

module.exports.listUsers = handle(async (req, res) => {
    const pagination = getPagination(req.query);
    const filter = {};
    if (req.query.blocked === 'true') filter.isBlocked = true;
    if (req.query.blocked === 'false') filter.isBlocked = { $ne: true };
    if (req.query.aadhaar === 'verified') filter[ 'aadhaar.status' ] = 'verified';
    if (req.query.aadhaar === 'unverified') filter[ 'aadhaar.status' ] = { $ne: 'verified' };
    if (req.query.dues === 'true') filter[ 'wallet.balance' ] = { $lt: 0 };
    if (req.query.search?.trim()) {
        const regex = new RegExp(escapeRegex(req.query.search.trim()), 'i');
        filter.$or = [ { email: regex }, { phone: regex }, { 'fullname.firstname': regex }, { 'fullname.lastname': regex }, { 'aadhaar.masked': regex } ];
    }

    const [ users, total ] = await Promise.all([
        userModel.find(filter).select(USER_FIELDS).sort({ _id: -1 }).skip(pagination.skip).limit(pagination.limit).lean(),
        userModel.countDocuments(filter),
    ]);
    const stats = await adminService.getRideStatsFor('user', users.map(u => u._id));

    res.status(200).json(paginated(
        users.map(u => ({ ...u, stats: stats[ String(u._id) ] || adminService.emptyStats })),
        total,
        pagination
    ));
});

module.exports.getUser = handle(async (req, res) => {
    const user = await userModel.findById(req.params.id).select(USER_FIELDS + ' updatedAt').lean();
    if (!user) {
        return res.status(404).json({ message: 'Rider not found' });
    }

    const [ stats, recentRides, wallet ] = await Promise.all([
        adminService.getRideStatsFor('user', [ user._id ]),
        populateRide(rideModel.find({ user: user._id }).sort({ createdAt: -1 }).limit(20)),
        walletService.statement('user', user._id, { limit: 15 }),
    ]);

    res.status(200).json({ ...user, stats: stats[ String(user._id) ] || adminService.emptyStats, recentRides, wallet });
});

module.exports.updateUser = handle(async (req, res) => {
    const { fullname, email, phone } = req.body;
    const update = {};

    if (fullname?.firstname !== undefined) update[ 'fullname.firstname' ] = fullname.firstname.trim();
    if (fullname?.lastname !== undefined) update[ 'fullname.lastname' ] = fullname.lastname.trim();
    if (phone !== undefined) update.phone = phone.trim();
    if (email) {
        const cleanEmail = email.toLowerCase().trim();
        if (await userModel.findOne({ email: cleanEmail, _id: { $ne: req.params.id } })) {
            return res.status(400).json({ message: 'Another rider already uses this email' });
        }
        update.email = cleanEmail;
    }

    const user = await userModel.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true }).select(USER_FIELDS);
    if (!user) {
        return res.status(404).json({ message: 'Rider not found' });
    }
    res.status(200).json(user);
});

module.exports.setUserBlocked = handle(async (req, res) => {
    const user = await userModel.findByIdAndUpdate(req.params.id, { isBlocked: Boolean(req.body.blocked) }, { new: true }).select(USER_FIELDS);
    if (!user) {
        return res.status(404).json({ message: 'Rider not found' });
    }
    // a blocked customer's Aadhaar can't verify a new account either
    if (user.isBlocked) await aadhaarService.blockForUser(user._id, req.admin._id, req.body.reason);
    else await aadhaarService.unblockForUser(user._id);
    res.status(200).json(user);
});

module.exports.deleteUser = handle(async (req, res) => {
    if (await rideModel.exists({ user: req.params.id, status: { $in: ACTIVE_STATUSES } })) {
        return res.status(400).json({ message: 'This rider has an active ride. Cancel or finish it first.' });
    }

    const user = await userModel.findByIdAndDelete(req.params.id);
    if (!user) {
        return res.status(404).json({ message: 'Rider not found' });
    }
    res.status(200).json({ message: 'Rider deleted' });
});

// ---------- Reports & settings ----------

module.exports.getReport = handle(async (req, res) => {
    const range = adminService.parseRange(req.query.from, req.query.to, 30);
    if (range.start > range.end) {
        return res.status(400).json({ message: '"From" date must be before "To" date' });
    }
    if (range.end - range.start > 366 * 24 * 60 * 60 * 1000) {
        return res.status(400).json({ message: 'Please choose a range of one year or less' });
    }
    res.status(200).json(await adminService.buildReport(range));
});

module.exports.getFareSettings = handle(async (req, res) => {
    res.status(200).json(await settingService.getFareSettings());
});

module.exports.updateFareSettings = handle(async (req, res) => {
    const fares = Object.fromEntries(settingService.VEHICLE_TYPES.map(type => [ type, {
        baseFare: Number(req.body[ type ].baseFare),
        perKm: Number(req.body[ type ].perKm),
        perMinute: Number(req.body[ type ].perMinute),
    } ]));
    fares.helperCharge = Number(req.body.helperCharge);
    fares.loadingFreeMinutes = Number(req.body.loadingFreeMinutes);
    fares.unloadingFreeMinutes = Number(req.body.unloadingFreeMinutes);
    fares.overtimePerMinute = Number(req.body.overtimePerMinute);
    fares.overtimeWarnMinutes = Number(req.body.overtimeWarnMinutes);

    res.status(200).json(await settingService.updateFareSettings(fares));
});

// ---------- Third-party integrations ----------

const axios = require('axios');
const integrationService = require('../services/integration.service');
const emailService = require('../services/email.service');

module.exports.getIntegrations = handle(async (req, res) => {
    res.status(200).json(await integrationService.getForAdmin());
});

module.exports.updateIntegration = handle(async (req, res) => {
    const { clearSecrets = [], ...values } = req.body;
    res.status(200).json(await integrationService.update(req.params.name, values, clearSecrets));
});

const TEST_PLACE = 'Connaught Place, New Delhi';

const testers = {
    razorpay: (config) => paymentService.testCredentials(config),

    // checks the account; with a phone number in testTo it also sends a real SMS / WhatsApp
    twilio: async (config, req) => {
        const account = await twilioService.testCredentials(config);
        if (!account.ok || !req.body.testTo) return account;
        const to = twilioService.normalizePhone(req.body.testTo, config.defaultCountryCode);
        if (!to) return { ok: false, message: 'That test phone number does not look valid.' };
        const brand = (await integrationService.get('smtp')).fromName || 'Khushi Transport';
        const checks = [];
        for (const [ channel, from, label ] of [ [ 'sms', config.smsFrom, 'SMS' ], [ 'whatsapp', config.whatsappFrom, 'WhatsApp' ] ]) {
            if (!from) { checks.push({ name: label, ok: false, detail: 'No sender number set' }); continue; }
            try {
                const result = await twilioService.send(config, { to, channel, body: `${brand}: test ${label} from the admin panel.` });
                checks.push({ name: label, ok: true, detail: `Sent to ${to} (${result.status})` });
            } catch (err) {
                checks.push({ name: label, ok: false, detail: err.message });
            }
        }
        return { ok: checks.some(c => c.ok), message: account.message, checks };
    },

    firebase: (config) => fcmService.testCredentials(config),

    // Checks each Google API the app uses; they are enabled separately in Google Cloud
    googleMaps: async (config) => {
        if (!config.apiKey) return { ok: false, message: 'Enter an API key first.' };
        const key = encodeURIComponent(config.apiKey);
        const apis = [
            [ 'Geocoding API', `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(TEST_PLACE)}&key=${key}` ],
            [ 'Distance Matrix API', `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(TEST_PLACE)}&destinations=${encodeURIComponent('India Gate, New Delhi')}&key=${key}` ],
            [ 'Places API (autocomplete)', `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent('Connaught')}&key=${key}` ],
        ];
        const checks = await Promise.all(apis.map(async ([ name, url ]) => {
            try {
                const { data } = await axios.get(url, { timeout: 8000 });
                const ok = data.status === 'OK' || data.status === 'ZERO_RESULTS';
                return { name, ok, detail: ok ? 'Working' : `${data.status}${data.error_message ? ` – ${data.error_message}` : ''}` };
            } catch (err) {
                return { name, ok: false, detail: err.code === 'ECONNABORTED' ? 'Timed out' : err.message };
            }
        }));
        const allOk = checks.every(c => c.ok);
        return { ok: allOk, message: allOk ? 'All Google APIs used by the app are working.' : 'Some Google APIs are not working with this key.', checks };
    },

    openStreetMap: async (config) => {
        const started = Date.now();
        try {
            const country = config.countryCode ? `&countrycodes=${encodeURIComponent(config.countryCode)}` : '';
            const { data } = await axios.get(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(TEST_PLACE)}${country}&limit=1`, {
                headers: { 'User-Agent': `KhushiTransport/1.0${config.contactEmail ? ` (${config.contactEmail})` : ''}` },
                timeout: 8000,
            });
            if (!data?.length) return { ok: false, message: `No result for "${TEST_PLACE}" — check the country code.` };
            return { ok: true, message: `Found "${data[ 0 ].display_name}" in ${Date.now() - started} ms.` };
        } catch (err) {
            return { ok: false, message: `OpenStreetMap did not respond: ${err.message}` };
        }
    },

    smtp: async (config, req) => {
        if (!config.host || !config.user || !config.password) return { ok: false, message: 'Fill in host, username and password first.' };
        const transporter = emailService.createTransporter({ ...config, enabled: true });
        try {
            await transporter.verify();
        } catch (err) {
            return { ok: false, message: `Could not sign in to the mail server: ${err.message}` };
        }

        const to = req.body.testTo || req.admin.email;
        try {
            await transporter.sendMail({
                from: emailService.fromAddress(config),
                to,
                subject: `${config.fromName || 'Khushi Transport'} – test email`,
                text: 'This is a test email from the Khushi Transport admin panel. Your email settings are working.',
            });
            return { ok: true, message: `Connected and sent a test email to ${to}.` };
        } catch (err) {
            return { ok: false, message: `Signed in, but sending failed: ${err.message}` };
        }
    },
};

// Tests with the values typed in the form (even if not saved yet), falling back to saved ones
module.exports.testIntegration = handle(async (req, res) => {
    const { name } = req.params;
    const config = await integrationService.withOverrides(name, req.body.values || {});
    res.status(200).json(await testers[ name ](config, req));
});

// ---------- Payments: refunds ----------

module.exports.refundRide = handle(async (req, res) => {
    const ride = await rideModel.findById(req.params.id);
    if (!ride) {
        return res.status(404).json({ message: 'Ride not found' });
    }
    if (ride.paymentMethod === 'wallet' && ride.paymentStatus === 'paid' && ride.amountPaid > 0) {
        await rideService.refundToWallet(ride, ride.amountPaid - (ride.payment?.refunded || 0), 'Order refunded by support');
        ride.paymentStatus = 'refunded';
        ride.refundedAt = new Date();
        await ride.save();
        return res.status(200).json(await populateRide(rideModel.findById(ride._id)));
    }
    if (ride.paymentMethod !== 'online' || ride.paymentStatus !== 'paid' || !ride.paymentID) {
        return res.status(400).json({ message: 'Only rides paid online can be refunded here. Cash refunds are handled outside the app.' });
    }

    const config = await paymentService.getConfig();
    if (!config.keyId || !config.keySecret) {
        return res.status(400).json({ message: 'Razorpay keys are not set in Integrations.' });
    }

    const refund = await paymentService.refund(config, ride.paymentID);
    ride.paymentStatus = 'refunded';
    ride.refundId = refund.id;
    ride.refundedAt = new Date();
    await ride.save();

    res.status(200).json(await populateRide(rideModel.findById(ride._id)));
});

// ---------- Notifications ----------

module.exports.getNotificationSettings = handle(async (req, res) => {
    const [ rules, channels ] = await Promise.all([ notificationService.getRules(), notificationService.getChannelStatus() ]);
    res.status(200).json({
        channels,
        rules,
        events: Object.entries(notificationService.EVENTS).map(([ key, ev ]) => ({ key, audience: ev.audience, label: ev.label, description: ev.description })),
    });
});

module.exports.updateNotificationRules = handle(async (req, res) => {
    res.status(200).json({ rules: await notificationService.updateRules(req.body.rules) });
});

module.exports.listNotificationLog = handle(async (req, res) => {
    const pagination = getPagination(req.query);
    const filter = {};
    if (req.query.channel) filter.channel = req.query.channel;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.event) filter.event = req.query.event;

    const [ items, total ] = await Promise.all([
        notificationLogModel.find(filter).sort({ createdAt: -1 }).skip(pagination.skip).limit(pagination.limit),
        notificationLogModel.countDocuments(filter),
    ]);
    res.status(200).json(paginated(items, total, pagination));
});

module.exports.sendTestNotification = handle(async (req, res) => {
    res.status(200).json(await notificationService.sendTest(req.body.channel, req.body.to, req.admin.fullname || req.admin.email));
});

// ---------- Commission (by time slot) ----------

module.exports.getCommissionSettings = handle(async (req, res) => {
    res.status(200).json(await settingService.getCommissionSettings());
});

module.exports.updateCommissionSettings = handle(async (req, res) => {
    const list = (value) => Array.isArray(value) ? value : [];
    const value = {
        defaultPercent: Number(req.body.defaultPercent),
        slots: list(req.body.slots).map(slot => ({
            name: String(slot.name).trim(),
            start: slot.start,
            end: slot.end,
            days: [ ...new Set(list(slot.days).map(Number)) ].sort(),
            vehicleTypes: [ ...new Set(list(slot.vehicleTypes)) ],
            percent: Number(slot.percent),
        })),
    };
    res.status(200).json(await settingService.updateCommissionSettings(value));
});

// ---------- Offers & coupons ----------

// 'YYYY-MM-DD' in India time -> start or end of that day
const indiaDay = (day, end) => day ? new Date(`${day}T${end ? '23:59:59.999' : '00:00:00'}+05:30`) : undefined;
const optionalNumber = (value) => value === '' || value === null || value === undefined ? undefined : Number(value);

const promoFields = (body) => ({
    title: body.title.trim(),
    description: body.description?.trim() || undefined,
    discountType: body.discountType,
    value: Number(body.value),
    maxDiscount: body.discountType === 'percent' ? optionalNumber(body.maxDiscount) : undefined,
    minFare: optionalNumber(body.minFare) || 0,
    vehicleTypes: Array.isArray(body.vehicleTypes) ? [ ...new Set(body.vehicleTypes) ] : [],
    days: Array.isArray(body.days) ? [ ...new Set(body.days.map(Number)) ].sort() : [],
    startTime: body.startTime || undefined,
    endTime: body.endTime || undefined,
    validFrom: indiaDay(body.validFrom, false),
    validTo: indiaDay(body.validTo, true),
    usageLimit: optionalNumber(body.usageLimit),
    perUserLimit: optionalNumber(body.perUserLimit),
    firstOrderOnly: Boolean(body.firstOrderOnly),
    showToCustomers: body.showToCustomers === undefined ? true : Boolean(body.showToCustomers),
    isActive: body.isActive === undefined ? true : Boolean(body.isActive),
});

const duplicateCode = (err, res) => {
    if (err?.code === 11000) {
        res.status(400).json({ message: 'A coupon with this code already exists' });
        return true;
    }
    return false;
}

// Orders that used each promo (cancelled orders don't count) and the discount given
const promoUsage = async (ids) => {
    const rows = await rideModel.aggregate([
        { $match: { promoId: { $in: ids }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$promoId', orders: { $sum: 1 }, discount: { $sum: { $ifNull: [ '$discount', 0 ] } } } },
    ]);
    return Object.fromEntries(rows.map(r => [ String(r._id), { orders: r.orders, discount: r.discount } ]));
}

const withUsage = async (promo) => {
    const usage = await promoUsage([ promo._id ]);
    return { ...promo.toObject(), usage: usage[ String(promo._id) ] || { orders: 0, discount: 0 } };
}

module.exports.listPromos = handle(async (req, res) => {
    const promos = await promoModel.find({ kind: req.query.kind }).sort({ isActive: -1, createdAt: -1 }).lean();
    const usage = await promoUsage(promos.map(p => p._id));
    res.status(200).json(promos.map(p => ({ ...p, usage: usage[ String(p._id) ] || { orders: 0, discount: 0 } })));
});

module.exports.createPromo = handle(async (req, res) => {
    const kind = req.body.kind;
    try {
        const promo = await promoModel.create({
            kind,
            ...promoFields(req.body),
            code: kind === 'coupon' ? req.body.code.trim().toUpperCase() : undefined,
        });
        res.status(201).json(await withUsage(promo));
    } catch (err) {
        if (!duplicateCode(err, res)) throw err;
    }
});

module.exports.updatePromo = handle(async (req, res) => {
    const promo = await promoModel.findById(req.params.id);
    if (!promo) {
        return res.status(404).json({ message: 'Offer or coupon not found' });
    }
    const fields = promoFields(req.body);
    if (promo.kind === 'coupon') {
        if (!req.body.code) return res.status(400).json({ message: 'Coupon code is required' });
        fields.code = req.body.code.trim().toUpperCase();
    }
    Object.entries(fields).forEach(([ key, value ]) => promo.set(key, value));
    try {
        await promo.save();
    } catch (err) {
        if (duplicateCode(err, res)) return;
        throw err;
    }
    res.status(200).json(await withUsage(promo));
});

module.exports.deletePromo = handle(async (req, res) => {
    const promo = await promoModel.findByIdAndDelete(req.params.id);
    if (!promo) {
        return res.status(404).json({ message: 'Offer or coupon not found' });
    }
    // Orders keep their own copy of the discount, title and code
    res.status(200).json({ message: 'Deleted' });
});
