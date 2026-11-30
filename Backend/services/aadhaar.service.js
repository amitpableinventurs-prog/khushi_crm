// Aadhaar OTP e-KYC for customers.
//
// Only the result is stored: status, the name returned by the provider and a masked number
// (XXXX-XXXX-1234). To enforce "one Aadhaar, one account" and to keep blocked numbers out, a keyed
// hash (HMAC-SHA256) of the number is stored instead of the number itself.
//
// Providers: Aadhaar e-KYC must go through a licensed KYC provider (or DigiLocker). Add one to
// PROVIDERS with the same two functions as `sandbox`. Until then the `sandbox` provider is used: it
// accepts any valid-looking Aadhaar number, prints the OTP in the backend console and returns it
// to the app so testers can see it. It must not be used for real customers.
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const userModel = require('../models/user.model');
const aadhaarBlockModel = require('../models/aadhaarBlock.model');
const integrationService = require('./integration.service');

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const httpError = (message, status = 400, code) => Object.assign(new Error(message), { status, code });

// ---------- Number checks ----------

// Verhoeff checksum, which every Aadhaar number carries in its last digit
const D = [
    [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9 ], [ 1, 2, 3, 4, 0, 6, 7, 8, 9, 5 ], [ 2, 3, 4, 0, 1, 7, 8, 9, 5, 6 ], [ 3, 4, 0, 1, 2, 8, 9, 5, 6, 7 ],
    [ 4, 0, 1, 2, 3, 9, 5, 6, 7, 8 ], [ 5, 9, 8, 7, 6, 0, 4, 3, 2, 1 ], [ 6, 5, 9, 8, 7, 1, 0, 4, 3, 2 ], [ 7, 6, 5, 9, 8, 2, 1, 0, 4, 3 ],
    [ 8, 7, 6, 5, 9, 3, 2, 1, 0, 4 ], [ 9, 8, 7, 6, 5, 4, 3, 2, 1, 0 ],
];
const P = [
    [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9 ], [ 1, 5, 7, 6, 2, 8, 3, 0, 9, 4 ], [ 5, 8, 0, 3, 7, 9, 6, 1, 4, 2 ], [ 8, 9, 1, 6, 0, 4, 3, 5, 2, 7 ],
    [ 9, 4, 5, 3, 1, 2, 6, 8, 7, 0 ], [ 4, 2, 8, 6, 5, 7, 3, 9, 0, 1 ], [ 2, 7, 9, 3, 8, 0, 6, 4, 1, 5 ], [ 7, 0, 4, 6, 9, 1, 3, 2, 5, 8 ],
];
const verhoeffValid = (digits) => {
    let c = 0;
    digits.split('').reverse().forEach((ch, i) => { c = D[ c ][ P[ i % 8 ][ Number(ch) ] ]; });
    return c === 0;
};

const clean = (number) => String(number || '').replace(/[\s-]/g, '');
const isValidNumber = (number) => /^[2-9]\d{11}$/.test(clean(number)) && verhoeffValid(clean(number));
const maskNumber = (number) => `XXXX-XXXX-${clean(number).slice(-4)}`;
const hashNumber = (number) => crypto
    .createHmac('sha256', `${process.env.AADHAAR_HASH_SECRET || process.env.JWT_SECRET}:aadhaar`)
    .update(clean(number))
    .digest('hex');

// ---------- Providers ----------

const PROVIDERS = {
    sandbox: {
        label: 'Sandbox (testing only)',
        async requestOtp() {
            const otp = String(crypto.randomInt(100000, 1000000));
            console.log(`[Aadhaar sandbox] OTP ${otp}`);
            return { reference: `sandbox_${crypto.randomUUID()}`, otp, sandboxOtp: otp };
        },
        // the sandbox has no Aadhaar data, so the account name stands in for the Aadhaar name
        async submitOtp({ user }) {
            return { name: [ user.fullname?.firstname, user.fullname?.lastname ].filter(Boolean).join(' ') };
        },
    },
};

async function provider() {
    const config = await integrationService.get('aadhaar');
    const key = PROVIDERS[ config.provider ] ? config.provider : 'sandbox';
    return { key, impl: PROVIDERS[ key ], config };
}

// ---------- Flow ----------

