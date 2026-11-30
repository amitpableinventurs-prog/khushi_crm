const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');


const userSchema = new mongoose.Schema({
    fullname: {
        firstname: {
            type: String,
            required: true,
            minlength: [ 3, 'First name must be at least 3 characters long' ],
        },
        lastname: {
            type: String,
            minlength: [ 3, 'Last name must be at least 3 characters long' ],
        }
    },
    email: {
        type: String,
        required: true,
        unique: true,
        minlength: [ 5, 'Email must be at least 5 characters long' ],
    },
    password: {
        type: String,
        required: true,
        select: false,
    },
    socketId: {
        type: String,
    },
    isBlocked: {
        type: Boolean,
        default: false,
    },
    phone: {
        type: String,
        trim: true,
    },
    // Firebase Cloud Messaging device tokens for browser push
    pushTokens: {
        type: [ String ],
        select: false,
    },
    resetOtp: {
        type: String,
        select: false,
    },
    resetOtpExpires: {
        type: Date,
        select: false,
    },

    // Prepaid wallet: every order is paid from it; below zero means unpaid dues
    wallet: {
        balance: { type: Number, default: 0 },
    },

    // Aadhaar e-KYC. Only the result is kept: status, the name from Aadhaar and a masked number.
    // `hash` is a keyed hash of the number, so one Aadhaar can't be linked to two accounts
    // without storing the number itself.
    aadhaar: {
        status: { type: String, enum: [ 'unverified', 'otp_sent', 'verified' ], default: 'unverified' },
        name: { type: String, trim: true },
        masked: { type: String }, // XXXX-XXXX-1234
        hash: { type: String, select: false },
        verifiedAt: { type: Date },
        provider: { type: String },
        reference: { type: String, select: false },
    },
    // pending OTP check, cleared once verified
    aadhaarOtp: {
        type: new mongoose.Schema({
            hash: String, masked: String, otpHash: String, reference: String, expires: Date, attempts: Number,
        }, { _id: false }),
        select: false,
    },

    // Average of the stars drivers gave after completed deliveries
    rating: {
        average: { type: Number, default: 0 },
        count: { type: Number, default: 0 },
    },
}, { timestamps: true })

userSchema.index({ 'aadhaar.hash': 1 }, { unique: true, partialFilterExpression: { 'aadhaar.hash': { $type: 'string' } } })

userSchema.methods.generateAuthToken = function () {
    const token = jwt.sign({ _id: this._id }, process.env.JWT_SECRET, { expiresIn: '24h' });
    return token;
}

userSchema.methods.comparePassword = async function (password) {
    return await bcrypt.compare(password, this.password);
}

userSchema.statics.hashPassword = async function (password) {
    return await bcrypt.hash(password, 10);
}

const userModel = mongoose.model('user', userSchema);


module.exports = userModel;