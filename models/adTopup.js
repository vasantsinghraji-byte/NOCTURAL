/**
 * A partner's ad-wallet top-up checkout (Razorpay order). Saved when the
 * checkout opens so a payment the app never reported (signal lost, Android
 * closed the app) is still found and credited by services/adService.js
 * reconcileTopups. Credit itself is once per payment (AdWalletEntry ref).
 */
const mongoose = require('mongoose');

const AdTopupSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  orderId: { type: String, required: true, unique: true }, // Razorpay order id
  amount: { type: Number, required: true, min: 0 }, // rupees
  status: { type: String, enum: ['PENDING', 'PAID', 'EXPIRED'], default: 'PENDING' },
  paymentId: String,
  paidAt: Date
}, { timestamps: true });

AdTopupSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.models.AdTopup || mongoose.model('AdTopup', AdTopupSchema);
