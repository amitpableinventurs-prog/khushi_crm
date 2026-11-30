// Fleet owner ("vendor") logic: which drivers and orders belong to a fleet, and the
// numbers the owner panel and the admin panel show for it.
//
// An order belongs to a fleet when its `vendor` is set. That happens when a fleet
// driver accepts it (ride.service.confirmRide), so earnings stay with the fleet the
// driver worked for at the time, even if the driver later moves to another owner.
const mongoose = require('mongoose');
const rideModel = require('../models/ride.model');
const captainModel = require('../models/captain.model');
const vendorModel = require('../models/vendor.model');
const adminService = require('./admin.service');
const milestoneRewardModel = require('../models/milestoneReward.model');

const { TZ, DAY_MS, toDayKey, expr } = adminService;
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

// What an owner may see about their drivers: no KYC files, push tokens or reset codes
const DRIVER_FIELDS = 'fullname email phone status isBlocked vehicle location rating createdAt updatedAt vendor vendorJoinedAt kyc.status kyc.documentsSubmitted kyc.submittedAt kyc.reviewedAt kyc.reviewNote';

// What an owner may see about an order: no OTP, payment references or receiver phone
const ORDER_FIELDS = '-otp -signature -orderId -paymentID -refundId -receiverPhone -promoId -couponCode -overtimeAlerts';
const ON_THE_ROAD = [ 'accepted', 'ongoing' ];

// The customer is shown by first name only
const withPeople = (query) => query
    .populate('user', 'fullname.firstname')
    .populate('captain', 'fullname phone vehicle');

// 'DL 1L AB 1234' and 'dl1lab1234' are the same plate
const plateKey = (plate) => String(plate || '').replace(/[\s-]/g, '').toUpperCase();

// 'online' | 'busy' (on a delivery) | 'offline' | 'blocked', as the owner sees a driver
const presenceOf = (captain, busyIds) => {
    if (captain.isBlocked) return 'blocked';
    if (busyIds.has(String(captain._id))) return 'busy';
    return captain.status === 'active' ? 'active' : 'inactive';
};

const busyDriverIds = async (driverIds) => {
    if (!driverIds.length) return new Set();
    const rides = await rideModel.find({ captain: { $in: driverIds }, status: { $in: ON_THE_ROAD } }).select('captain').lean();
    return new Set(rides.map(r => String(r.captain)));
};

/**
 * Completed-order numbers of one fleet for a date range, per India day and per driver.
 * `extraMatch` narrows it further, e.g. { captain } for one driver.
 */
async function fleetReport(vendorId, { start, end }, extraMatch = {}) {
    const fleet = { vendor: oid(vendorId), ...extraMatch };
    const completedInRange = {
        ...fleet,
        status: 'completed',
        $expr: { $and: [ { $gte: [ expr.completedDate, start ] }, { $lte: [ expr.completedDate, end ] } ] },
    };

    const [ byDay, byDriver, cancelled ] = await Promise.all([
        rideModel.aggregate([
            { $match: completedInRange },
            {
                $group: {
                    _id: { $dateToString: { format: '%Y-%m-%d', date: expr.completedDate, timezone: TZ } },
                    orders: { $sum: 1 },
                    fare: { $sum: '$fare' },
                    earning: { $sum: expr.driverEarning },
                    commission: { $sum: expr.commission },
                    owner: { $sum: { $ifNull: [ '$ownerCommission', 0 ] } },
                    distance: { $sum: { $ifNull: [ '$distance', 0 ] } },
                },
            },
        ]),
        rideModel.aggregate([
            { $match: completedInRange },
            { $group: { _id: '$captain', orders: { $sum: 1 }, fare: { $sum: '$fare' }, earning: { $sum: expr.driverEarning }, owner: { $sum: { $ifNull: [ '$ownerCommission', 0 ] } } } },
            { $sort: { fare: -1 } },
        ]),
        rideModel.countDocuments({ ...fleet, status: 'cancelled', createdAt: { $gte: start, $lte: end } }),
    ]);

    const dayMap = Object.fromEntries(byDay.map(d => [ d._id, d ]));
    const daily = [];
    for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
        const date = toDayKey(t);
        if (daily.length && daily[ daily.length - 1 ].date === date) continue;
        daily.push({
            date,
            orders: dayMap[ date ]?.orders || 0,
            fare: Math.round(dayMap[ date ]?.fare || 0),
            earning: Math.round(dayMap[ date ]?.earning || 0),
            owner: Math.round(dayMap[ date ]?.owner || 0),
            commission: Math.round(dayMap[ date ]?.commission || 0),
        });
    }

    const sum = (key) => byDay.reduce((total, d) => total + d[ key ], 0);
    const orders = sum('orders');
    return {
        range: { from: toDayKey(start), to: toDayKey(end) },
        summary: {
            orders,
            fare: Math.round(sum('fare')),
            earning: Math.round(sum('earning')),
            commission: Math.round(sum('commission')),
            owner: Math.round(sum('owner')),
            averageFare: orders ? Math.round(sum('fare') / orders) : 0,
            distanceKm: Math.round(sum('distance') / 100) / 10,
            cancelled,
        },
        daily,
        byDriver: byDriver.map(d => ({ captain: d._id, orders: d.orders, fare: Math.round(d.fare), earning: Math.round(d.earning), owner: Math.round(d.owner) })),
    };
}

