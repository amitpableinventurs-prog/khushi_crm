const rideModel = require('../models/ride.model');
const userModel = require('../models/user.model');
const captainModel = require('../models/captain.model');
const settingModel = require('../models/setting.model');
const notificationLogModel = require('../models/notificationLog.model');
const integrationService = require('./integration.service');
const emailService = require('./email.service');
const twilioService = require('./twilio.service');
const fcmService = require('./fcm.service');
const { vehicleLabel } = require('../config/vehicles');
const { translator } = require('../config/messages');

// Ride notifications over email, SMS, WhatsApp and browser push.
// Which channels fire for which event is set in Admin > Notifications.

const CHANNELS = [ 'email', 'sms', 'whatsapp', 'push' ];
const APP_URL = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');

const name = (person) => person?.fullname?.firstname || 'there';
const fullName = (person) => [ person?.fullname?.firstname, person?.fullname?.lastname ].filter(Boolean).join(' ');
const money = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const short = (place) => String(place || '').split(',')[ 0 ];
const vehicle = (captain) => [ captain?.vehicle?.color, vehicleLabel(captain?.vehicle?.vehicleType) ].filter(Boolean).join(' ');
const goods = (ride) => [ ride.goodsType, ride.goodsWeight ? `${ride.goodsWeight} kg` : '', ride.helpers ? `${ride.helpers} helper${ride.helpers > 1 ? 's' : ''}` : '' ].filter(Boolean).join(' · ');
const tripRows = (ride) => [ [ 'From', ride.pickup ], [ 'To', ride.destination ], ...(goods(ride) ? [ [ 'Goods', goods(ride) ] ] : []), [ 'Fare', money(ride.fare) ] ];

