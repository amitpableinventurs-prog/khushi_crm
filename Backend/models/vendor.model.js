const mongoose = require('mongoose')
const bcrypt = require('bcrypt')
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const { VEHICLE_TYPES } = require('../config/vehicles')

// A fleet owner ("vendor" in code): owns vehicles and has drivers (captains) working under them

const vehicleSchema = new mongoose.Schema({
    color: { type: String, required: true, trim: true, minlength: 3 },
    plate: { type: String, required: true, trim: true, uppercase: true },
    capacity: { type: Number, required: true, min: 1 },
    vehicleType: { type: String, required: true, enum: VEHICLE_TYPES },
    // the fleet driver currently using this vehicle; their captain.vehicle holds a copy of these details
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'captain' },
    // owner's share of each trip fare on this vehicle (% of the full fare), after the platform commission
    ownerCommissionPercent: { type: Number, default: 0, min: 0, max: 100 },
}, { timestamps: true })

// No 0/O or 1/I so the code can be read out over the phone
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newFleetCode = () => 'KT' + Array.from(crypto.randomBytes(6), byte => CODE_CHARS[ byte % CODE_CHARS.length ]).join('')

const vendorSchema = new mongoose.Schema({
    fullname: {
        firstname: { type: String, required: true, trim: true, minlength: 3 },
        lastname: { type: String, trim: true, minlength: 3 },
    },
    businessName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
        match: [ /^\S+@\S+\.\S+$/, 'Please enter a valid email' ],
    },
    phone: { type: String, required: true, trim: true },
    address: { type: String, trim: true, maxlength: 300 },
    city: { type: String, trim: true, maxlength: 80 },
    gstin: { type: String, trim: true, uppercase: true, maxlength: 15 },
    // Drivers who already have an account join this fleet by entering the code
    fleetCode: { type: String, unique: true, sparse: true, uppercase: true, trim: true },
    password: { type: String, required: true, select: false },
    isBlocked: { type: Boolean, default: false },
    vehicles: { type: [ vehicleSchema ], default: [] },
}, { timestamps: true })

// Accounts created before fleet codes existed get one the next time they are saved
vendorSchema.pre('validate', function (next) {
    if (!this.fleetCode) this.fleetCode = newFleetCode()
    next()
})

vendorSchema.methods.generateAuthToken = function () {
    return jwt.sign({ _id: this._id, role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: '24h' })
}

vendorSchema.methods.comparePassword = function (password) {
    return bcrypt.compare(password, this.password)
}

vendorSchema.statics.hashPassword = function (password) {
    return bcrypt.hash(password, 10)
}

module.exports = mongoose.model('vendor', vendorSchema)
