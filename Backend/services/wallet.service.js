// Customer and driver wallets. The balance lives on the account (`wallet.balance`) and every change
// is also written to walletTransaction, so the wallet screen can show a full statement.
//
// A customer balance can go below zero only through `debit(..., { allowNegative: true })`, which is
// used for the delivery payment: a customer who doesn't pay at delivery still owes it, and the next
// top-up clears those dues first.
const userModel = require('../models/user.model');
const captainModel = require('../models/captain.model');
const walletTransactionModel = require('../models/walletTransaction.model');

const MODELS = { user: userModel, captain: captainModel };
const httpError = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const round = (value) => Math.round(Number(value) || 0);

async function balanceOf(account, accountId) {
    const doc = await MODELS[ account ].findById(accountId).select('wallet').lean();
    return doc?.wallet?.balance || 0;
}

/**
 * Adds money. With a `reference` (payment id) the same payment is credited only once:
 * a second call returns { duplicate: true } without changing the balance.
 */
async function credit({ account, accountId, amount, kind, ride, milestone, reference, note, createdBy }) {
    const value = round(amount);
    if (value <= 0) throw httpError('Amount must be more than zero');

    let txn;
    try {
        // the transaction first: its unique reference is what stops a double credit
        txn = await walletTransactionModel.create({ account, accountId, kind, amount: value, ride, milestone, reference, note, createdBy });
    } catch (err) {
        if (err.code === 11000) return { duplicate: true, balance: await balanceOf(account, accountId) };
        throw err;
    }
    const doc = await MODELS[ account ].findByIdAndUpdate(accountId, { $inc: { 'wallet.balance': value } }, { new: true }).select('wallet');
    if (!doc) {
        await walletTransactionModel.deleteOne({ _id: txn._id });
        throw httpError('Account not found', 404);
    }
    txn.balanceAfter = doc.wallet.balance;
    await txn.save();
    return { balance: doc.wallet.balance, transaction: txn };
}

/**
 * Takes money out. Without `allowNegative` it fails with status 402 and `shortfall` when the
 * balance is too low; with it the balance may go below zero (unpaid dues).
 */
async function debit({ account, accountId, amount, kind, ride, note, createdBy, allowNegative = false }) {
    const value = round(amount);
    if (value <= 0) return { balance: await balanceOf(account, accountId), skipped: true };

    const filter = { _id: accountId };
    if (!allowNegative) filter[ 'wallet.balance' ] = { $gte: value };
    const doc = await MODELS[ account ].findOneAndUpdate(filter, { $inc: { 'wallet.balance': -value } }, { new: true }).select('wallet');
    if (!doc) {
        const balance = await balanceOf(account, accountId);
        throw httpError(`Not enough money in the wallet. Add ₹${value - Math.max(0, balance)} to continue.`, 402, {
            code: 'WALLET_LOW', shortfall: value - Math.max(0, balance), balance, needed: value,
        });
    }
    const txn = await walletTransactionModel.create({
        account, accountId, kind, amount: -value, balanceAfter: doc.wallet.balance, ride, note, createdBy,
    });
    return { balance: doc.wallet.balance, transaction: txn };
}

// Balance plus the latest transactions (newest first)
async function statement(account, accountId, { page = 1, limit = 20 } = {}) {
    const current = Math.max(1, Number(page) || 1);
    const filter = { account, accountId };
    const [ balance, items, total ] = await Promise.all([
        balanceOf(account, accountId),
        walletTransactionModel.find(filter).sort({ createdAt: -1, _id: -1 })
            .skip((current - 1) * limit).limit(limit)
            .populate('ride', 'pickup destination status fare createdAt')
            .populate('milestone', 'title distanceKm')
            .lean(),
        walletTransactionModel.countDocuments(filter),
    ]);
    // for a negative balance: the delivery that caused it
    let duesFrom = null;
    if (balance < 0) {
        duesFrom = await walletTransactionModel.findOne({ ...filter, kind: 'delivery' }).sort({ createdAt: -1 })
            .populate('ride', 'pickup destination fare completedAt').lean();
    }
    return { balance, dues: balance < 0 ? -balance : 0, duesFrom, items, total, page: current, pages: Math.max(1, Math.ceil(total / limit)) };
}

module.exports = { credit, debit, statement, balanceOf };