const EVENTS = {
    'rider.ride_accepted': {
        audience: 'rider',
        label: 'Driver accepted the delivery',
        description: 'Driver name, vehicle and the OTP to start the delivery',
        defaults: { email: true, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand }) => {
            const text = `${brand}: ${fullName(ride.captain)} (${vehicle(ride.captain)}, ${ride.captain?.vehicle?.plate}) is coming to pick up your goods. Share OTP ${ride.otp} with your driver to start the delivery.`;
            return {
                title: 'Your driver is on the way',
                text,
                link: '/home',
                email: {
                    subject: 'Your driver is on the way',
                    lines: [ `Hi ${name(ride.user)}, ${fullName(ride.captain)} has accepted your delivery.`, `Share this OTP with your driver to start the delivery: ${ride.otp}` ],
                    rows: [ [ 'Driver', fullName(ride.captain) ], [ 'Vehicle', `${vehicle(ride.captain)} · ${ride.captain?.vehicle?.plate}` ], [ 'OTP', ride.otp ], ...tripRows(ride) ],
                },
            };
        },
    },
    'rider.ride_started': {
        audience: 'rider',
        label: 'Delivery started',
        description: 'Sent when the driver enters the OTP',
        defaults: { email: false, sms: false, whatsapp: false, push: true },
        build: ({ ride, brand }) => ({
            title: 'Delivery started',
            text: `${brand}: Your delivery to ${short(ride.destination)} has started. Your goods are on the way.`,
            link: '/riding',
            email: { subject: 'Your delivery has started', lines: [ `Hi ${name(ride.user)}, your delivery to ${ride.destination} has started. Your goods are on the way.` ], rows: tripRows(ride) },
        }),
    },
    'rider.ride_completed': {
        audience: 'rider',
        label: 'Delivery completed (receipt)',
        description: 'Fare, payment method and trip details',
        defaults: { email: true, sms: false, whatsapp: false, push: true },
        build: ({ ride, brand }) => {
            const method = ride.paymentMethod === 'online' ? 'paid online' : 'paid in cash';
            return {
                title: `Delivery completed · ${money(ride.fare)}`,
                text: `${brand}: Your delivery to ${short(ride.destination)} is complete. Fare ${money(ride.fare)} (${method}). Thank you for choosing us!`,
                link: '/home',
                email: {
                    subject: `Receipt for your delivery · ${money(ride.fare)}`,
                    heading: 'Thanks for choosing us',
                    lines: [ `Hi ${name(ride.user)}, here is the receipt for your delivery.` ],
                    rows: [
                        ...tripRows(ride),
                        [ 'Payment', ride.paymentMethod === 'online' ? `Online${ride.paymentID ? ` (${ride.paymentID})` : ''}` : 'Cash' ],
                        [ 'Driver', `${fullName(ride.captain)} · ${ride.captain?.vehicle?.plate || ''}` ],
                        [ 'Distance', ride.distance ? `${(ride.distance / 1000).toFixed(1)} km` : '—' ],
                        [ 'Date', new Date(ride.completedAt || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) ],
                    ],
                },
            };
        },
    },
    'rider.ride_cancelled_by_admin': {
        audience: 'rider',
        label: 'Delivery cancelled by admin',
        description: 'Includes the reason the admin entered',
        defaults: { email: true, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand }) => ({
            title: 'Your delivery was cancelled',
            text: `${brand}: Your delivery from ${short(ride.pickup)} was cancelled by our support team. Reason: ${ride.cancelReason || 'not given'}.`,
            link: '/home',
            email: { subject: 'Your delivery was cancelled', lines: [ `Hi ${name(ride.user)}, our support team cancelled your delivery.`, `Reason: ${ride.cancelReason || 'not given'}` ], rows: tripRows(ride) },
        }),
    },
    'rider.payment_due': {
        audience: 'rider',
        label: 'Loading done: payment due',
        description: 'Asks the customer to pay up to 80% of the fare from the wallet so the trip can start',
        defaults: { email: false, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand }) => ({
            title: `Loading done · pay ${money(ride.payment?.loading)}`,
            text: `${brand}: Your goods are loaded. Pay ${money(ride.payment?.loading)} from your wallet so the driver can start the trip to ${short(ride.destination)}.`,
            link: '/riding',
            email: { subject: `Pay ${money(ride.payment?.loading)} to start your delivery`, lines: [ `Hi ${name(ride.user)}, your goods are loaded. Pay ${money(ride.payment?.loading)} from your wallet in the app so the driver can leave.` ], rows: tripRows(ride) },
        }),
    },
    'rider.overtime_warning': {
        audience: 'rider',
        label: 'Free loading/unloading time almost over',
        description: 'Sent when 10 minutes of free time are left',
        defaults: { email: false, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand, extra }) => ({
            title: `${extra?.minutesLeft || 10} min of free ${extra?.phase || 'loading'} time left`,
            text: `${brand}: ${extra?.minutesLeft || 10} minutes of free ${extra?.phase || 'loading'} time are left. After that ${money(ride.overtimePerMinute)} per minute is charged.`,
            link: '/riding',
            email: { subject: `${extra?.minutesLeft || 10} minutes of free ${extra?.phase || 'loading'} time left`, lines: [ `After the free time, overtime of ${money(ride.overtimePerMinute)} per minute is added to your bill.` ], rows: tripRows(ride) },
        }),
    },
    'rider.overtime_started': {
        audience: 'rider',
        label: 'Overtime started',
        description: 'Sent when the free loading or unloading time is used up',
        defaults: { email: false, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand, extra }) => ({
            title: `${extra?.phase === 'unloading' ? 'Unloading' : 'Loading'} overtime started`,
            text: `${brand}: The free ${extra?.phase || 'loading'} time is over. Overtime of ${money(ride.overtimePerMinute)} per minute is now added to your bill.`,
            link: '/riding',
            email: { subject: 'Overtime started', lines: [ `The free ${extra?.phase || 'loading'} time is over. ${money(ride.overtimePerMinute)} per minute is added to your bill until it is finished.` ], rows: tripRows(ride) },
        }),
    },
    'rider.wallet_dues': {
        audience: 'rider',
        label: 'Unpaid dues after delivery',
        description: 'The delivery payment took the wallet below zero',
        defaults: { email: true, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand }) => ({
            title: `Unpaid dues ${money(ride.payment?.unpaid)}`,
            text: `${brand}: ${money(ride.payment?.unpaid)} for your delivery to ${short(ride.destination)} is unpaid. Add money to your wallet to clear it; you can book again once the balance is zero or more.`,
            link: '/wallet',
            email: { subject: `Unpaid dues of ${money(ride.payment?.unpaid)}`, lines: [ `Hi ${name(ride.user)}, ${money(ride.payment?.unpaid)} for this delivery is unpaid and shows as a negative wallet balance.`, 'Add money to your wallet to clear it. New bookings are possible once the balance is zero or more.' ], rows: tripRows(ride) },
        }),
    },
    'captain.new_ride_request': {
        audience: 'captain',
        label: 'New delivery request nearby',
        description: 'Sent to every available driver the request is offered to',
        defaults: { email: false, sms: false, whatsapp: false, push: true },
        build: ({ ride, brand, t }) => ({
            title: t('notify.newRide.title', { amount: money(ride.fare) }),
            text: `${brand}: ${t('notify.newRide.text', { amount: money(ride.fare), from: short(ride.pickup), to: short(ride.destination) })}`,
            link: '/captain-home',
            email: { subject: t('notify.newRide.title', { amount: money(ride.fare) }), lines: [ t('notify.newRide.text', { amount: money(ride.fare), from: short(ride.pickup), to: short(ride.destination) }) ], rows: tripRows(ride) },
        }),
    },
    'captain.ride_cancelled_by_rider': {
        audience: 'captain',
        label: 'Customer cancelled the delivery',
        description: 'Sent to the driver who accepted it',
        defaults: { email: false, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand, t }) => ({
            title: t('notify.cancelledByCustomer.title'),
            text: `${brand}: ${t('notify.cancelledByCustomer.text', { from: short(ride.pickup) })}`,
            link: '/captain-home',
            email: { subject: t('notify.cancelledByCustomer.title'), lines: [ t('notify.cancelledByCustomer.text', { from: short(ride.pickup) }) ], rows: tripRows(ride) },
        }),
    },
    'captain.ride_cancelled_by_admin': {
        audience: 'captain',
        label: 'Delivery cancelled by admin',
        description: 'Includes the reason the admin entered',
        defaults: { email: false, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand, t }) => ({
            title: t('notify.cancelledByAdmin.title'),
            text: `${brand}: ${t('notify.cancelledByAdmin.text', { from: short(ride.pickup), reason: ride.cancelReason || '—' })}`,
            link: '/captain-home',
            email: { subject: t('notify.cancelledByAdmin.title'), lines: [ t('notify.cancelledByAdmin.text', { from: short(ride.pickup), reason: ride.cancelReason || '—' }) ], rows: tripRows(ride) },
        }),
    },
    'captain.payment_received': {
        audience: 'captain',
        label: 'Customer paid (you can start the trip)',
        description: 'The customer paid 80% after loading, so the driver can leave pickup',
        defaults: { email: false, sms: false, whatsapp: false, push: true },
        build: ({ ride, brand, t }) => ({
            title: t('notify.paymentReceived.title', { amount: money(ride.payment?.loading || ride.fare) }),
            text: `${brand}: ${t('notify.paymentReceived.text', { amount: money(ride.payment?.loading || ride.fare) })}`,
            link: '/captain-riding',
            email: { subject: t('notify.paymentReceived.title', { amount: money(ride.payment?.loading || ride.fare) }), lines: [ t('notify.paymentReceived.text', { amount: money(ride.payment?.loading || ride.fare) }) ], rows: tripRows(ride) },
        }),
    },
    'captain.milestone_reached': {
        audience: 'captain',
        label: 'Milestone reward credited',
        description: 'Driver reached a distance milestone; the reward is in their wallet',
        defaults: { email: false, sms: true, whatsapp: false, push: true },
        build: ({ ride, brand, extra, t }) => ({
            title: t('notify.milestone.title', { amount: money(extra?.reward) }),
            text: `${brand}: ${t('notify.milestone.text', { km: (extra?.distanceKm || 0).toLocaleString('en-IN'), amount: money(extra?.reward) })}`,
            link: '/captain-orders',
            email: { subject: t('notify.milestone.title', { amount: money(extra?.reward) }), lines: [ t('notify.milestone.text', { km: (extra?.distanceKm || 0).toLocaleString('en-IN'), amount: money(extra?.reward) }) ], rows: [] },
        }),
    },
    'captain.ride_completed': {
        audience: 'captain',
        label: 'Delivery completed (earnings)',
        description: 'What the driver earned for the delivery',
        defaults: { email: false, sms: false, whatsapp: false, push: true },
        build: ({ ride, brand, t }) => ({
            title: t('notify.completed.title', { amount: money(ride.driverEarning ?? ride.fare) }),
            text: `${brand}: ${t('notify.completed.text', { place: short(ride.destination), amount: money(ride.driverEarning ?? ride.fare) })}`,
            link: '/captain-home',
            email: { subject: t('notify.completed.title', { amount: money(ride.driverEarning ?? ride.fare) }), lines: [ t('notify.completed.text', { place: short(ride.destination), amount: money(ride.driverEarning ?? ride.fare) }) ], rows: tripRows(ride) },
        }),
    },
};

