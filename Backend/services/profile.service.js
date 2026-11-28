const { body, validationResult } = require('express-validator');

// Fields a customer or driver may change on their own profile
module.exports.profileRules = [
    body('fullname.firstname').trim().isLength({ min: 3, max: 50 }).withMessage('First name must be at least 3 characters long'),
    body('fullname.lastname').optional({ values: 'falsy' }).trim().isLength({ min: 3, max: 50 }).withMessage('Last name must be at least 3 characters long'),
    body('email').trim().isEmail().withMessage('Invalid Email'),
    body('phone').optional({ values: 'falsy' }).trim().matches(/^\+?[\d\s-]{10,16}$/).withMessage('Phone must be 10 digits, or include the country code like +91...'),
];

// Saves name, email and phone on req[key] (a user or captain document)
module.exports.updateProfile = (Model, key) => async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const { fullname, email, phone } = req.body;
    try {
        const taken = await Model.exists({ email: email.toLowerCase(), _id: { $ne: req[ key ]._id } });
        if (taken) {
            return res.status(409).json({ message: 'Another account already uses this email.' });
        }
        const update = {
            'fullname.firstname': fullname.firstname,
            email: email.toLowerCase(),
            phone: phone || undefined,
        };
        const unset = {};
        if (fullname.lastname) update[ 'fullname.lastname' ] = fullname.lastname;
        else unset[ 'fullname.lastname' ] = 1;
        if (!phone) { delete update.phone; unset.phone = 1; }

        const saved = await Model.findByIdAndUpdate(
            req[ key ]._id,
            { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
            { new: true, runValidators: true }
        );
        return res.status(200).json({ [ key ]: saved });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};
