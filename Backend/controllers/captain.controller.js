const captainModel = require('../models/captain.model');
const captainService = require('../services/captain.service');
const blackListTokenModel = require('../models/blackListToken.model');
const { validationResult } = require('express-validator');
const { isValidDocument } = require('../middlewares/kycUpload.middleware');
const vendorModel = require('../models/vendor.model');
const vendorService = require('../services/vendor.service');


const findFleetByCode = (code) => vendorModel.findOne({
    fleetCode: String(code).trim().toUpperCase(),
    isBlocked: { $ne: true },
});

// What a driver sees about the fleet owner they work for
const fleetInfo = (vendor, captain) => vendor ? {
    _id: vendor._id,
    businessName: vendor.businessName,
    ownerName: [ vendor.fullname?.firstname, vendor.fullname?.lastname ].filter(Boolean).join(' '),
    phone: vendor.phone,
    city: vendor.city,
    joinedAt: captain.vendorJoinedAt,
} : null;

const publicCaptain = (captain) => {
    const result = captain.toObject()
    delete result.password
    if (result.kyc) delete result.kyc.documents
    return result
}

module.exports.registerCaptain = async (req, res, next) => {

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    const { fullname, email, password, vehicle, phone, fleetCode } = req.body;
    const license = req.files?.license?.[ 0 ]
    const identity = req.files?.identity?.[ 0 ]
    if (!isValidDocument(license) || !isValidDocument(identity)) {
        return res.status(400).json({ message: 'Upload a valid driving licence and government ID (PDF, JPG, or PNG; max 3 MB each).' })
    }

    const cleanEmail = email.toLowerCase().trim();

    const isCaptainAlreadyExist = await captainModel.findOne({ email: cleanEmail });

    if (isCaptainAlreadyExist) {
        return res.status(400).json({ message: 'Captain already exist' });
    }

    // optional: joining a fleet owner's team with the code they shared
    let fleet = null;
    if (fleetCode?.trim()) {
        fleet = await findFleetByCode(fleetCode);
        if (!fleet) return res.status(400).json({ message: 'No fleet owner uses this fleet code. Check it with your fleet owner, or leave it empty.' });
    }

    const hashedPassword = await captainModel.hashPassword(password);

    const captain = await captainService.createCaptain({
        firstname: fullname.firstname,
        lastname: fullname.lastname,
        email: cleanEmail,
        password: hashedPassword,
        color: vehicle.color,
        plate: vehicle.plate,
        capacity: vehicle.capacity,
        vehicleType: vehicle.vehicleType,
        phone: phone?.trim() || undefined,
        kyc: {
            status: 'pending',
            documentsSubmitted: true,
            submittedAt: new Date(),
            documents: {
                license: { content: license.buffer, contentType: license.mimetype },
                identity: { content: identity.buffer, contentType: identity.mimetype },
            },
        }
    });

    captain.status = 'inactive';
    await captain.save();
    if (fleet) await vendorService.linkDriver(fleet, captain);

    const token = captain.generateAuthToken();

    res.status(201).json({ token, captain: publicCaptain(captain) });
}

module.exports.loginCaptain = async (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array(), message: errors.array()[0]?.msg || 'Validation error' });
    }

    const { email, password } = req.body;
    const cleanEmail = email.toLowerCase().trim();

    const captain = await captainModel.findOne({ email: cleanEmail }).select('+password');

    if (!captain) {
        return res.status(401).json({ message: 'Invalid email or password' });
    }

    const isMatch = await captain.comparePassword(password);

    if (!isMatch) {
        return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (captain.isBlocked) {
        return res.status(403).json({ message: 'Your account has been blocked. Please contact support.' });
    }

    captain.status = captain.kyc?.status === 'verified' ? 'active' : 'inactive';
    await captain.save();

    const token = captain.generateAuthToken();

    res.cookie('token', token);

    res.status(200).json({ token, captain: publicCaptain(captain) });
}

module.exports.getCaptainProfile = async (req, res, next) => {
    if (req.captain.kyc?.status === 'verified' && req.captain.status !== 'active') {
        req.captain.status = 'active'
        await req.captain.save()
    }
    res.status(200).json({ captain: req.captain });
}