module.exports.EVENTS = EVENTS;
module.exports.CHANNELS = CHANNELS;

// ---------- Rules (which channels per event) ----------

const RULES_KEY = 'notificationRules';
let rulesCache = null;

module.exports.getRules = async () => {
    if (!rulesCache || rulesCache.expires < Date.now()) {
        const saved = (await settingModel.findOne({ key: RULES_KEY }).lean())?.value || {};
        const value = Object.fromEntries(Object.entries(EVENTS).map(([ key, ev ]) => [
            key,
            Object.fromEntries(CHANNELS.map(ch => [ ch, saved[ key ]?.[ ch ] ?? ev.defaults[ ch ] ])),
        ]));
        rulesCache = { value, expires: Date.now() + 30000 };
    }
    return rulesCache.value;
}

module.exports.updateRules = async (rules) => {
    const clean = Object.fromEntries(Object.keys(EVENTS).map(key => [
        key,
        Object.fromEntries(CHANNELS.map(ch => [ ch, Boolean(rules?.[ key ]?.[ ch ]) ])),
    ]));
    await settingModel.findOneAndUpdate({ key: RULES_KEY }, { value: clean }, { upsert: true });
    rulesCache = null;
    return module.exports.getRules();
}

// ---------- Channel status (is each integration usable?) ----------

