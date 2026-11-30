// Fills the database with demo customers, drivers, fleet owners, goods bookings and notification logs
// so every admin section has something to show.
// Usage: npm run seed-demo            (re-running replaces the previous demo data)
//        npm run seed-demo -- --clear (only removes the demo data)
// Demo accounts all use the email domain below and the password DEMO_PASSWORD.
require('dotenv').config();
const mongoose = require('mongoose');
const userModel = require('../models/user.model');
const captainModel = require('../models/captain.model');
const vendorModel = require('../models/vendor.model');
const rideModel = require('../models/ride.model');
const notificationLogModel = require('../models/notificationLog.model');
const settingService = require('../services/setting.service');
const walletTransactionModel = require('../models/walletTransaction.model');
const milestoneModel = require('../models/milestone.model');
const milestoneRewardModel = require('../models/milestoneReward.model');
const { refreshCaptainRating, refreshUserRating } = require('../services/ride.service');
const { splitFare, paymentPlan } = require('../services/pricing.service');
const { checkAfterDelivery } = require('../services/milestone.service');
const { hashNumber, isValidNumber } = require('../services/aadhaar.service');
const { VEHICLE_BY_KEY, GOODS_TYPES } = require('../config/vehicles');

const DEMO_DOMAIN = 'demo.khushitransport.local';
const DEMO_PASSWORD = 'Demo@1234';

// Fixed seed so every run produces the same data set
let seed = 20261112;
const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
};
const pick = (list) => list[ Math.floor(rand() * list.length) ];
const between = (min, max) => min + rand() * (max - min);

const RIDERS = [
    [ 'Aarav', 'Sharma' ], [ 'Priya', 'Verma' ], [ 'Rohan', 'Gupta' ], [ 'Sneha', 'Iyer' ],
    [ 'Vikram', 'Singh' ], [ 'Ananya', 'Reddy' ], [ 'Karan', 'Mehta' ], [ 'Neha', 'Kapoor' ],
    [ 'Arjun', 'Nair' ], [ 'Pooja', 'Joshi' ], [ 'Rahul', 'Yadav' ], [ 'Kavya', 'Bansal' ],
];

const RATING_PRAISE = [ 'On time and careful with the goods', 'Very polite driver', 'Helped with loading', 'Quick delivery' ];
const RATING_COMPLAINTS = [ 'Came late to pickup', 'Asked for extra money', 'Goods were not handled carefully' ];
const CUSTOMER_PRAISE = [ 'Goods were ready and packed', 'Helped with loading', 'Paid on time' ];
const CUSTOMER_COMPLAINTS = [ 'Kept me waiting at pickup', 'Goods were not packed', 'Argued about the payment' ];

// Distance milestones for drivers (rewards go to the driver's wallet only)
const DEMO_MILESTONES = [
    { title: 'First 150 km bonus', distanceKm: 150, reward: 200, repeating: false },
    { title: 'Every 200 km', distanceKm: 200, reward: 300, repeating: true },
    { title: 'Super driver: 1,000 km', distanceKm: 1000, reward: 2000, repeating: false },
];

// A demo Aadhaar number with a valid checksum, different for every customer
const demoAadhaar = (i) => {
    const base = `99${String(100000000 + i * 7919).slice(-9)}`;
    for (let d = 0; d < 10; d++) if (isValidNumber(base + d)) return base + d;
    return null;
};

const CAPTAINS = [
    [ 'Suresh', 'Kumar', 'mini_truck', 'White', 'DL 1L AB 1234' ],
    [ 'Ramesh', 'Chauhan', 'mini_truck', 'Blue', 'DL 1L CD 5678' ],
    [ 'Mahesh', 'Tiwari', 'pickup', 'White', 'HR 55 EF 9012' ],
    [ 'Imran', 'Khan', 'pickup', 'Grey', 'UP 16 GH 3456' ],
    [ 'Deepak', 'Rawat', 'three_wheeler', 'Yellow', 'DL 1L JK 7890' ],
    [ 'Gurpreet', 'Sandhu', 'three_wheeler', 'Green', 'DL 1L LM 2345' ],
    [ 'Santosh', 'Mishra', 'three_wheeler', 'Yellow', 'UP 14 NP 6789' ],
    [ 'Ajay', 'Thakur', 'two_wheeler', 'Black', 'DL 5S QR 1122' ],
    [ 'Manoj', 'Pandey', 'truck', 'Orange', 'HR 38 ST 3344' ],
    [ 'Farhan', 'Ali', 'two_wheeler', 'Blue', 'DL 8S UV 5566' ],
];