// Fleet vehicles with their driver and status: on_trip, online (waiting for orders), offline, or idle (no driver)
async function vehiclesWithDrivers(vendor) {
    const ids = vendor.vehicles.map(v => v.driver).filter(Boolean);
    const [ drivers, busy ] = await Promise.all([
        ids.length ? captainModel.find({ _id: { $in: ids } }).select('fullname phone status isBlocked rating location updatedAt').lean() : [],
        busyDriverIds(ids),
    ]);
    const byId = new Map(drivers.map(d => [ String(d._id), d ]));
    return vendor.vehicles.map(v => {
        const vehicle = typeof v.toObject === 'function' ? v.toObject() : v;
        const driver = vehicle.driver ? byId.get(String(vehicle.driver)) || null : null;
        const presence = driver ? presenceOf(driver, busy) : null;
        const status = !driver ? 'idle' : presence === 'busy' ? 'on_trip' : presence === 'active' ? 'online' : 'offline';
        return { ...vehicle, ownerCommissionPercent: vehicle.ownerCommissionPercent || 0, driver, status };
    });
}

// Every fleet driver on the map: last position, status and the order they are carrying
async function liveFleet(vendor) {
    const drivers = await captainModel.find({ vendor: vendor._id }).select('fullname phone status isBlocked vehicle location updatedAt').lean();
    const ids = drivers.map(d => d._id);
    const rides = ids.length
        ? await rideModel.find({ captain: { $in: ids }, status: { $in: ON_THE_ROAD } })
            .select('captain stage status pickup destination goodsType goodsWeight fare reachedPickupAt reachedDropAt createdAt').lean()
        : [];
    const rideBy = new Map(rides.map(r => [ String(r.captain), r ]));
    const busy = new Set(rideBy.keys());
    return {
        generatedAt: new Date(),
        drivers: drivers.map(d => ({ ...d, presence: presenceOf(d, busy), ride: rideBy.get(String(d._id)) || null })),
    };
}

// Fleet money by day or by month: gross fare, platform commission, owner commission, driver payout
async function earnings(vendorId, { group = 'day', from, to }) {
    const { start, end } = adminService.parseRange(from, to, group === 'month' ? 365 : 30);
    const format = group === 'month' ? '%Y-%m' : '%Y-%m-%d';
    const rows = await rideModel.aggregate([
        { $match: { vendor: oid(vendorId), status: 'completed', $expr: { $and: [ { $gte: [ expr.completedDate, start ] }, { $lte: [ expr.completedDate, end ] } ] } } },
        {
            $group: {
                _id: { $dateToString: { format, date: expr.completedDate, timezone: TZ } },
                orders: { $sum: 1 },
                fare: { $sum: '$fare' },
                platform: { $sum: expr.commission },
                owner: { $sum: { $ifNull: [ '$ownerCommission', 0 ] } },
                driver: { $sum: expr.driverEarning },
                overtime: { $sum: { $ifNull: [ '$overtimeCharge', 0 ] } },
                distance: { $sum: { $ifNull: [ '$distance', 0 ] } },
            },
        },
        { $sort: { _id: -1 } },
    ]);
    const clean = rows.map(r => ({
        key: r._id, orders: r.orders, fare: Math.round(r.fare), platform: Math.round(r.platform), owner: Math.round(r.owner),
        driver: Math.round(r.driver), overtime: Math.round(r.overtime), distanceKm: Math.round(r.distance / 100) / 10,
    }));
    const total = (k) => clean.reduce((sum, r) => sum + r[ k ], 0);
    return {
        group,
        range: { from: toDayKey(start), to: toDayKey(end) },
        rows: clean,
        totals: { orders: total('orders'), fare: total('fare'), platform: total('platform'), owner: total('owner'), driver: total('driver'), overtime: total('overtime'), distanceKm: Math.round(total('distanceKm') * 10) / 10 },
    };
}

