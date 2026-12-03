/**
 * Something support did to an order from the Support Desk: cancel, change the
 * rider, move it to another store, refund, or give Nabz credit. Money actions
 * count towards the team member's per-order limit (constants/adminAccess.js
 * REFUND_TIERS); above it the action waits here as PENDING_APPROVAL until
 * someone with a high enough limit (never the same person) approves it.
 * Also written to the security audit log.
 */
const mongoose = require('mongoose');

const KINDS = Object.freeze(['CANCEL', 'CHANGE_RIDER', 'MOVE_STORE', 'REFUND', 'WALLET_CREDIT']);
const MONEY_KINDS = Object.freeze(['REFUND', 'WALLET_CREDIT', 'CANCEL']);
// Statuses that count as money given (or about to be) on the order.
const COUNTED = Object.freeze(['EXECUTING', 'PENDING_APPROVAL', 'DONE']);

const SupportActionSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'PharmacyOrder', required: true },
  ticket: { type: mongoose.Schema.Types.ObjectId, ref: 'SupportTicket' },
  kind: { type: String, enum: KINDS, required: true },
  // Rupees given back (refund, credit, or a cancellation after pickup). 0 for the rest.
  amount: { type: Number, default: 0, min: 0 },
  reason: { type: String, required: true, maxlength: 300 },
  status: { type: String, enum: ['EXECUTING', 'PENDING_APPROVAL', 'DONE', 'REJECTED', 'FAILED'], required: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedAt: Date,
  result: { type: String, maxlength: 300 }
}, { timestamps: true });

SupportActionSchema.index({ order: 1, status: 1 });
SupportActionSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.models.SupportAction || mongoose.model('SupportAction', SupportActionSchema);
Object.assign(module.exports, { KINDS, MONEY_KINDS, COUNTED });
