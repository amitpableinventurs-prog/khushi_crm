const mongoose = require('mongoose');

// Every change to a customer or driver wallet. `amount` is signed: + money in, - money out.
const walletTransactionSchema = new mongoose.Schema({
    account: { type: String, enum: [ 'user', 'captain' ], required: true },
    accountId: { type: mongoose.Schema.Types.ObjectId, required: true },
    kind: {
        type: String,
        required: true,
        enum: [
            'topup', // customer added money (Razorpay or test mode)
            'advance', // 20% advance at booking (trips over the distance limit)
            'loading', // paid after loading, up to 80% of the fare
            'delivery', // the rest plus overtime, at delivery (may push the balance below zero)
            'refund', // cancelled or refunded order
            'cancellation_fee',
            'reward', // driver milestone reward
            'adjustment', // admin credit or debit
        ],
    },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number },
    ride: { type: mongoose.Schema.Types.ObjectId, ref: 'ride' },
    milestone: { type: mongoose.Schema.Types.ObjectId, ref: 'milestone' },
    // payment id of a top-up; unique so the same payment is never credited twice
    reference: { type: String },
    note: { type: String, trim: true, maxlength: 300 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'admin' },
}, { timestamps: { createdAt: true, updatedAt: false } });

walletTransactionSchema.index({ account: 1, accountId: 1, createdAt: -1 });
walletTransactionSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });

module.exports = mongoose.model('walletTransaction', walletTransactionSchema);
