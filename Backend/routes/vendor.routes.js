const express = require('express')
const { body, param, query } = require('express-validator')
const vendorController = require('../controllers/vendor.controller')
const { authVendor } = require('../middlewares/auth.middleware')
const kycUpload = require('../middlewares/kycUpload.middleware')
const { VEHICLE_TYPES } = require('../config/vehicles')
const { RIDE_STATUSES } = require('../services/admin.service')

// Fleet owner ("vendor") panel API
const router = express.Router()

const phoneRule = (optional = false) => (optional ? body('phone').optional() : body('phone')).matches(/^\+?[\d\s-]{10,16}$/).withMessage('Enter a valid phone number')
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const validId = param('id').isMongoId().withMessage('Invalid driver id')
const vehicleId = param('vehicleId').isMongoId().withMessage('Invalid vehicle id')
const vehicleFields = [
    body('color').trim().isLength({ min: 3, max: 50 }).withMessage('Color must be at least 3 characters long'),
    body('plate').trim().isLength({ min: 3, max: 20 }).withMessage('Enter a valid vehicle plate'),
    body('capacity').isInt({ min: 1, max: 50000 }).withMessage('Load capacity must be between 1 and 50000 kg'),
    body('vehicleType').isIn(VEHICLE_TYPES).withMessage('Select a supported vehicle type'),
    // the owner can take up to what is left after the platform commission (80% when the platform takes 20%)
    body('ownerCommissionPercent').optional({ values: 'null' }).isFloat({ min: 0, max: 100 }).withMessage('Your share must be a percentage').bail()
        .custom(async (value) => {
            const { defaultPercent } = await require('../services/setting.service').getCommissionSettings()
            if (Number(value) > 100 - defaultPercent) throw new Error(`Your share can be at most ${100 - defaultPercent}% (the platform takes ${defaultPercent}%)`)
            return true
        }),
]
const orderFilters = [
    query('page').optional().isInt({ min: 1 }).withMessage('Invalid page'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Invalid limit'),
    query('status').optional({ values: 'falsy' }).isIn(RIDE_STATUSES).withMessage('Invalid status'),
    query('captain').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid driver'),
    query('from').optional({ values: 'falsy' }).isDate({ format: 'YYYY-MM-DD' }).withMessage('Invalid "from" date'),
    query('to').optional({ values: 'falsy' }).isDate({ format: 'YYYY-MM-DD' }).withMessage('Invalid "to" date'),
]

// Account
router.post('/register', [
    body('fullname.firstname').trim().isLength({ min: 3 }).withMessage('First name must be at least 3 characters long'),
    body('fullname.lastname').optional({ values: 'falsy' }).trim().isLength({ min: 3 }).withMessage('Last name must be at least 3 characters long'),
    body('businessName').trim().isLength({ min: 2, max: 120 }).withMessage('Business name is required'),
    body('email').isEmail().withMessage('Enter a valid email'),
    phoneRule(),
    body('city').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }).withMessage('City is too long'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters long'),
], vendorController.register)

router.post('/login', [
    body('email').isEmail().withMessage('Enter a valid email'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters long'),
], vendorController.login)

router.get('/profile', authVendor, vendorController.profile)
router.patch('/profile', authVendor, [
    body('fullname.firstname').optional().trim().isLength({ min: 3 }).withMessage('First name must be at least 3 characters long'),
    body('fullname.lastname').optional({ values: 'falsy' }).trim().isLength({ min: 3 }).withMessage('Last name must be at least 3 characters long'),
    body('businessName').optional().trim().isLength({ min: 2, max: 120 }).withMessage('Business name is required'),
    body('email').optional().isEmail().withMessage('Enter a valid email'),
    phoneRule(true),
    body('address').optional().isString().isLength({ max: 300 }).withMessage('Address is too long'),
    body('city').optional().isString().isLength({ max: 80 }).withMessage('City is too long'),
    body('gstin').optional({ values: 'falsy' }).trim().toUpperCase().matches(GSTIN).withMessage('GSTIN must be 15 characters, like 07AABCU9603R1ZX'),
], vendorController.updateProfile)
router.patch('/password', authVendor, [
    body('currentPassword').notEmpty().withMessage('Enter your current password'),
    body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters long'),
], vendorController.changePassword)
router.get('/logout', authVendor, vendorController.logout)

// Dashboard
router.get('/dashboard', authVendor, query('days').optional().isIn([ '7', '30', '90' ]).withMessage('Invalid period'), vendorController.dashboard)

// Drivers
router.get('/drivers', authVendor, vendorController.listDrivers)
router.post('/drivers', authVendor, kycUpload, [
    body('fullname.firstname').trim().isLength({ min: 3 }).withMessage('First name must be at least 3 characters long'),
    body('fullname.lastname').optional({ values: 'falsy' }).trim().isLength({ min: 3 }).withMessage('Last name must be at least 3 characters long'),
    body('email').isEmail().withMessage('Enter a valid email for the driver'),
    phoneRule(),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters long'),
    body('vehicleId').isMongoId().withMessage('Choose a vehicle for the driver'),
], vendorController.createDriver)
router.get('/drivers/:id', authVendor, validId, vendorController.getDriver)
router.patch('/drivers/:id/vehicle', authVendor, [ validId, body('vehicleId').isMongoId().withMessage('Choose a vehicle') ], vendorController.assignDriverVehicle)
router.delete('/drivers/:id', authVendor, validId, vendorController.removeDriver)

// Vehicles
router.get('/vehicles', authVendor, vendorController.listVehicles)
router.post('/vehicles', authVendor, vehicleFields, vendorController.addVehicle)
router.put('/vehicles/:vehicleId', authVendor, [ vehicleId, ...vehicleFields ], vendorController.updateVehicle)
router.delete('/vehicles/:vehicleId', authVendor, vehicleId, vendorController.deleteVehicle)

// Orders & earnings
router.get('/live', authVendor, vendorController.live)
router.get('/earnings', authVendor, [
    query('group').optional().isIn([ 'day', 'month' ]).withMessage('Group by day or month'),
    query('from').optional({ values: 'falsy' }).isDate({ format: 'YYYY-MM-DD' }).withMessage('Invalid "from" date'),
    query('to').optional({ values: 'falsy' }).isDate({ format: 'YYYY-MM-DD' }).withMessage('Invalid "to" date'),
], vendorController.earnings)
router.get('/drivers/:id/kyc/:document', authVendor, validId, vendorController.driverDocument)
router.get('/orders', authVendor, orderFilters, vendorController.listOrders)
router.get('/orders/export', authVendor, orderFilters, vendorController.exportOrders)

module.exports = router