module.exports.getChannelStatus = async () => {
    const [ smtp, twilio, firebase ] = await Promise.all([ 'smtp', 'twilio', 'firebase' ].map(n => integrationService.get(n)));
    const twilioReady = Boolean(twilio.accountSid && twilio.authToken);
    return {
        email: { ready: Boolean(smtp.enabled && smtp.host && smtp.user && smtp.password), integration: 'Email (SMTP)' },
        sms: { ready: Boolean(twilio.enabled && twilioReady && twilio.smsFrom), integration: 'Twilio SMS' },
        whatsapp: { ready: Boolean(twilio.whatsappEnabled && twilioReady && twilio.whatsappFrom), integration: 'Twilio WhatsApp' },
        push: { ready: fcmService.webConfig(firebase).enabled, integration: 'Firebase push' },
    };
}

// ---------- Sending ----------

const maskEmail = (e) => e ? e.replace(/^(.{2}).*(@.*)$/, '$1•••$2') : '';
const maskPhone = (p) => p ? `•••${p.slice(-4)}` : '';

async function log(entry) {
    try {
        await notificationLogModel.create(entry);
    } catch (err) {
        console.error('Notification log error:', err.message);
    }
}

// Sends `message` to one person on one channel. Returns { status, detail, to }.
async function deliver(channel, person, personModel, message, configs) {
    if (channel === 'email') {
        if (!configs.status.email.ready) return { status: 'skipped', detail: 'Email (SMTP) is off' };
        if (!person.email) return { status: 'skipped', detail: 'No email address' };
        await emailService.sendEmail({ to: person.email, ...message.email });
        return { status: 'sent', to: maskEmail(person.email) };
    }

    if (channel === 'sms' || channel === 'whatsapp') {
        if (!configs.status[ channel ].ready) return { status: 'skipped', detail: `${configs.status[ channel ].integration} is off` };
        const phone = twilioService.normalizePhone(person.phone, configs.twilio.defaultCountryCode);
        if (!phone) return { status: 'skipped', detail: 'No phone number' };
        const result = await twilioService.send(configs.twilio, { to: phone, body: message.text, channel });
        return { status: 'sent', to: maskPhone(phone), detail: `Twilio ${result.status}` };
    }

    if (channel === 'push') {
        if (!configs.status.push.ready) return { status: 'skipped', detail: 'Firebase push is off' };
        const tokens = person.pushTokens || [];
        if (!tokens.length) return { status: 'skipped', detail: 'Notifications not turned on in their browser' };
        const sa = fcmService.parseServiceAccount(configs.firebase.serviceAccountJson);
        const results = await Promise.all(tokens.map(token => fcmService.send(sa, token, {
            title: message.title,
            body: message.text,
            link: message.link ? `${APP_URL()}${message.link}` : undefined,
            data: message.data,
        })));
        const invalid = tokens.filter((t, i) => results[ i ].invalidToken);
        if (invalid.length && personModel) await personModel.updateOne({ _id: person._id }, { $pull: { pushTokens: { $in: invalid } } });
        const sent = results.filter(r => r.ok).length;
        if (!sent) throw new Error(results[ 0 ]?.error || 'Push failed');
        return { status: 'sent', to: `${sent} device${sent === 1 ? '' : 's'}` };
    }

    return { status: 'skipped', detail: 'Unknown channel' };
}