// Fleet owners and the drivers (index in CAPTAINS) who work for them; `spare` vehicles have no driver yet
const VENDORS = [
    { first: 'Rakesh', last: 'Sharma', business: 'Sharma Logistics', city: 'New Delhi', code: 'KTDEMO01', drivers: [ 1, 2, 4 ], shares: [ 20, 25, 15 ],
        spare: [ [ 'three_wheeler', 'Yellow', 'DL 1L ZX 4455' ] ], address: 'Plot 14, Okhla Industrial Area Phase 2', gstin: '07AABCS1429B1Z5' },
    { first: 'Salim', last: 'Qureshi', business: 'Qureshi Transport Co.', city: 'Gurugram', code: 'KTDEMO02', drivers: [ 3, 8 ], shares: [ 20, 20 ],
        spare: [], address: 'Sector 37, Pace City 1' },
];

// name, latitude, longitude
const PLACES = [
    [ 'Connaught Place, New Delhi, Delhi', 28.6315, 77.2167 ],
    [ 'Indira Gandhi International Airport, New Delhi, Delhi', 28.5562, 77.1000 ],
    [ 'Hauz Khas Village, New Delhi, Delhi', 28.5535, 77.1942 ],
    [ 'Karol Bagh, New Delhi, Delhi', 28.6514, 77.1907 ],
    [ 'Saket Select Citywalk, New Delhi, Delhi', 28.5286, 77.2190 ],
    [ 'Lajpat Nagar Central Market, New Delhi, Delhi', 28.5677, 77.2433 ],
    [ 'New Delhi Railway Station, New Delhi, Delhi', 28.6429, 77.2191 ],
    [ 'Cyber Hub, DLF Cyber City, Gurugram, Haryana', 28.4950, 77.0890 ],
    [ 'Sector 18 Market, Noida, Uttar Pradesh', 28.5708, 77.3261 ],
    [ 'Dwarka Sector 21 Metro Station, New Delhi, Delhi', 28.5523, 77.0583 ],
    [ 'Chandni Chowk, Old Delhi, Delhi', 28.6506, 77.2303 ],
    [ 'Nehru Place, New Delhi, Delhi', 28.5494, 77.2517 ],
    [ 'Rajouri Garden, New Delhi, Delhi', 28.6415, 77.1209 ],
    [ 'Anand Vihar ISBT, Delhi', 28.6469, 77.3160 ],
];

const CANCEL_REASONS = [ 'Customer not reachable', 'Duplicate booking', 'Driver vehicle breakdown', 'Wrong pickup location' ];
const RECEIVERS = [ 'Amit Arora', 'Sunita Devi', 'Rajesh Traders', 'Meena Stores', 'Harish Electricals', 'Nisha Furnishings', 'Gupta Hardware', 'Shree Garments' ];

const kmBetween = ([ , lat1, lng1 ], [ , lat2, lng2 ]) => {
    const rad = (deg) => deg * Math.PI / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
        + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(a)) * 1.35; // road distance is longer than the straight line
};

const demoEmail = (first, last) => `${first}.${last}@${DEMO_DOMAIN}`.toLowerCase();
const demoFilter = { email: new RegExp(`@${DEMO_DOMAIN.replace(/\./g, '\\.')}$`) };

async function clearDemoData() {
    const [ users, captains, vendors ] = await Promise.all([
        userModel.find(demoFilter).select('_id').lean(),
        captainModel.find(demoFilter).select('_id').lean(),
        vendorModel.find(demoFilter).select('_id').lean(),
    ]);
    const userIds = users.map((u) => u._id);
    const captainIds = captains.map((c) => c._id);
    const rides = await rideModel.find({ user: { $in: userIds } }).select('_id').lean();

    await notificationLogModel.deleteMany({
        $or: [ { ride: { $in: rides.map((r) => r._id) } }, { recipientId: { $in: [ ...userIds, ...captainIds ] } } ],
    });
    await rideModel.deleteMany({ user: { $in: userIds } });
    await walletTransactionModel.deleteMany({ accountId: { $in: [ ...userIds, ...captainIds ] } });
    await milestoneRewardModel.deleteMany({ captain: { $in: captainIds } });
    await milestoneModel.deleteMany({ title: { $in: DEMO_MILESTONES.map((m) => m.title) } });
    await userModel.deleteMany({ _id: { $in: userIds } });
    await captainModel.deleteMany({ _id: { $in: captainIds } });
    // real drivers someone added to a demo fleet become independent again
    await captainModel.updateMany({ vendor: { $in: vendors.map((v) => v._id) } }, { $unset: { vendor: '', vendorJoinedAt: '' } });
    await vendorModel.deleteMany({ _id: { $in: vendors.map((v) => v._id) } });
    return { users: userIds.length, captains: captainIds.length, vendors: vendors.length, rides: rides.length };
}

