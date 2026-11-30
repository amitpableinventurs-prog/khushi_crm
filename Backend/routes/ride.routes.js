const express = require('express');
const router = express.Router();
const { body, query, param } = require('express-validator');
const rideController = require('../controllers/ride.controller');
const authMiddleware = require('../middlewares/auth.middleware');
const { VEHICLE_TYPES, VEHICLE_BY_KEY, GOODS_TYPES, MAX_HELPERS } = require('../config/vehicles');

const couponBody = body('couponCode').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }).withMessage('Coupon code is too long');


router.post('/create',
    authMiddleware.authUser,
    body('pickup').isString().isLength({ min: 3 }).withMessage('Invalid pickup address'),
    body('destination').isString().isLength({ min: 3 }).withMessage('Invalid destination address'),
    body('vehicleType').isString().isIn(VEHICLE_TYPES).withMessage('Invalid vehicle type'),
    body('goodsType').isIn(GOODS_TYPES).withMessage('Select what you are sending'),
    body('goodsWeight').optional({ values: 'falsy' }).isFloat({ gt: 0 }).withMessage('Weight must be more than 0 kg').bail()
        .custom((kg, { req }) => {
            const vehicle = VEHICLE_BY_KEY[ req.body.vehicleType ];
            if (vehicle && Number(kg) > vehicle.capacityKg) {
                throw new Error(`${vehicle.label} carries up to ${vehicle.capacityKg} kg. Choose a bigger vehicle.`);
            }
            return true;
        }),
    body('receiverName').trim().isLength({ min: 2, max: 80 }).withMessage('Receiver name is required'),
    body('receiverPhone').matches(/^\+?[\d\s-]{10,16}$/).withMessage('Receiver phone must be 10 digits, or include the country code like +91...'),
    body('helpers').optional().isInt({ min: 0, max: MAX_HELPERS }).withMessage(`Helpers must be 0 to ${MAX_HELPERS}`),
    body('notes').optional().isString().isLength({ max: 300 }).withMessage('Notes are too long'),
    couponBody,
    rideController.createRide
)

router.post('/quote',
    authMiddleware.authUser,
    body('pickup').isString().isLength({ min: 3 }).withMessage('Invalid pickup address'),
    body('destination').isString().isLength({ min: 3 }).withMessage('Invalid destination address'),
    body('vehicleType').isString().isIn(VEHICLE_TYPES).withMessage('Invalid vehicle type'),
    body('helpers').optional().isInt({ min: 0, max: MAX_HELPERS }).withMessage(`Helpers must be 0 to ${MAX_HELPERS}`),
    couponBody,
    rideController.getQuote
)

router.get('/offers',
    authMiddleware.authUser,
    rideController.listOffers
)

router.get('/get-fare',
    authMiddleware.authUser,
    query('pickup').isString().isLength({ min: 3 }).withMessage('Invalid pickup address'),
    query('destination').isString().isLength({ min: 3 }).withMessage('Invalid destination address'),
    rideController.getFare
)

router.post('/confirm',
    authMiddleware.authCaptain,
    authMiddleware.requireVerifiedCaptain,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    rideController.confirmRide
)

router.get('/start-ride',
    authMiddleware.authCaptain,
    authMiddleware.requireVerifiedCaptain,
    query('rideId').isMongoId().withMessage('Invalid ride id'),
    query('otp').isString().isLength({ min: 6, max: 6 }).withMessage('Invalid OTP'),
    rideController.startRide
)

// Trip steps after the pickup OTP: loading complete -> (customer pays) -> depart -> reached drop -> end-ride
const rideIdParam = param('id').isMongoId().withMessage('Invalid order id');
const driverStep = [ authMiddleware.authCaptain, authMiddleware.requireVerifiedCaptain, rideIdParam ];
router.post('/:id/loading-complete', ...driverStep, rideController.loadingComplete)
router.post('/:id/depart', ...driverStep, rideController.depart)
router.post('/:id/reached-drop', ...driverStep, rideController.reachedDrop)
router.post('/:id/pay', authMiddleware.authUser, rideIdParam, rideController.payLoading)

// "Unloading complete": finishes the order and takes the rest from the wallet
router.post('/end-ride',
    authMiddleware.authCaptain,
    authMiddleware.requireVerifiedCaptain,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    rideController.endRide
)

router.get('/captain-active', authMiddleware.authCaptain, rideController.getCaptainActiveRide)

router.get('/captain-stats',
    authMiddleware.authCaptain,
    authMiddleware.requireVerifiedCaptain,
    rideController.getCaptainStats
)

router.get('/pending',
    authMiddleware.authCaptain,
    authMiddleware.requireVerifiedCaptain,
    rideController.getPendingRides
)

router.post('/cancel',
    authMiddleware.authUser,
    body('rideId').isMongoId().withMessage('Invalid ride id'),
    rideController.cancelRide
)

router.get('/user-active-ride',
    authMiddleware.authUser,
    rideController.getUserActiveRide
)

// Customer's past orders (paginated) and the rating of a delivered order
router.get('/history',
    authMiddleware.authUser,
    query('page').optional().isInt({ min: 1 }).withMessage('Invalid page'),
    rideController.getUserHistory
)

router.get('/unrated',
    authMiddleware.authUser,
    rideController.getUnratedRide
)

const ratingBody = [
    body('stars').isInt({ min: 1, max: 5 }).withMessage('Choose 1 to 5 stars'),
    body('comment').optional({ values: 'falsy' }).isString().isLength({ max: 300 }).withMessage('Comment is too long'),
    body('tags').optional().isArray({ max: 10 }).withMessage('Tags must be a list'),
    body('tags.*').optional().isString().isLength({ max: 40 }),
];

router.get('/rating-tags', rideController.ratingTags)

router.post('/:id/rate',
    authMiddleware.authUser,
    param('id').isMongoId().withMessage('Invalid order id'),
    ...ratingBody,
    rideController.rateRide
)

// Driver rates the customer
router.get('/captain-unrated', authMiddleware.authCaptain, rideController.getCaptainUnratedRide)
router.post('/:id/rate-customer', authMiddleware.authCaptain, param('id').isMongoId().withMessage('Invalid order id'), ...ratingBody, rideController.rateCustomer)
router.post('/:id/skip-customer-rating', authMiddleware.authCaptain, param('id').isMongoId().withMessage('Invalid order id'), rideController.skipCustomerRating)

router.post('/:id/skip-rating',
    authMiddleware.authUser,
    param('id').isMongoId().withMessage('Invalid order id'),
    rideController.skipRating
)

// Driver's deliveries and earnings (paginated)
router.get('/captain-history',
    authMiddleware.authCaptain,
    query('page').optional().isInt({ min: 1 }).withMessage('Invalid page'),
    rideController.getCaptainHistory
)

module.exports = router;