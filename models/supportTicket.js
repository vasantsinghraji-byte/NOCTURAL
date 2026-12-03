/**
 * Support ticket: a customer reports a problem with an order ("Where is my
 * order", missing / wrong / damaged item, rider problem, payment or refund).
 * It gets a number the customer can quote, a deadline by category, a reply
 * thread with support, and (later) the action support took. Worked in the
 * admin Support Desk (services/supportDeskService.js).
 *
 * Health data: photos and item names are only visible to the customer and to
 * admins with the support section; nothing here goes to analytics or ads.
 */
const mongoose = require('mongoose');

const CATEGORIES = Object.freeze(['WHERE_IS_ORDER', 'MISSING_ITEM', 'WRONG_ITEM', 'DAMAGED_ITEM', 'RIDER_PROBLEM', 'PAYMENT_REFUND', 'OTHER']);
const ITEM_CATEGORIES = Object.freeze(['MISSING_ITEM', 'WRONG_ITEM', 'DAMAGED_ITEM']);
const PHOTO_REQUIRED = Object.freeze(['WRONG_ITEM', 'DAMAGED_ITEM']);
const STATUSES = Object.freeze(['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED']);
const OPEN_STATUSES = Object.freeze(['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER']);
const CONTEXT_KINDS = Object.freeze(['PHARMACY_ORDER', 'VISIT', 'PLAN', 'LAB_ORDER']);

/** First-response deadline by category (minutes). */
const SLA_MINUTES = Object.freeze({
  WHERE_IS_ORDER: 15,
  RIDER_PROBLEM: 60,
  MISSING_ITEM: 120,
  WRONG_ITEM: 120,
  DAMAGED_ITEM: 120,
  PAYMENT_REFUND: 24 * 60,
  OTHER: 24 * 60
});

const MessageSchema = new mongoose.Schema({
  from: { type: String, enum: ['CUSTOMER', 'SUPPORT', 'SYSTEM'], required: true },
  by: { type: mongoose.Schema.Types.ObjectId }, // patient or admin user
  text: { type: String, required: true, maxlength: 1000 },
  // Internal notes are for the support team only (never sent to the customer).
  internal: { type: Boolean, default: false },
  at: { type: Date, default: Date.now }
});

const SupportTicketSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true },
  patient: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true, index: true },
  context: {
    kind: { type: String, enum: CONTEXT_KINDS, required: true },
    id: { type: mongoose.Schema.Types.ObjectId, required: true },
    label: { type: String, maxlength: 60 } // e.g. the order number, for lists
  },
  category: { type: String, enum: CATEGORIES, required: true },
  // Items the problem is about (from the order; snapshot of name and quantity).
  items: [{
    _id: false,
    medicine: { type: mongoose.Schema.Types.ObjectId },
    name: { type: String, maxlength: 160 },
    quantity: { type: Number, min: 1, max: 100 }
  }],
  description: { type: String, maxlength: 1000 },
  // Storage keys under support-tickets/<patientId>/ (config/storage.js).
  photos: { type: [String], default: [] },
  status: { type: String, enum: STATUSES, default: 'OPEN', index: true },
  // true while not resolved or closed: lets the unique index allow one open ticket per order and problem.
  open: { type: Boolean, default: true },
  dueAt: { type: Date, required: true },
  firstResponseAt: Date,
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  messages: [MessageSchema],
  resolution: {
    kind: { type: String, enum: ['REFUND', 'WALLET_CREDIT', 'REPLACEMENT', 'CANCELLED', 'INFO', 'NO_ACTION'] },
    amount: { type: Number, min: 0 },
    note: { type: String, maxlength: 300 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: Date
  },
  resolvedAt: Date,
  closedAt: Date,
  // The customer's rating once resolved (1–5).
  rating: { type: Number, min: 1, max: 5 }
}, { timestamps: true });

SupportTicketSchema.index({ open: 1, dueAt: 1 });
SupportTicketSchema.index({ 'context.kind': 1, 'context.id': 1 });
// One open ticket per order and problem: a second report adds to the first.
SupportTicketSchema.index(
  { patient: 1, 'context.id': 1, category: 1 },
  { unique: true, name: 'one_open_ticket_per_problem', partialFilterExpression: { open: true } }
);

SupportTicketSchema.statics.newNumber = () => `T${Date.now().toString(36).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`;

module.exports = mongoose.models.SupportTicket || mongoose.model('SupportTicket', SupportTicketSchema);
Object.assign(module.exports, { CATEGORIES, ITEM_CATEGORIES, PHOTO_REQUIRED, STATUSES, OPEN_STATUSES, CONTEXT_KINDS, SLA_MINUTES });