module.exports.submitCaptainKyc = async (req, res) => {
    const license = req.files?.license?.[ 0 ]
    const identity = req.files?.identity?.[ 0 ]
    if (!isValidDocument(license) || !isValidDocument(identity)) {
        return res.status(400).json({ message: 'Upload a valid driving licence and government ID (PDF, JPG, or PNG; max 3 MB each).' })
    }

    const captain = await captainModel.findById(req.captain._id)
        .select('+kyc.documents.license +kyc.documents.license.content +kyc.documents.identity +kyc.documents.identity.content')
    if (!captain) return res.status(404).json({ message: 'Driver account not found.' })
    const hasExistingDocuments = captain.kyc?.documents?.license?.content && captain.kyc?.documents?.identity?.content
    if (captain.kyc?.status === 'verified' || (captain.kyc?.status !== 'rejected' && hasExistingDocuments)) {
        return res.status(409).json({ message: 'KYC documents can only be resubmitted after a rejection.' })
    }

    captain.kyc = {
        status: 'pending',
        documentsSubmitted: true,
        submittedAt: new Date(),
        reviewNote: undefined,
        documents: {
            license: { content: license.buffer, contentType: license.mimetype },
            identity: { content: identity.buffer, contentType: identity.mimetype },
        },
    }
    captain.status = 'inactive'
    await captain.save()
    return res.status(200).json({ captain: publicCaptain(captain), message: 'Documents submitted for verification.' })
}

module.exports.logoutCaptain = async (req, res, next) => {
    const token = req.cookies.token || req.headers.authorization?.split(' ')[ 1 ];

    if (req.captain?._id) {
        await captainModel.findByIdAndUpdate(req.captain._id, { status: 'inactive' });
    }

    if (token) {
        await blackListTokenModel.create({ token });
    }

    res.clearCookie('token');

    res.status(200).json({ message: 'Logout successfully' });
}

module.exports.forgotPassword = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array(), message: errors.array()[0]?.msg });
    }

    const { email } = req.body;
    const cleanEmail = email.toLowerCase().trim();
    const captain = await captainModel.findOne({ email: cleanEmail });

    if (!captain) {
        return res.status(404).json({ message: 'Captain with this email does not exist' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    captain.resetOtp = otp;
    captain.resetOtpExpires = Date.now() + 15 * 60 * 1000;
    await captain.save();

    try {
        const emailService = require('../services/email.service');
        await emailService.sendPasswordResetEmail({
            to: captain.email,
            otp,
            userName: captain.fullname?.firstname || 'Captain'
        });
        return res.status(200).json({ message: 'Password reset OTP sent to your email.' });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Failed to send reset email.' });
    }
};

module.exports.resetPassword = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array(), message: errors.array()[0]?.msg });
    }

    const { email, otp, newPassword } = req.body;
    const cleanEmail = email.toLowerCase().trim();
    const captain = await captainModel.findOne({ email: cleanEmail }).select('+resetOtp +resetOtpExpires +password');

    if (!captain || captain.resetOtp !== otp || !captain.resetOtpExpires || captain.resetOtpExpires < Date.now()) {
        return res.status(400).json({ message: 'Invalid or expired OTP code.' });
    }

    const hashedPassword = await captainModel.hashPassword(newPassword);
    captain.password = hashedPassword;
    captain.resetOtp = undefined;
    captain.resetOtpExpires = undefined;
    captain.status = captain.kyc?.status === 'verified' ? 'active' : 'inactive';
    await captain.save();

    return res.status(200).json({ message: 'Password reset successful. You can now log in.' });
};

// ---------- Fleet owner the driver works for ----------

module.exports.getFleet = async (req, res) => {
    const vendor = req.captain.vendor ? await vendorModel.findById(req.captain.vendor) : null;
    return res.status(200).json({ fleet: fleetInfo(vendor, req.captain) });
};

module.exports.joinFleet = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ]?.msg });
    }
    if (req.captain.vendor) {
        return res.status(409).json({ message: 'You already work for a fleet owner. Leave that fleet first.' });
    }
    const vendor = await findFleetByCode(req.body.fleetCode);
    if (!vendor) return res.status(404).json({ message: 'No fleet owner uses this code. Check it with your fleet owner.' });

    try {
        await vendorService.linkDriver(vendor, req.captain);
    } catch (err) {
        return res.status(err.status || 500).json({ message: err.message });
    }
    return res.status(200).json({ fleet: fleetInfo(vendor, req.captain), message: `You joined ${vendor.businessName}.` });
};

module.exports.leaveFleet = async (req, res) => {
    if (!req.captain.vendor) return res.status(200).json({ fleet: null });
    await vendorService.unlinkDriver(req.captain);
    return res.status(200).json({ fleet: null, message: 'You left the fleet. You now drive independently.' });
};

// Driver picked a language in the app; notifications and SMS follow it too
module.exports.setLanguage = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ]?.msg });
    }
    await captainModel.updateOne({ _id: req.captain._id }, { language: req.body.language });
    return res.status(200).json({ language: req.body.language });
};
