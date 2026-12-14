/**
 * Help on an order, customer side: report a problem, follow the ticket, reply,
 * rate the answer. The admin side (inbox, actions) is services/supportDeskService.js.
 *
 * Rules:
 *   - only the customer's own order, visit, plan or lab order
 *   - item problems name items from that order, never more than were ordered
 *   - wrong or damaged items need a photo (the customer's own uploads only)
 *   - one open ticket per order and problem: reporting again adds to it
 */
const SupportTicket = require('../models/supportTicket');
const PharmacyOrder = require('../models/pharmacyOrder');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');
const logger = require('../utils/logger');

const { CATEGORIES, ITEM_CATEGORIES, PHOTO_REQUIRED, OPEN_STATUSES, SLA_MINUTES } = SupportTicket;
const MAX_OPEN_PER_CUSTOMER = 10;
const MAX_PHOTOS = 4;
// Problems that only make sense for a medicine delivery.
const DELIVERY_ONLY = ['WHERE_IS_ORDER', 'MISSING_ITEM', 'WRONG_ITEM', 'DAMAGED_ITEM', 'RIDER_PROBLEM'];

const OWNER_MODELS = {
  PHARMACY_ORDER: () => PharmacyOrder,
  VISIT: () => require('../models/nurseBooking'),
  PLAN: () => require('../models/carePlan'),
  LAB_ORDER: () => require('../models/labOrder')
};

/** Keys are support-tickets/<patientId>/... (config/storage.js); no traversal. */
function isOwnTicketPhoto(key, patientId) {
  if (typeof key !== 'string' || key.length > 512) return false;
  const k = key.replace(/\\/g, '/');
  return !k.split('/').includes('..') && k.startsWith(`support-tickets/${patientId}/`);
}

/** The customer's own order / visit / plan / lab order, or NotFound (never says whose it is). */
async function ownContext(patientId, { kind, id }) {
  const model = OWNER_MODELS[kind];
  if (!model) throw new ValidationError('Choose what the problem is about');
  const doc = await model().findOne({ _id: id, patient: patientId }).lean();
  if (!doc) throw new NotFoundError('Order');
  return doc;
}

/** The items a problem is about: from the order, merged by medicine, capped at what was ordered. */
function pickItems(order, wanted) {
  if (!Array.isArray(wanted) || !wanted.length) throw new ValidationError('Choose the items with the problem');
  const ordered = new Map();
  for (const it of order.items || []) {
    const id = String(it.medicine);
    const prev = ordered.get(id);
    ordered.set(id, { name: it.name, quantity: (prev ? prev.quantity : 0) + Number(it.quantity || 0) });
  }
  const out = new Map();
  for (const w of wanted.slice(0, 50)) {
    const id = String(w && w.medicine);
    const line = ordered.get(id);
    if (!line) throw new ValidationError('That item isn’t in this order');
    const qty = Math.trunc(Number(w.quantity) || 1);
    if (qty < 1) throw new ValidationError('Quantity must be at least 1');
    const total = (out.get(id) ? out.get(id).quantity : 0) + qty;
    if (total > line.quantity) throw new ValidationError(`Only ${line.quantity} of ${line.name} were ordered`);
    out.set(id, { medicine: id, name: line.name, quantity: total });
  }
  return [...out.values()];
}

const labelFor = (kind, doc) => (kind === 'PHARMACY_ORDER' ? doc.orderNumber : undefined) || `${kind.replace('_', ' ').toLowerCase()} ${String(doc._id).slice(-6)}`;

/** What the customer sees (internal notes and admin names left out). */
function publicView(t) {
  return {
    _id: t._id,
    number: t.number,
    category: t.category,
    status: t.status,
    context: { kind: t.context.kind, id: t.context.id, label: t.context.label },
    items: (t.items || []).map((i) => ({ medicine: i.medicine, name: i.name, quantity: i.quantity })),
    description: t.description,
    photos: (t.photos || []).length,
    dueAt: t.dueAt,
    createdAt: t.createdAt,
    resolvedAt: t.resolvedAt,
    resolution: t.resolution && t.resolution.kind ? { kind: t.resolution.kind, amount: t.resolution.amount, note: t.resolution.note } : null,
    rating: t.rating || null,
    messages: (t.messages || []).filter((m) => !m.internal).map((m) => ({ from: m.from, text: m.text, at: m.at }))
  };
}