// Everything on the owner's home screen
async function dashboard(vendor, days) {
    const fleet = { vendor: vendor._id };
    const drivers = await captainModel.find(fleet).select(DRIVER_FIELDS).lean();
    const driverIds = drivers.map(d => d._id);

    const [ period, today, allTime, busy, activeOrders, recentOrders ] = await Promise.all([
        fleetReport(vendor._id, adminService.parseRange(null, null, days)),
        fleetReport(vendor._id, { start: adminService.startOfToday(), end: new Date() }),
        rideModel.aggregate([
            { $match: { ...fleet, status: 'completed' } },
            { $group: { _id: null, orders: { $sum: 1 }, fare: { $sum: '$fare' }, earning: { $sum: expr.driverEarning }, commission: { $sum: expr.commission }, owner: { $sum: { $ifNull: [ '$ownerCommission', 0 ] } } } },
        ]),
        busyDriverIds(driverIds),
        withPeople(rideModel.find({ ...fleet, status: { $in: ON_THE_ROAD } }).sort({ createdAt: -1 })).select(ORDER_FIELDS).lean(),
        withPeople(rideModel.find(fleet).sort({ createdAt: -1 }).limit(8)).select(ORDER_FIELDS).lean(),
    ]);

    const presence = drivers.map(d => presenceOf(d, busy));
    const count = (state) => presence.filter(p => p === state).length;
    const rated = drivers.filter(d => d.rating?.count);
    const ratingCount = rated.reduce((total, d) => total + d.rating.count, 0);

    // top drivers of the period, including any who have since left the fleet
    const top = period.byDriver.slice(0, 5);
    const names = await captainModel.find({ _id: { $in: top.map(t => t.captain) } }).select('fullname vehicle.plate vendor').lean();
    const nameById = new Map(names.map(n => [ String(n._id), n ]));

    const total = allTime[ 0 ] || {};
    return {
        days,
        generatedAt: new Date(),
        drivers: {
            total: drivers.length,
            online: count('active'),
            busy: count('busy'),
            offline: count('inactive'),
            blocked: count('blocked'),
            kycPending: drivers.filter(d => d.kyc?.status !== 'verified').length,
        },
        rating: ratingCount
            ? { average: Math.round((rated.reduce((s, d) => s + d.rating.average * d.rating.count, 0) / ratingCount) * 10) / 10, count: ratingCount }
            : { average: 0, count: 0 },
        vehicles: {
            total: vendor.vehicles.length,
            assigned: vendor.vehicles.filter(v => v.driver).length,
            free: vendor.vehicles.filter(v => !v.driver).length,
        },
        today: today.summary,
        allTime: {
            orders: total.orders || 0,
            fare: Math.round(total.fare || 0),
            earning: Math.round(total.earning || 0),
            commission: Math.round(total.commission || 0),
            owner: Math.round(total.owner || 0),
        },
        period,
        topDrivers: top.map(t => {
            const driver = nameById.get(String(t.captain));
            return { ...t, driver: driver || null, inFleet: Boolean(driver && String(driver.vendor) === String(vendor._id)) };
        }),
        activeOrders,
        recentOrders,
    };
}

// Fleet drivers with their order stats in this fleet and whether they are on a delivery now
async function listDrivers(vendorId) {
    const drivers = await captainModel.find({ vendor: vendorId }).select(DRIVER_FIELDS).sort({ vendorJoinedAt: -1, _id: -1 }).lean();
    const ids = drivers.map(d => d._id);
    const [ stats, busy ] = await Promise.all([
        adminService.getRideStatsFor('captain', ids, { vendor: oid(vendorId) }),
        busyDriverIds(ids),
    ]);
    return drivers.map(d => ({ ...d, presence: presenceOf(d, busy), stats: stats[ String(d._id) ] || adminService.emptyStats }));
}

async function driverDetail(vendorId, captainId) {
    const captain = await captainModel.findOne({ _id: captainId, vendor: vendorId }).select(DRIVER_FIELDS).lean();
    if (!captain) return null;

    const inFleet = { vendor: oid(vendorId), captain: captain._id };
    const [ stats, busy, activeOrder, recentOrders, report, rewards ] = await Promise.all([
        adminService.getRideStatsFor('captain', [ captain._id ], { vendor: oid(vendorId) }),
        busyDriverIds([ captain._id ]),
        withPeople(rideModel.findOne({ captain: captain._id, status: { $in: ON_THE_ROAD } }).sort({ createdAt: -1 })).select(ORDER_FIELDS).lean(),
        withPeople(rideModel.find(inFleet).sort({ createdAt: -1 }).limit(20)).select(ORDER_FIELDS).lean(),
        fleetReport(vendorId, adminService.parseRange(null, null, 14), { captain: captain._id }),
        // milestone rewards are the driver's own money; the owner only sees them as a record
        milestoneRewardModel.find({ captain: captain._id }).sort({ createdAt: -1 }).limit(20).lean(),
    ]);

    return {
        rewards,
        ...captain,
        presence: presenceOf(captain, busy),
        stats: stats[ String(captain._id) ] || adminService.emptyStats,
        activeOrder,
        recentOrders,
        last14Days: { summary: report.summary, daily: report.daily },
    };
}