async function main() {
    await mongoose.connect(process.env.MONGODB_URI);

    const removed = await clearDemoData();
    console.log(`Removed old demo data: ${removed.users} customers, ${removed.captains} drivers, ${removed.vendors} fleet owners, ${removed.rides} bookings`);
    if (process.argv.includes('--clear')) return mongoose.disconnect();

    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    const password = await userModel.hashPassword(DEMO_PASSWORD);

    const users = await userModel.insertMany(RIDERS.map(([ firstname, lastname ], i) => {
        const joined = new Date(now - between(5, 60) * DAY);
        return {
            fullname: { firstname, lastname },
            email: demoEmail(firstname, lastname),
            password,
            phone: `+9190000001${String(i).padStart(2, '0')}`,
            isBlocked: i === RIDERS.length - 1,
            // Rahul hasn't verified his Aadhaar yet, so the app asks him before he can book
            aadhaar: firstname === 'Rahul' ? { status: 'unverified' } : {
                status: 'verified', name: `${firstname} ${lastname}`, masked: `XXXX-XXXX-${demoAadhaar(i).slice(-4)}`,
                hash: hashNumber(demoAadhaar(i)), verifiedAt: joined, provider: 'sandbox',
            },
            createdAt: joined,
            updatedAt: joined,
        };
    }), { timestamps: false });

    const captains = await captainModel.insertMany(CAPTAINS.map(([ firstname, lastname, vehicleType, color, plate ], i) => {
        const joined = new Date(now - between(10, 75) * DAY);
        const base = pick(PLACES);
        return {
            fullname: { firstname, lastname },
            email: demoEmail(firstname, lastname),
            password,
            phone: `+9190000002${String(i).padStart(2, '0')}`,
            isBlocked: i === 6,
            status: i === 6 || i === 9 ? 'inactive' : 'active',
            vehicle: { color, plate, capacity: VEHICLE_BY_KEY[ vehicleType ].capacityKg, vehicleType },
            // the first driver waits for KYC review so the admin KYC screen has a case; the rest can take orders
            kyc: i === 0
                ? { status: 'pending', documentsSubmitted: false, submittedAt: joined }
                : { status: 'verified', documentsSubmitted: true, submittedAt: joined, reviewedAt: joined },
            location: { ltd: base[ 1 ] + between(-0.01, 0.01), lng: base[ 2 ] + between(-0.01, 0.01) },
            createdAt: joined,
            updatedAt: joined,
        };
    }), { timestamps: false });

    // Fleet owners: each driver's vehicle is on their owner's list, plus any spare vehicles
    const vendors = await vendorModel.insertMany(VENDORS.map((v, i) => {
        const fleet = v.drivers.map((index) => captains[ index ]);
        const joined = new Date(Math.min(...fleet.map((c) => c.createdAt.getTime())) - between(2, 6) * DAY);
        return {
            fullname: { firstname: v.first, lastname: v.last },
            businessName: v.business,
            email: demoEmail(v.first, v.last),
            phone: `+9190000004${String(i).padStart(2, '0')}`,
            address: v.address,
            city: v.city,
            gstin: v.gstin,
            fleetCode: v.code,
            password,
            vehicles: [
                ...fleet.map(({ _id, vehicle: { color, plate, capacity, vehicleType } }, n) => ({ color, plate, capacity, vehicleType, driver: _id, ownerCommissionPercent: v.shares[ n ], createdAt: joined, updatedAt: joined })),
                ...v.spare.map(([ vehicleType, color, plate ]) => ({ vehicleType, color, plate, capacity: VEHICLE_BY_KEY[ vehicleType ].capacityKg, createdAt: joined, updatedAt: joined })),
            ],
            createdAt: joined,
            updatedAt: joined,
        };
    }), { timestamps: false });
    const OWNER_SHARE = new Map();
    for (const [ i, v ] of VENDORS.entries()) {
        for (const [ n, index ] of v.drivers.entries()) {
            OWNER_SHARE.set(String(captains[ index ]._id), v.shares[ n ]);
            const captain = captains[ index ];
            captain.vendor = vendors[ i ]._id;
            captain.vendorJoinedAt = captain.createdAt;
            await captainModel.updateOne({ _id: captain._id }, { vendor: captain.vendor, vendorJoinedAt: captain.vendorJoinedAt }, { timestamps: false });
        }
    }

    const fares = await settingService.getFareSettings();
    const { defaultPercent } = await settingService.getCommissionSettings();
    const paymentRules = await settingService.getPaymentRules();
    // Saved so the Fares page shows stored values rather than built-in defaults
    await settingService.updateFareSettings(fares);

    const captainsFor = (rideType) => captains.filter((c) => !c.isBlocked && c.vehicle.vehicleType === rideType);
    const bookers = users.filter((u) => !u.isBlocked && u.aadhaar?.status === 'verified');
    const at = (base, minutes) => new Date(base.getTime() + minutes * 60 * 1000);
    const overtime = (from, to, free) => {
        const minutes = Math.max(0, Math.floor((to - from) / 60000) - free);
        return { minutes, charge: Math.round(minutes * fares.overtimePerMinute) };
    };

    const buildRide = (status, createdAt) => {
        const from = pick(PLACES);
        let to = pick(PLACES);
        while (to === from) to = pick(PLACES);
        const vehicleType = pick([ 'two_wheeler', 'three_wheeler', 'three_wheeler', 'mini_truck', 'mini_truck', 'pickup', 'pickup', 'truck' ]);
        const km = kmBetween(from, to);
        const minutes = km * between(2.2, 3.4);
        const rate = fares[ vehicleType ];
        const capacityKg = VEHICLE_BY_KEY[ vehicleType ].capacityKg;
        const helpers = vehicleType === 'two_wheeler' ? 0 : pick([ 0, 0, 1, 1, 2 ]);
        const helperCharge = helpers * fares.helperCharge;
        const baseFare = Math.round(rate.baseFare + km * rate.perKm + minutes * rate.perMinute) + helperCharge;
        const plan = paymentPlan(baseFare, km, paymentRules);
        const ride = {
            user: pick(bookers)._id,
            pickup: from[ 0 ],
            destination: to[ 0 ],
            vehicleType,
            distance: Math.round(km * 1000),
            duration: Math.round(minutes * 60),
            fare: baseFare,
            fareBeforeDiscount: baseFare,
            discount: 0,
            goodsType: vehicleType === 'two_wheeler' ? 'Documents / Parcels' : pick(GOODS_TYPES.slice(0, 6)),
            goodsWeight: Math.max(1, Math.round(between(0.15, 0.9) * capacityKg)),
            receiverName: pick(RECEIVERS),
            receiverPhone: `+9190000003${String(Math.floor(between(0, 100))).padStart(2, '0')}`,
            helpers,
            helperCharge,
            otp: String(Math.floor(between(100000, 999999))),
            loadingFreeMinutes: fares.loadingFreeMinutes,
            unloadingFreeMinutes: fares.unloadingFreeMinutes,
            overtimePerMinute: fares.overtimePerMinute,
            commissionPercent: defaultPercent,
            commissionRule: 'Default',
            payment: {
                longTrip: plan.longTrip, limitKm: plan.limitKm, advancePercent: plan.advancePercent,
                beforeDeparturePercent: plan.beforeDeparturePercent, advance: plan.advance, loading: plan.loading, delivery: plan.delivery,
            },
            amountPaid: 0,
            paymentMethod: 'wallet',
            paymentStatus: 'pending',
            status,
            createdAt,
            updatedAt: createdAt,
        };
        if (plan.advance) {
            ride.payment.advancePaidAt = createdAt;
            ride.amountPaid = plan.advance;
            ride.paymentStatus = 'partial';
        }

        let ownerPercent = 0;
        if (status !== 'pending') {
            const captain = pick(captainsFor(vehicleType));
            ride.captain = captain._id;
            ride.stage = 'to_pickup';
            // orders taken by a fleet driver belong to that fleet, with the owner's share for that vehicle
            if (captain.vendor) {
                ride.vendor = captain.vendor;
                ownerPercent = OWNER_SHARE.get(String(captain._id)) || 0;
            }
        }

        if (status === 'ongoing' || status === 'completed') {
            const arrive = between(8, 20);
            ride.reachedPickupAt = at(createdAt, arrive);
            ride.stage = 'loading';
            // now and then loading runs past the free hour
            const loadMinutes = rand() < 0.2 ? between(62, 95) : between(15, 50);
            if (status === 'completed' || rand() < 0.5) {
                ride.loadingCompletedAt = at(ride.reachedPickupAt, loadMinutes);
                const lo = overtime(ride.reachedPickupAt, ride.loadingCompletedAt, fares.loadingFreeMinutes);
                ride.loadingOvertimeMinutes = lo.minutes;
                ride.loadingOvertimeCharge = lo.charge;
                ride.payment.loadingPaidAt = at(ride.loadingCompletedAt, between(1, 4));
                ride.amountPaid += plan.loading;
                ride.paymentStatus = 'partial';
                ride.departedAt = at(ride.payment.loadingPaidAt, between(1, 3));
                ride.stage = 'in_transit';
            }
        }

        if (status === 'completed') {
            ride.reachedDropAt = at(ride.departedAt, minutes);
            const unloadMinutes = rand() < 0.15 ? between(62, 90) : between(10, 45);
            ride.completedAt = at(ride.reachedDropAt, unloadMinutes);
            const un = overtime(ride.reachedDropAt, ride.completedAt, fares.unloadingFreeMinutes);
            ride.unloadingOvertimeMinutes = un.minutes;
            ride.unloadingOvertimeCharge = un.charge;
            ride.overtimeCharge = (ride.loadingOvertimeCharge || 0) + un.charge;
            ride.fare += ride.overtimeCharge;
            ride.stage = 'done';
            ride.payment.delivery = ride.fare - ride.amountPaid;
            ride.payment.deliveryPaidAt = ride.completedAt;
            ride.amountPaid = ride.fare;
            ride.paymentStatus = 'paid';
            ride.paidAt = ride.completedAt;
            ride.updatedAt = ride.completedAt;
            // most customers rate the driver afterwards
            if (rand() < 0.75) {
                const stars = pick([ 5, 5, 5, 5, 4, 4, 4, 3, 5, 2 ]);
                ride.rating = {
                    stars,
                    comment: rand() < 0.4 ? pick(stars >= 4 ? RATING_PRAISE : RATING_COMPLAINTS) : undefined,
                    tags: stars >= 4 ? [ pick([ 'On time', 'Careful with goods', 'Polite', 'Helped with loading' ]) ] : [ pick([ 'Arrived late', 'Rough handling' ]) ],
                    ratedAt: at(ride.completedAt, between(5, 90)),
                };
            }
            // and drivers rate the customer
            if (rand() < 0.65) {
                const stars = pick([ 5, 5, 5, 4, 4, 3, 5, 2 ]);
                ride.customerRating = {
                    stars,
                    comment: rand() < 0.3 ? pick(stars >= 4 ? CUSTOMER_PRAISE : CUSTOMER_COMPLAINTS) : undefined,
                    tags: stars >= 4 ? [ pick([ 'Ready on time', 'Goods packed well', 'Helpful' ]) ] : [ pick([ 'Delayed loading', 'Payment issue' ]) ],
                    ratedAt: at(ride.completedAt, between(2, 30)),
                };
            }
        }

        // platform commission first, then the owner's share for the vehicle, the rest to the driver
        Object.assign(ride, splitFare({ fare: ride.fare, commissionPercent: defaultPercent, ownerPercent }));

        if (status === 'cancelled') {
            ride.cancelledBy = rand() < 0.7 ? 'user' : 'admin';
            ride.cancelReason = ride.cancelledBy === 'admin' ? pick(CANCEL_REASONS) : 'Cancelled by customer';
            delete ride.stage;
            // some were cancelled before any driver took them
            if (rand() < 0.5) { delete ride.captain; delete ride.vendor; }
            ride.updatedAt = at(createdAt, between(1, 8));
            if (ride.amountPaid) {
                ride.payment.refunded = ride.amountPaid;
                ride.paymentStatus = 'refunded';
                ride.amountPaid = 0;
            }
        }
        return ride;
    };

    const rideDocs = [];
    // 30 days of history, busier on recent days so the charts have a shape
    for (let day = 29; day >= 0; day--) {
        const count = Math.round(between(1, 3) + (29 - day) / 10);
        for (let n = 0; n < count; n++) {
            const createdAt = new Date(now - day * DAY - between(0.5, 14) * 60 * 60 * 1000);
            if (createdAt.getTime() > now - 5 * 60 * 60 * 1000) continue;
            rideDocs.push(buildRide(rand() < 0.82 ? 'completed' : 'cancelled', createdAt));
        }
    }
    // A few orders in progress for the Live page and the owner map
    rideDocs.push(buildRide('pending', new Date(now - 2 * 60 * 1000)));
    rideDocs.push(buildRide('pending', new Date(now - 4 * 60 * 1000)));
    rideDocs.push(buildRide('accepted', new Date(now - 7 * 60 * 1000)));
    rideDocs.push(buildRide('ongoing', new Date(now - 48 * 60 * 1000)));
    rideDocs.push(buildRide('ongoing', new Date(now - 70 * 60 * 1000)));

    // One order refunded to the wallet by support
    const refundable = rideDocs.find((r) => r.status === 'completed' && !r.overtimeCharge);
    if (refundable) {
        refundable.paymentStatus = 'refunded';
        refundable.refundedAt = at(refundable.completedAt, 180);
        refundable.payment.refunded = refundable.amountPaid;
    }

    const rides = await rideModel.insertMany(rideDocs, { timestamps: false });
    for (const captain of captains) await refreshCaptainRating(captain._id);
    for (const user of users) await refreshUserRating(user._id);

    // Wallet statements: a top-up first, then every payment and refund in time order.
    // Karan's last delivery was never paid, so his wallet shows dues.
    const owing = users.find((u) => u.fullname.firstname === 'Karan');
    const txns = [];
    for (const user of users) {
        const events = [];
        for (const r of rides.filter((x) => String(x.user) === String(user._id))) {
            if (r.payment.advance && r.payment.advancePaidAt) events.push({ at: r.payment.advancePaidAt, kind: 'advance', amount: -r.payment.advance, ride: r._id, note: `${r.payment.advancePercent}% advance` });
            if (r.payment.loadingPaidAt) events.push({ at: r.payment.loadingPaidAt, kind: 'loading', amount: -r.payment.loading, ride: r._id, note: 'Paid after loading' });
            if (r.payment.deliveryPaidAt) events.push({ at: r.payment.deliveryPaidAt, kind: 'delivery', amount: -r.payment.delivery, ride: r._id, note: r.overtimeCharge ? `Rest of the fare + ₹${r.overtimeCharge} overtime` : 'Rest of the fare at delivery' });
            if (r.payment.refunded) events.push({ at: r.refundedAt || r.updatedAt, kind: 'refund', amount: r.payment.refunded, ride: r._id, note: r.status === 'cancelled' ? 'Advance refunded' : 'Order refunded by support' });
        }
        events.sort((a, b) => a.at - b.at);
        const spent = -events.reduce((sum, e) => sum + e.amount, 0);
        let dues = 0;
        if (user === owing) {
            const last = [ ...events ].reverse().find((e) => e.kind === 'delivery');
            if (last) {
                dues = -last.amount;
                await rideModel.updateOne({ _id: last.ride }, { 'payment.unpaid': dues });
            }
        }
        const topup = Math.max(0, spent - dues) + (user === owing ? 0 : Math.round(between(15, 60)) * 100);
        const firstAt = events[ 0 ]?.at || user.createdAt;
        let balance = 0;
        if (topup > 0) {
            balance = topup;
            txns.push({ account: 'user', accountId: user._id, kind: 'topup', amount: topup, balanceAfter: balance, reference: `demo_topup_${user._id}`, note: 'Added via UPI', createdAt: new Date(Math.min(firstAt.getTime() - DAY, user.createdAt.getTime())) });
        }
        for (const e of events) {
            balance += e.amount;
            txns.push({ account: 'user', accountId: user._id, kind: e.kind, amount: e.amount, balanceAfter: balance, ride: e.ride, note: e.note, createdAt: e.at });
        }
        await userModel.updateOne({ _id: user._id }, { 'wallet.balance': balance });
    }
    await walletTransactionModel.insertMany(txns, { timestamps: false });

    // Driver milestones (started 60 days ago so the demo trips count) and the rewards reached so far
    const milestones = await milestoneModel.insertMany(DEMO_MILESTONES.map((m) => ({ ...m, startsAt: new Date(now - 60 * DAY) })));
    let rewardCount = 0;
    for (const captain of captains) {
        const last = rides.filter((r) => String(r.captain) === String(captain._id) && r.status === 'completed').sort((a, b) => b.completedAt - a.completedAt)[ 0 ];
        if (last) rewardCount += (await checkAfterDelivery(captain._id, last._id)).length;
    }

    const userById = new Map(users.map((u) => [ String(u._id), u ]));
    const captainById = new Map(captains.map((c) => [ String(c._id), c ]));
    const personName = (p) => `${p.fullname.firstname} ${p.fullname.lastname}`;

    const logs = [];
    const log = (ride, event, channel, at) => {
        const isRider = event.startsWith('rider.');
        const person = isRider ? userById.get(String(ride.user)) : captainById.get(String(ride.captain));
        if (!person) return;
        const roll = rand();
        const status = roll < 0.7 ? 'sent' : roll < 0.85 ? 'failed' : 'skipped';
        logs.push({
            event,
            channel,
            recipientType: isRider ? 'rider' : 'captain',
            recipientId: person._id,
            recipientName: personName(person),
            to: channel === 'email' ? person.email : channel === 'push' ? 'browser' : person.phone,
            status,
            detail: status === 'sent' ? 'Demo entry' : status === 'failed' ? 'Demo entry: provider rejected the message' : 'Demo entry: channel not configured',
            ride: ride._id,
            createdAt: at,
        });
    };
    // Logs expire after 30 days, so only recent rides get them
    for (const ride of rides.filter((r) => r.createdAt.getTime() > now - 10 * DAY)) {
        if (ride.status === 'completed') {
            log(ride, 'rider.ride_accepted', pick([ 'sms', 'push' ]), ride.createdAt);
            log(ride, 'rider.ride_completed', 'email', ride.completedAt);
            log(ride, 'rider.payment_due', 'sms', ride.loadingCompletedAt || ride.completedAt);
            log(ride, 'captain.payment_received', 'push', ride.payment?.loadingPaidAt || ride.completedAt);
            log(ride, 'captain.ride_completed', pick([ 'push', 'whatsapp' ]), ride.completedAt);
            if (ride.loadingOvertimeCharge) log(ride, 'rider.overtime_started', 'sms', ride.reachedPickupAt);
        } else if (ride.status === 'cancelled') {
            log(ride, ride.cancelledBy === 'admin' ? 'rider.ride_cancelled_by_admin' : 'captain.ride_cancelled_by_rider', pick([ 'sms', 'email' ]), ride.updatedAt);
        } else if (ride.status === 'ongoing') {
            log(ride, 'rider.ride_started', 'push', ride.createdAt);
        } else if (ride.status === 'accepted') {
            log(ride, 'rider.ride_accepted', 'sms', ride.createdAt);
        }
    }
    await notificationLogModel.insertMany(logs);

    const byStatus = rides.reduce((acc, r) => ({ ...acc, [ r.status ]: (acc[ r.status ] || 0) + 1 }), {});
    console.log(`Added ${users.length} customers, ${captains.length} drivers, ${vendors.length} fleet owners, ${rides.length} bookings, ${logs.length} notification logs`);
    console.log(`Fleet owners: ${vendors.map((v) => `${v.businessName} (${v.email}, code ${v.fleetCode})`).join('; ')}`);
    console.log(`Orders with loading/unloading overtime: ${rides.filter((r) => r.overtimeCharge > 0).length}; ${milestones.length} milestones, ${rewardCount} rewards paid`);
    console.log(`Wallets: every customer has a balance; ${owing?.fullname.firstname} has unpaid dues; Rahul has not verified his Aadhaar yet`);
    console.log('Bookings by status:', JSON.stringify(byStatus));
    console.log(`Demo login: any <first>.<last>@${DEMO_DOMAIN} with password ${DEMO_PASSWORD}`);
    await mongoose.disconnect();
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