async function requestOtp(userId, number) {
    if (!isValidNumber(number)) throw httpError('Enter a valid 12-digit Aadhaar number.', 400, 'AADHAAR_INVALID');
    const hash = hashNumber(number);

    const user = await userModel.findById(userId).select('+aadhaar.hash');
    if (user.aadhaar?.status === 'verified') throw httpError('Your Aadhaar is already verified.', 409, 'AADHAAR_DONE');
    if (await aadhaarBlockModel.exists({ hash })) {
        throw httpError('This Aadhaar number cannot be used. Please contact support.', 403, 'AADHAAR_BLOCKED');
    }
    if (await userModel.exists({ 'aadhaar.hash': hash, _id: { $ne: userId } })) {
        throw httpError('This Aadhaar number is already linked to another account.', 409, 'AADHAAR_TAKEN');
    }

    const { key, impl, config } = await provider();
    const sent = await impl.requestOtp({ number: clean(number), user, config });
    await userModel.updateOne({ _id: userId }, {
        'aadhaar.status': 'otp_sent',
        aadhaarOtp: {
            hash,
            masked: maskNumber(number),
            reference: sent.reference,
            otpHash: sent.otp ? await bcrypt.hash(sent.otp, 8) : undefined,
            expires: new Date(Date.now() + OTP_TTL_MS),
            attempts: 0,
        },
    });
    return {
        masked: maskNumber(number),
        provider: key,
        // only the sandbox shows the OTP, so it can be tested without a real provider
        ...(key === 'sandbox' ? { sandboxOtp: sent.sandboxOtp } : {}),
        message: 'OTP sent to the mobile number linked with this Aadhaar.',
    };
}

async function verifyOtp(userId, otp) {
    const user = await userModel.findById(userId).select('+aadhaarOtp');
    const pending = user?.aadhaarOtp;
    if (!pending?.hash || !pending.expires || pending.expires < new Date()) {
        throw httpError('The OTP has expired. Request a new one.', 400, 'AADHAAR_OTP_EXPIRED');
    }
    if ((pending.attempts || 0) >= MAX_ATTEMPTS) {
        throw httpError('Too many wrong tries. Request a new OTP.', 429, 'AADHAAR_OTP_LOCKED');
    }

    const { key, impl, config } = await provider();
    if (pending.otpHash && !(await bcrypt.compare(String(otp), pending.otpHash))) {
        await userModel.updateOne({ _id: userId }, { $inc: { 'aadhaarOtp.attempts': 1 } });
        throw httpError('Wrong OTP. Please check and try again.', 400, 'AADHAAR_OTP_WRONG');
    }
    const result = await impl.submitOtp({ reference: pending.reference, otp: String(otp), user, config });

    // checked again in case someone verified the same number in the meantime
    if (await aadhaarBlockModel.exists({ hash: pending.hash })) throw httpError('This Aadhaar number cannot be used. Please contact support.', 403, 'AADHAAR_BLOCKED');
    try {
        await userModel.updateOne({ _id: userId }, {
            $set: {
                aadhaar: {
                    status: 'verified',
                    name: result.name,
                    masked: pending.masked,
                    hash: pending.hash,
                    verifiedAt: new Date(),
                    provider: key,
                    reference: pending.reference,
                },
            },
            $unset: { aadhaarOtp: '' },
        });
    } catch (err) {
        if (err.code === 11000) throw httpError('This Aadhaar number is already linked to another account.', 409, 'AADHAAR_TAKEN');
        throw err;
    }
    return { status: 'verified', name: result.name, masked: pending.masked };
}

// Admin blocks a customer: their Aadhaar can't verify any other account
async function blockForUser(userId, adminId, reason) {
    const user = await userModel.findById(userId).select('+aadhaar.hash');
    if (!user?.aadhaar?.hash) return;
    await aadhaarBlockModel.updateOne(
        { hash: user.aadhaar.hash },
        { $setOnInsert: { hash: user.aadhaar.hash, masked: user.aadhaar.masked, user: user._id, reason, blockedBy: adminId } },
        { upsert: true }
    );
}

async function unblockForUser(userId) {
    const user = await userModel.findById(userId).select('+aadhaar.hash');
    if (user?.aadhaar?.hash) await aadhaarBlockModel.deleteOne({ hash: user.aadhaar.hash });
}

module.exports = {
    PROVIDERS: Object.fromEntries(Object.entries(PROVIDERS).map(([ k, v ]) => [ k, v.label ])),
    isValidNumber,
    maskNumber,
    hashNumber,
    requestOtp,
    verifyOtp,
    blockForUser,
    unblockForUser,
};