// Copies a fleet vehicle onto the driver (orders are matched on captain.vehicle) and marks it as theirs
async function assignVehicle(vendor, captain, vehicleId) {
    const vehicle = vendor.vehicles.id(vehicleId);
    if (!vehicle) throw httpError('This vehicle is not in your fleet.', 404);
    if (vehicle.driver && String(vehicle.driver) !== String(captain._id)) {
        throw httpError('This vehicle already has a driver. Give that driver another vehicle first.', 409);
    }
    if (await rideModel.exists({ captain: captain._id, status: { $in: ON_THE_ROAD } })) {
        throw httpError('This driver is on a delivery. Change the vehicle after it is finished.', 409);
    }

    vendor.vehicles.forEach(v => {
        if (v.driver && String(v.driver) === String(captain._id)) v.driver = undefined;
    });
    vehicle.driver = captain._id;
    captain.vehicle = { color: vehicle.color, plate: vehicle.plate, capacity: vehicle.capacity, vehicleType: vehicle.vehicleType };
    await captain.save();
    await vendor.save();
}

// Adds an existing driver to a fleet; if their own vehicle is already on the fleet list, it becomes theirs
async function linkDriver(vendor, captain) {
    if (captain.vendor && String(captain.vendor) !== String(vendor._id)) {
        throw httpError('This driver already works for another fleet owner.', 409);
    }
    captain.vendor = vendor._id;
    captain.vendorJoinedAt = captain.vendorJoinedAt || new Date();
    const ownVehicle = vendor.vehicles.find(v => !v.driver && plateKey(v.plate) === plateKey(captain.vehicle?.plate));
    if (ownVehicle) ownVehicle.driver = captain._id;
    await captain.save();
    await vendor.save();
}

// Takes a driver out of their fleet and frees the fleet vehicle they were using
async function unlinkDriver(captain) {
    const vendorId = captain.vendor;
    captain.vendor = undefined;
    captain.vendorJoinedAt = undefined;
    await captain.save();
    if (vendorId) await releaseVehicles(vendorId, captain._id);
}

const releaseVehicles = (vendorId, captainId) => vendorModel.updateOne(
    { _id: vendorId },
    { $unset: { 'vehicles.$[v].driver': '' } },
    { arrayFilters: [ { 'v.driver': oid(captainId) } ] }
);

// Orders filter for the owner's Orders page and CSV export
function orderFilter(vendorId, query) {
    const filter = { vendor: oid(vendorId) };
    if (query.status) filter.status = query.status;
    if (query.captain) filter.captain = oid(query.captain);
    if (query.from || query.to) {
        const { start, end } = adminService.parseRange(query.from, query.to, 3650);
        filter.createdAt = { $gte: start, $lte: end };
    }
    return filter;
}

async function listOrders(vendorId, query) {
    const pagination = adminService.getPagination(query);
    const filter = orderFilter(vendorId, query);
    const [ items, total, totals ] = await Promise.all([
        withPeople(rideModel.find(filter).sort({ createdAt: -1 }).skip(pagination.skip).limit(pagination.limit)).select(ORDER_FIELDS).lean(),
        rideModel.countDocuments(filter),
        rideModel.aggregate([
            { $match: { ...filter, status: 'completed' } },
            { $group: { _id: null, orders: { $sum: 1 }, fare: { $sum: '$fare' }, earning: { $sum: expr.driverEarning }, commission: { $sum: expr.commission }, owner: { $sum: { $ifNull: [ '$ownerCommission', 0 ] } } } },
        ]),
    ]);
    const t = totals[ 0 ] || {};
    return {
        ...adminService.paginated(items, total, pagination),
        totals: { completed: t.orders || 0, fare: Math.round(t.fare || 0), earning: Math.round(t.earning || 0), commission: Math.round(t.commission || 0), owner: Math.round(t.owner || 0) },
    };
}

module.exports = {
    DRIVER_FIELDS,
    ORDER_FIELDS,
    httpError,
    plateKey,
    fleetReport,
    vehiclesWithDrivers,
    liveFleet,
    earnings,
    dashboard,
    listDrivers,
    driverDetail,
    assignVehicle,
    linkDriver,
    unlinkDriver,
    releaseVehicles,
    orderFilter,
    listOrders,
    withPeople,
};