async function loadConfigs() {
    const [ twilio, firebase, status ] = await Promise.all([
        integrationService.get('twilio'),
        integrationService.get('firebase'),
        module.exports.getChannelStatus(),
    ]);
    return { twilio, firebase, status };
}

async function brandName() {
    return (await integrationService.get('smtp')).fromName || 'Khushi Transport';
}

async function dispatch(eventKey, { rideId, captainIds, extra }) {
    const event = EVENTS[ eventKey ];
    const rules = (await module.exports.getRules())[ eventKey ];
    const channels = CHANNELS.filter(ch => rules[ ch ]);
    if (!channels.length) return;

    const ride = await rideModel.findById(rideId).select('+otp')
        .populate({ path: 'user', select: '+pushTokens' })
        .populate({ path: 'captain', select: '+pushTokens' });
    if (!ride) return;

    let recipients;
    if (event.audience === 'rider') recipients = ride.user ? [ ride.user ] : [];
    else if (captainIds) recipients = await captainModel.find({ _id: { $in: captainIds }, isBlocked: { $ne: true } }).select('+pushTokens');
    else recipients = ride.captain ? [ ride.captain ] : [];
    if (!recipients.length) return;

    const [ configs, brand ] = await Promise.all([ loadConfigs(), brandName() ]);
    const personModel = event.audience === 'rider' ? userModel : captainModel;

    await Promise.all(recipients.flatMap(person => channels.map(async channel => {
        // drivers get their messages in the language they chose in the driver app
        const t = translator(event.audience === 'captain' ? person.language : 'en');
        const message = { ...event.build({ ride, brand, extra, t }), data: { event: eventKey, rideId: String(ride._id) } };
        let result;
        try {
            result = await deliver(channel, person, personModel, message, configs);
        } catch (err) {
            result = { status: 'failed', detail: err.message };
        }
        await log({
            event: eventKey,
            channel,
            recipientType: event.audience,
            recipientId: person._id,
            recipientName: fullName(person) || person.email,
            to: result.to,
            status: result.status,
            detail: result.detail,
            ride: ride._id,
        });
    })));
}

// Fire-and-forget: never slows down or breaks the ride flow
module.exports.notify = (eventKey, payload) => {
    dispatch(eventKey, payload).catch(err => console.error(`Notification ${eventKey} failed:`, err.message));
}

// ---------- Admin test send ----------

module.exports.sendTest = async (channel, to, adminName) => {
    const [ configs, brand ] = await Promise.all([ loadConfigs(), brandName() ]);
    const message = {
        title: `${brand} test notification`,
        text: `${brand}: This is a test ${channel} notification sent by ${adminName} from the admin panel.`,
        link: '/',
        email: { subject: 'Test notification', lines: [ `This is a test notification sent by ${adminName} from the admin panel. Your email notifications are working.` ] },
        data: { event: 'test' },
    };

    let person = { email: to, phone: to };
    let personModel = null;
    if (channel === 'push') {
        // push goes to the devices of a rider or captain, found by their email
        const email = String(to || '').toLowerCase().trim();
        person = await userModel.findOne({ email }).select('+pushTokens');
        personModel = userModel;
        if (!person) {
            person = await captainModel.findOne({ email }).select('+pushTokens');
            personModel = captainModel;
        }
        if (!person) return { ok: false, message: 'No rider or captain with that email.' };
    }

    let result;
    try {
        result = await deliver(channel, person, personModel, message, configs);
    } catch (err) {
        result = { status: 'failed', detail: err.message };
    }
    await log({ event: 'test', channel, recipientType: 'test', recipientName: adminName, to: result.to, status: result.status, detail: result.detail });

    if (result.status === 'sent') return { ok: true, message: `Sent to ${result.to}.` };
    return { ok: false, message: result.detail };
}
