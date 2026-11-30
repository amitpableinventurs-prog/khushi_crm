const crypto = require('crypto');
const { validationResult } = require('express-validator');
const walletService = require('../services/wallet.service');
const paymentService = require('../services/payment.service');
const settingService = require('../services/setting.service');
const aadhaarService = require('../services/aadhaar.service');
const milestoneService = require('../services/milestone.service');
const integrationService = require('../services/integration.service');

const fail = (res, err) => {
    if (!err.status) console.error(err);
    return res.status(err.status || 500).json({ message: err.message, code: err.code, shortfall: err.shortfall });
};
const invalid = (req, res) => {
    const errors = validationResult(req);
    if (errors.isEmpty()) return false;
    res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ]?.msg });
    return true;
};

// ---------- Customer wallet ----------

async function topupOptions() {
    const [ rules, gateway ] = await Promise.all([ settingService.getPaymentRules(), paymentService.getConfig() ]);
    return {
        online: gateway.online,
        keyId: gateway.online ? gateway.keyId : undefined,
        testTopups: Boolean(rules.testTopups) && !gateway.online,
        minTopup: rules.minTopup,
        maxTopup: rules.maxTopup,
        rules: { longTripKm: rules.longTripKm, advancePercent: rules.advancePercent, beforeDeparturePercent: rules.beforeDeparturePercent, cancellationFeePercent: rules.cancellationFeePercent },
    };
}

module.exports.getWallet = async (req, res) => {
    try {
        const [ statement, options ] = await Promise.all([
            walletService.statement('user', req.user._id, { page: req.query.page }),
            topupOptions(),
        ]);
        return res.status(200).json({ ...statement, ...options });
    } catch (err) {
        return fail(res, err);
    }
};

// Starts a top-up: a Razorpay order, or (test mode, no gateway) credits straight away
module.exports.startTopup = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const amount = Math.round(Number(req.body.amount));
        const options = await topupOptions();
        if (amount < options.minTopup || amount > options.maxTopup) {
            return res.status(400).json({ message: `Add between ₹${options.minTopup} and ₹${options.maxTopup.toLocaleString('en-IN')}.` });
        }

        if (options.online) {
            const config = await paymentService.getConfig();
            const order = await paymentService.createOrder(config, {
                amount,
                receipt: `wallet_${String(req.user._id).slice(-8)}_${Date.now()}`,
                notes: { kind: 'wallet_topup', userId: String(req.user._id) },
            });
            const smtp = await integrationService.get('smtp');
            return res.status(200).json({
                mode: 'razorpay',
                orderId: order.id,
                amount: order.amount,
                currency: order.currency,
                keyId: config.keyId,
                businessName: smtp.fromName || 'Khushi Transport',
                prefill: {
                    name: [ req.user.fullname?.firstname, req.user.fullname?.lastname ].filter(Boolean).join(' '),
                    email: req.user.email,
                    contact: req.user.phone || undefined,
                },
            });
        }
        if (options.testTopups) {
            const result = await walletService.credit({
                account: 'user', accountId: req.user._id, amount, kind: 'topup',
                reference: `test_${crypto.randomUUID()}`, note: 'Test top-up (no payment gateway)',
            });
            return res.status(200).json({ mode: 'test', balance: result.balance });
        }
        return res.status(400).json({ message: 'Adding money is not available yet: online payments are not set up. Please contact support.', code: 'TOPUP_OFF' });
    } catch (err) {
        return fail(res, err);
    }
};

// Checkout success: verify the signature, read the paid amount from Razorpay, credit once
module.exports.verifyTopup = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
        const config = await paymentService.getConfig();
        if (!paymentService.verifyPaymentSignature(config, { orderId, paymentId, signature })) {
            return res.status(400).json({ message: 'Payment verification failed. If money was deducted it will be refunded automatically by Razorpay.' });
        }
        const payment = await paymentService.fetchPayment(config, paymentId);
        if (payment.order_id !== orderId || payment.notes?.userId !== String(req.user._id)) {
            return res.status(400).json({ message: 'This payment does not belong to your wallet.' });
        }
        const result = await creditTopup(payment);
        return res.status(200).json({ balance: result.balance, credited: !result.duplicate });
    } catch (err) {
        return fail(res, err);
    }
};

// Used by the checkout handler and the Razorpay webhook; the payment id stops a double credit
async function creditTopup(payment) {
    return walletService.credit({
        account: 'user', accountId: payment.notes.userId, amount: payment.amount / 100, kind: 'topup',
        reference: payment.id, note: `Added via ${payment.method || 'Razorpay'}`,
    });
}
module.exports.creditTopup = creditTopup;

// ---------- Aadhaar ----------

module.exports.getAadhaar = async (req, res) => {
    const config = await integrationService.get('aadhaar');
    return res.status(200).json({ ...(req.user.aadhaar?.toObject?.() || req.user.aadhaar || { status: 'unverified' }), sandbox: (config.provider || 'sandbox') === 'sandbox' });
};

module.exports.requestAadhaarOtp = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        return res.status(200).json(await aadhaarService.requestOtp(req.user._id, req.body.number));
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.verifyAadhaarOtp = async (req, res) => {
    if (invalid(req, res)) return;
    try {
        return res.status(200).json(await aadhaarService.verifyOtp(req.user._id, req.body.otp));
    } catch (err) {
        return fail(res, err);
    }
};

// ---------- Driver wallet and milestones ----------

module.exports.getCaptainWallet = async (req, res) => {
    try {
        const [ statement, progress ] = await Promise.all([
            walletService.statement('captain', req.captain._id, { page: req.query.page }),
            milestoneService.progressFor(req.captain._id),
        ]);
        return res.status(200).json({ ...statement, milestones: progress });
    } catch (err) {
        return fail(res, err);
    }
};

module.exports.getCaptainMilestones = async (req, res) => {
    try {
        return res.status(200).json(await milestoneService.progressFor(req.captain._id));
    } catch (err) {
        return fail(res, err);
    }
};
