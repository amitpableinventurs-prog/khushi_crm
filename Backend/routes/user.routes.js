const express = require('express');
const router = express.Router();
const { body } = require("express-validator")
const userController = require('../controllers/user.controller');
const authMiddleware = require('../middlewares/auth.middleware');
const { profileRules, updateProfile } = require('../services/profile.service');
const userModel = require('../models/user.model');
const walletController = require('../controllers/wallet.controller');


router.post('/register', [
    body('email').isEmail().withMessage('Invalid Email'),
    body('fullname.firstname').isLength({ min: 3 }).withMessage('First name must be at least 3 characters long'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long'),
    body('phone').optional({ values: 'falsy' }).matches(/^\+?[\d\s-]{10,16}$/).withMessage('Phone must be 10 digits, or include the country code like +91...')
],
    userController.registerUser
)

router.post('/login', [
    body('email').isEmail().withMessage('Invalid Email'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long')
],
    userController.loginUser
)

router.get('/profile', authMiddleware.authUser, userController.getUserProfile)
router.patch('/profile', authMiddleware.authUser, profileRules, updateProfile(userModel, 'user'))

router.get('/logout', authMiddleware.authUser, userController.logoutUser)

// Prepaid wallet: balance, statement and top-ups
router.get('/wallet', authMiddleware.authUser, walletController.getWallet)
router.post('/wallet/topup', authMiddleware.authUser, body('amount').isFloat({ gt: 0 }).withMessage('Enter an amount'), walletController.startTopup)
router.post('/wallet/topup/verify', authMiddleware.authUser, [
    body('razorpay_order_id').isString().notEmpty(),
    body('razorpay_payment_id').isString().notEmpty(),
    body('razorpay_signature').isString().notEmpty(),
], walletController.verifyTopup)

// Aadhaar OTP verification (needed before the first booking)
router.get('/aadhaar', authMiddleware.authUser, walletController.getAadhaar)
router.post('/aadhaar/otp', authMiddleware.authUser, body('number').isString().trim().isLength({ min: 12, max: 14 }).withMessage('Enter your 12-digit Aadhaar number'), walletController.requestAadhaarOtp)
router.post('/aadhaar/verify', authMiddleware.authUser, body('otp').isString().trim().isLength({ min: 4, max: 8 }).withMessage('Enter the OTP'), walletController.verifyAadhaarOtp)

router.post('/forgot-password', [
    body('email').isEmail().withMessage('Invalid Email')
], userController.forgotPassword);

router.post('/reset-password', [
    body('email').isEmail().withMessage('Invalid Email'),
    body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits'),
    body('newPassword').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long')
], userController.resetPassword);

module.exports = router;