/** Report a problem. A second report of the same problem on the same order adds to the open ticket. */
async function create(patientId, { context, category, items, description, photos } = {}, now = new Date()) {
  if (!CATEGORIES.includes(category)) throw new ValidationError('Choose what went wrong');
  if (!context || !context.kind || !context.id) throw new ValidationError('Choose the order');
  if (DELIVERY_ONLY.includes(category) && context.kind !== 'PHARMACY_ORDER') throw new ValidationError('This problem is for medicine orders');
  const doc = await ownContext(patientId, context);

  const text = typeof description === 'string' ? description.trim().slice(0, 1000) : '';
  if (category === 'OTHER' && text.length < 10) throw new ValidationError('Tell us what happened (at least 10 characters)');
  const keys = Array.isArray(photos) ? [...new Set(photos)] : [];
  if (keys.length > MAX_PHOTOS) throw new ValidationError(`Up to ${MAX_PHOTOS} photos`);
  if (keys.some((k) => !isOwnTicketPhoto(k, patientId))) throw new ValidationError('Upload the photos from this account first');
  if (PHOTO_REQUIRED.includes(category) && !keys.length) throw new ValidationError('Add a photo of the item and its label');
  const picked = ITEM_CATEGORIES.includes(category) ? pickItems(doc, items) : [];
  if (ITEM_CATEGORIES.includes(category) && !['DELIVERED', 'OUT_FOR_DELIVERY'].includes(doc.status)) {
    throw new ValidationError('You can report items once the order has reached you');
  }

  const existing = await SupportTicket.findOne({ patient: patientId, 'context.id': context.id, category, open: true });
  if (existing) return { ticket: publicView(await addToExisting(existing, patientId, { text, keys, picked })), existing: true };

  const openCount = await SupportTicket.countDocuments({ patient: patientId, open: true });
  if (openCount >= MAX_OPEN_PER_CUSTOMER) throw new ConflictError('You have many open requests. We’ll answer those first.');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const t = await SupportTicket.create({
        number: SupportTicket.newNumber(),
        patient: patientId,
        context: { kind: context.kind, id: context.id, label: labelFor(context.kind, doc) },
        category,
        items: picked,
        description: text || undefined,
        photos: keys,
        dueAt: new Date(now.getTime() + SLA_MINUTES[category] * 60000),
        messages: [{ from: 'SYSTEM', text: 'We’ve got your request. Our support team will reply here.', at: now }]
      });
      logger.info('Support ticket opened', { ticketId: String(t._id), category, kind: context.kind });
      return { ticket: publicView(t), existing: false };
    } catch (err) {
      if (err && err.code === 11000 && /one_open_ticket_per_problem/.test(err.message)) {
        // Two taps at once: the first one won; add to it.
        const again = await SupportTicket.findOne({ patient: patientId, 'context.id': context.id, category, open: true });
        if (again) return { ticket: publicView(await addToExisting(again, patientId, { text, keys, picked })), existing: true };
      }
      if (!(err && err.code === 11000 && /number/.test(err.message))) throw err; // number clash: try a new one
    }
  }
  throw new ConflictError('Could not open the request. Try again.');
}

async function addToExisting(ticket, patientId, { text, keys, picked }) {
  const update = { $push: {} };
  if (text) update.$push.messages = { from: 'CUSTOMER', by: patientId, text };
  const newPhotos = keys.filter((k) => !(ticket.photos || []).includes(k));
  if (newPhotos.length) update.$push.photos = { $each: newPhotos.slice(0, Math.max(0, MAX_PHOTOS - (ticket.photos || []).length)) };
  if (picked.length) update.$set = { items: picked };
  if (!Object.keys(update.$push).length) delete update.$push;
  if (!Object.keys(update).length) return ticket;
  return SupportTicket.findByIdAndUpdate(ticket._id, update, { returnDocument: 'after' });
}

async function listMine(patientId, { contextId } = {}) {
  const filter = { patient: patientId, ...(contextId ? { 'context.id': contextId } : {}) };
  const rows = await SupportTicket.find(filter).sort({ createdAt: -1 }).limit(50).lean();
  return rows.map(publicView);
}

async function getMine(patientId, id) {
  const t = await SupportTicket.findOne({ _id: id, patient: patientId }).lean();
  if (!t) throw new NotFoundError('Request');
  return publicView(t);
}

/** The customer writes on their ticket; a ticket waiting for them goes back to support. */
async function reply(patientId, id, text) {
  const clean = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
  if (!clean) throw new ValidationError('Write a message');
  const t = await SupportTicket.findOne({ _id: id, patient: patientId }).lean();
  if (!t) throw new NotFoundError('Request');
  if (!OPEN_STATUSES.includes(t.status)) throw new ConflictError('This request is closed. Open a new one if you still need help.');
  const updated = await SupportTicket.findOneAndUpdate(
    { _id: id, patient: patientId, open: true },
    { $push: { messages: { from: 'CUSTOMER', by: patientId, text: clean } }, ...(t.status === 'WAITING_CUSTOMER' ? { $set: { status: 'IN_PROGRESS' } } : {}) },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) throw new ConflictError('This request just changed. Refresh.');
  return publicView(updated);
}

/** The customer is done: close it, optionally with a rating of the answer. */
async function closeMine(patientId, id, { rating } = {}) {
  const r = rating === undefined || rating === null ? undefined : Math.trunc(Number(rating));
  if (r !== undefined && !(r >= 1 && r <= 5)) throw new ValidationError('Rate from 1 to 5');
  const now = new Date();
  const t = await SupportTicket.findOneAndUpdate(
    { _id: id, patient: patientId },
    { $set: { status: 'CLOSED', open: false, closedAt: now, ...(r ? { rating: r } : {}) } },
    { returnDocument: 'after' }
  ).lean();
  if (!t) throw new NotFoundError('Request');
  return publicView(t);
}

module.exports = { create, listMine, getMine, reply, closeMine, publicView, isOwnTicketPhoto, pickItems, MAX_PHOTOS };
