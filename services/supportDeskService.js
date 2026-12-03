/**
 * Support Desk (admin): the ticket inbox, one view per ticket with its order
 * and the people on it, replies, and the actions support can take on a
 * medicine order: cancel, change rider, move store, refund, Nabz credit.
 *
 * Safety rules:
 *   - money given back (refund, credit, or cancelling after pickup) is counted
 *     per order; above the team member's limit (constants/adminAccess.js) the
 *     action waits for approval by someone with a high enough limit, never by
 *     the person who asked
 *   - concurrent actions can't slip past the limit: each is saved first and
 *     the order's total is counted including it
 *   - refunds never exceed what was paid and not yet refunded
 *   - every action is written to the ticket, the order timeline and the
 *     security audit log; phone numbers and photos are shown only on an
 *     audited request
 *   - medicines that left the store are never put back into stock
 */
const SupportTicket = require('../models/supportTicket');
const SupportAction = require('../models/supportAction');
const PharmacyOrder = require('../models/pharmacyOrder');
const Patient = require('../models/patient');
const User = require('../models/user');
const PharmacyVendor = require('../models/pharmacyVendor');
const Notification = require('../models/notification');
const { refundLimitFor } = require('../constants/adminAccess');
const { ValidationError, NotFoundError, ConflictError, AuthorizationError } = require('../utils/errors');
const logger = require('../utils/logger');
const securityAuditService = require('./securityAuditService');
const { maskPhone, maskName } = require('./supportService');

const { OPEN_STATUSES } = SupportTicket;
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const BEFORE_PICKUP = ['ASSIGNED', 'ACCEPTED', 'ARRIVED_AT_STORE'];
const CANCELLABLE = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'];

// Lazy: these services require a lot at load time.
const pharmacyService = () => require('./pharmacyService');
const paymentService = () => require('./pharmacyPaymentService');
const assignmentService = () => require('./pharmacyAssignmentService');
const riderService = () => require('./riderService');
const creditService = () => require('./pharmacyCreditService');
const walletService = () => require('./walletService');
const push = () => require('./pushNotificationService');

const adminId = (admin) => admin._id || admin.id;

async function audit(event, admin, targetType, targetId, metadata, req, outcome = 'success') {
  await securityAuditService.record({ event, actorId: adminId(admin), actorType: 'user', targetType, targetId, outcome, req, metadata });
}

async function notifyCustomer(patientId, title, message, data = {}) {
  try {
    await Notification.create({
      user: patientId, recipientModel: 'Patient', type: 'PHARMACY_ORDER_UPDATE', title, message, priority: 'HIGH',
      actionUrl: data.ticketId ? `/help/${data.ticketId}` : data.orderId ? `/orders/${data.orderId}` : undefined,
      actionLabel: data.ticketId ? 'Open request' : 'View order',
      channels: { inApp: true, push: true }, metadata: { type: 'SUPPORT', ...data },
      expiresAt: new Date(Date.now() + 30 * 86400000)
    });
    await push().sendToOwner({ owner: patientId, userType: 'patient', title, body: message, data: { type: 'SUPPORT', ...data } }).catch(() => undefined);
  } catch (err) {
    logger.warn('Support notification failed', { error: err.message });
  }
}

// ── Money ────────────────────────────────────────────────────────────────

/** What was paid online and can still be refunded. */
function refundableOnline(order) {
  if (order.paymentMode !== 'PREPAID' || order.paymentStatus !== 'PAID') return 0;
  const paid = Number((order.amounts && (order.amounts.originalTotal || order.amounts.total)) || 0);
  const queued = (order.refunds || []).reduce((s, r) => s + Number(r.amount || 0), 0);
  return Math.max(0, round2(paid - queued));
}

/** Money support has given back on this order (done, running or waiting for approval). */
async function givenOnOrder(orderId, { except } = {}) {
  const rows = await SupportAction.find({ order: orderId, status: { $in: SupportAction.COUNTED }, ...(except ? { _id: { $ne: except } } : {}) }).select('amount').lean();
  return round2(rows.reduce((s, r) => s + Number(r.amount || 0), 0));
}

// ── Inbox and ticket view ──────────────────────────────────────────────────

function deskRow(t, now = Date.now()) {
  return {
    _id: t._id,
    number: t.number,
    category: t.category,
    status: t.status,
    context: t.context,
    dueAt: t.dueAt,
    overdue: OPEN_STATUSES.includes(t.status) && new Date(t.dueAt).getTime() < now,
    assignee: t.assignee ? String(t.assignee) : null,
    createdAt: t.createdAt,
    lastMessageAt: (t.messages && t.messages.length) ? t.messages[t.messages.length - 1].at : t.createdAt,
    items: (t.items || []).length,
    photos: (t.photos || []).length
  };
}

/** Open tickets, most urgent (earliest deadline) first. */
async function listTickets(admin, { status = 'OPEN', mine = false, overdue = false } = {}, now = new Date()) {
  const filter = {};
  if (status === 'OPEN') filter.open = true;
  else if (SupportTicket.STATUSES.includes(status)) filter.status = status;
  if (mine) filter.assignee = adminId(admin);
  if (overdue) { filter.open = true; filter.dueAt = { $lt: now }; }
  const rows = await SupportTicket.find(filter).sort(filter.open ? { dueAt: 1 } : { updatedAt: -1 }).limit(200).lean();
  const counts = {
    open: await SupportTicket.countDocuments({ open: true }),
    overdue: await SupportTicket.countDocuments({ open: true, dueAt: { $lt: now } }),
    mine: await SupportTicket.countDocuments({ open: true, assignee: adminId(admin) })
  };
  return { tickets: rows.map((t) => deskRow(t, now.getTime())), counts };
}

function orderSummary(order) {
  return {
    _id: order._id,
    orderNumber: order.orderNumber,
    status: order.status,
    deliveryStatus: order.deliveryStatus || null,
    fulfilment: order.fulfilment,
    paymentMode: order.paymentMode,
    paymentStatus: order.paymentStatus,
    coldChain: !!order.coldChain,
    items: (order.items || []).map((i) => ({ medicine: i.medicine, name: i.name, quantity: i.quantity, lineTotal: i.lineTotal, status: i.status || 'AVAILABLE' })),
    amounts: order.amounts,
    refunds: (order.refunds || []).map((r) => ({ amount: r.amount, reason: r.reason, status: r.status, createdAt: r.createdAt, doneAt: r.doneAt })),
    timeline: (order.timeline || []).slice(-25).map((t) => ({ status: t.status, at: t.at, note: t.note })),
    eta: order.eta || null,
    milestones: order.milestones || {},
    createdAt: order.createdAt,
    refundableOnline: refundableOnline(order),
    canCancel: CANCELLABLE.includes(order.status),
    canMoveStore: ['PLACED', 'ACCEPTED'].includes(order.status),
    canChangeRider: !!order.rider && BEFORE_PICKUP.includes(order.deliveryStatus)
  };
}

/** One ticket with everything needed to solve it from one screen. */
async function ticketDetail(admin, id) {
  const t = await SupportTicket.findById(id).lean();
  if (!t) throw new NotFoundError('Ticket');
  const patient = await Patient.findById(t.patient).select('name phone').lean();
  const out = {
    ticket: {
      ...deskRow(t),
      description: t.description,
      items: t.items,
      messages: (t.messages || []).map((m) => ({ _id: m._id, from: m.from, text: m.text, internal: !!m.internal, at: m.at })),
      resolution: t.resolution || null,
      rating: t.rating || null
    },
    customer: patient ? { name: maskName(patient.name), phone: maskPhone(patient.phone) } : null,
    order: null,
    store: null,
    rider: null,
    actions: [],
    money: null
  };
  if (t.context.kind !== 'PHARMACY_ORDER') return out;
  const order = await PharmacyOrder.findById(t.context.id).lean();
  if (!order) return out;
  const [vendor, rider, actions, given] = await Promise.all([
    PharmacyVendor.findById(order.vendor).select('name contactPhone address').lean(),
    order.rider ? User.findById(order.rider).select('name phone currentLocation').lean() : null,
    SupportAction.find({ order: order._id }).sort({ createdAt: -1 }).limit(50).lean(),
    givenOnOrder(order._id)
  ]);
  const limit = refundLimitFor(admin);
  out.order = orderSummary(order);
  out.store = vendor ? { name: vendor.name, phone: maskPhone(vendor.contactPhone), area: vendor.address && (vendor.address.area || vendor.address.city) } : null;
  out.rider = rider ? {
    name: maskName(rider.name),
    phone: maskPhone(rider.phone),
    lastSeenAt: (rider.currentLocation && rider.currentLocation.updatedAt) || null,
    location: rider.currentLocation && rider.currentLocation.coordinates ? { lng: rider.currentLocation.coordinates[0], lat: rider.currentLocation.coordinates[1] } : null
  } : null;
  out.actions = actions.map((a) => ({ _id: a._id, kind: a.kind, amount: a.amount, reason: a.reason, status: a.status, requestedBy: String(a.requestedBy), decidedBy: a.decidedBy ? String(a.decidedBy) : null, result: a.result, createdAt: a.createdAt }));
  out.money = { given, myLimit: limit === Infinity ? null : limit, leftForMe: limit === Infinity ? null : Math.max(0, round2(limit - given)) };
  return out;
}

async function reply(admin, id, { text, internal = false, status } = {}, req) {
  const clean = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
  if (!clean) throw new ValidationError('Write a message');
  if (status && !['IN_PROGRESS', 'WAITING_CUSTOMER'].includes(status)) throw new ValidationError('Choose In progress or Waiting for customer');
  const now = new Date();
  const t = await SupportTicket.findById(id);
  if (!t) throw new NotFoundError('Ticket');
  if (!t.open) throw new ConflictError('This ticket is closed');
  t.messages.push({ from: 'SUPPORT', by: adminId(admin), text: clean, internal: !!internal, at: now });
  if (!internal) {
    if (!t.firstResponseAt) t.firstResponseAt = now;
    t.status = status || 'WAITING_CUSTOMER';
  } else if (t.status === 'OPEN') t.status = 'IN_PROGRESS';
  if (!t.assignee) t.assignee = adminId(admin);
  await t.save();
  if (!internal) await notifyCustomer(t.patient, `Nabz support replied (${t.number})`, clean.slice(0, 140), { ticketId: String(t._id) });
  await audit('support_ticket_reply', admin, 'support_ticket', t._id, { internal: !!internal }, req);
  return ticketDetail(admin, id);
}

async function assignToMe(admin, id) {
  const t = await SupportTicket.findOneAndUpdate({ _id: id, open: true }, { $set: { assignee: adminId(admin) } }, { returnDocument: 'after' });
  if (!t) throw new NotFoundError('Ticket');
  if (t.status === 'OPEN') await SupportTicket.updateOne({ _id: id, status: 'OPEN' }, { $set: { status: 'IN_PROGRESS' } });
  return ticketDetail(admin, id);
}

const RESOLUTION_KINDS = ['REFUND', 'WALLET_CREDIT', 'REPLACEMENT', 'CANCELLED', 'INFO', 'NO_ACTION'];

/** Resolve (with how it was solved) or close a ticket. */
async function resolve(admin, id, { kind, note, close = false } = {}, req) {
  if (!RESOLUTION_KINDS.includes(kind)) throw new ValidationError('Choose how it was solved');
  const now = new Date();
  const actions = await SupportAction.find({ ticket: id, status: 'DONE', kind: { $in: ['REFUND', 'WALLET_CREDIT', 'CANCEL'] } }).select('amount').lean();
  const amount = round2(actions.reduce((s, a) => s + a.amount, 0)) || undefined;
  const t = await SupportTicket.findOneAndUpdate(
    { _id: id, open: true },
    {
      $set: {
        status: close ? 'CLOSED' : 'RESOLVED', open: false, resolvedAt: now, ...(close ? { closedAt: now } : {}),
        resolution: { kind, amount, note: note ? String(note).slice(0, 300) : undefined, by: adminId(admin), at: now }
      },
      $push: { messages: { from: 'SYSTEM', text: 'Support marked this request as resolved.', at: now } }
    },
    { returnDocument: 'after' }
  );
  if (!t) throw new ConflictError('This ticket is already closed');
  await notifyCustomer(t.patient, `Request ${t.number} resolved`, note ? String(note).slice(0, 140) : 'Tap to see what we did and rate the help.', { ticketId: String(t._id) });
  await audit('support_ticket_resolved', admin, 'support_ticket', t._id, { kind, amount }, req);
  return ticketDetail(admin, id);
}

/** The full phone number of the customer, store or rider, to call them. Audited. */
async function reveal(admin, id, who, req) {
  const t = await SupportTicket.findById(id).lean();
  if (!t) throw new NotFoundError('Ticket');
  let phone = null;
  let name = null;
  if (who === 'customer') {
    const p = await Patient.findById(t.patient).select('name phone').lean();
    phone = p && p.phone; name = p && p.name;
  } else if (t.context.kind === 'PHARMACY_ORDER') {
    const order = await PharmacyOrder.findById(t.context.id).select('vendor rider').lean();
    if (who === 'store' && order) {
      const v = await PharmacyVendor.findById(order.vendor).select('name contactPhone').lean();
      phone = v && v.contactPhone; name = v && v.name;
    }
    if (who === 'rider' && order && order.rider) {
      const r = await User.findById(order.rider).select('name phone').lean();
      phone = r && r.phone; name = r && r.name;
    }
  }
  if (!phone) throw new NotFoundError('Phone number');
  await audit('support_number_revealed', admin, 'support_ticket', t._id, { who }, req);
  return { phone, name };
}

/** A photo the customer attached: its storage key, after an audited check. */
async function photoKey(admin, id, index, req) {
  const t = await SupportTicket.findById(id).select('photos').lean();
  const key = t && t.photos && t.photos[Number(index)];
  if (!key) throw new NotFoundError('Photo');
  await audit('support_photo_viewed', admin, 'support_ticket', id, { index: Number(index) }, req);
  return key;
}

// ── Actions on a medicine order ────────────────────────────────────────────

async function note(order, ticketId, text, now) {
  await PharmacyOrder.updateOne({ _id: order._id }, { $push: { timeline: { status: order.status, at: now, note: `Support: ${text}`.slice(0, 200) } } });
  if (ticketId) await SupportTicket.updateOne({ _id: ticketId }, { $push: { messages: { from: 'SUPPORT', text: `Action: ${text}`.slice(0, 1000), internal: true, at: now } } });
}

async function runCancel(order, action, now) {
  const { attemptsGuard, closeCurrentAttempt } = assignmentService();
  const pickedUp = order.status === 'OUT_FOR_DELIVERY' || (order.deliveryStatus && !BEFORE_PICKUP.includes(order.deliveryStatus));
  const reason = `Cancelled by Nabz support: ${action.reason}`.slice(0, 200);
  const cancelled = await PharmacyOrder.findOneAndUpdate(
    { _id: order._id, vendor: order.vendor, status: order.status, ...(order.status === 'PLACED' || order.status === 'ACCEPTED' ? attemptsGuard(order) : {}) },
    {
      $set: {
        status: 'CANCELLED', cancelledBy: 'ADMIN', cancellationReason: reason, 'milestones.cancelledAt': now,
        ...(order.status === 'PLACED' ? { assignmentAttempts: closeCurrentAttempt(order, 'CANCELLED', { now }) } : {}),
        ...(pickedUp ? { deliveryStatus: 'CANCELLED' } : {})
      },
      $unset: { acceptBy: 1 },
      $push: { timeline: { status: 'CANCELLED', at: now, note: reason } }
    },
    { new: true }
  );
  if (!cancelled) throw new ConflictError('This order just changed. Refresh and try again.');
  // Medicines that left the store (or a cold-chain box) never go back on the shelf.
  if (!pickedUp) await pharmacyService().restockOrder(cancelled, { kind: 'ADMIN', id: action.requestedBy, reason: 'Cancelled by support' });
  await creditService().settle(cancelled).catch(() => undefined);
  await paymentService().refundOrderPayment(cancelled, reason);
  await notifyCustomer(cancelled.patient, 'Order cancelled', `${cancelled.orderNumber} was cancelled by Nabz support. ${cancelled.paymentMode === 'PREPAID' ? 'Your money is on its way back.' : 'You have not been charged.'}`, { orderId: String(cancelled._id) });
  return pickedUp ? 'Cancelled after pickup (not restocked)' : 'Cancelled and restocked';
}

async function runChangeRider(order, action, now) {
  if (!order.rider || !BEFORE_PICKUP.includes(order.deliveryStatus)) throw new ConflictError('The rider has already picked it up');
  const r = await PharmacyOrder.updateOne(
    { _id: order._id, rider: order.rider, deliveryStatus: { $in: BEFORE_PICKUP } },
    { $set: { rider: null }, $unset: { deliveryStatus: 1 }, $addToSet: { riderDeclined: String(order.rider) }, $push: { timeline: { status: order.status, at: now, note: 'Rider changed by Nabz support' } } }
  );
  if (!r.modifiedCount) throw new ConflictError('This delivery just changed. Refresh and try again.');
  const next = await riderService().assign(order._id).catch(() => null);
  return next && next.riderId ? 'New rider assigned' : 'Rider removed; finding another';
}

async function runMoveStore(order, action, now) {
  if (!['PLACED', 'ACCEPTED'].includes(order.status)) throw new ConflictError('The store has started packing; it can’t be moved now');
  const doc = await PharmacyOrder.findById(order._id);
  const r = await assignmentService().moveOrCancel(doc, {
    fromStatuses: ['PLACED', 'ACCEPTED'], outcome: 'REJECTED', reasonCode: 'OTHER', note: `Moved by Nabz support: ${action.reason}`.slice(0, 200),
    actor: { kind: 'ADMIN', id: action.requestedBy }, cancelIfNone: false, now
  });
  if (r.noStore) throw new ConflictError('No other nearby store can take this order. It stays with the current store.');
  if (r.changed) throw new ConflictError('This order just changed. Refresh and try again.');
  return 'Moved to another store';
}

async function runRefund(order, action) {
  if (order.paymentMode !== 'PREPAID' || order.paymentStatus !== 'PAID') throw new ConflictError('Nothing was paid online. Give Nabz credit instead.');
  if (action.amount > refundableOnline(order)) throw new ValidationError(`At most ${refundableOnline(order)} can be refunded on this order`);
  const after = await paymentService().requestPartialRefund(order._id, action.amount, `Support: ${action.reason}`);
  const entry = after && after.refunds && after.refunds[after.refunds.length - 1];
  await notifyCustomer(order.patient, 'Refund started', `₹${action.amount} is on its way back to your account for ${order.orderNumber} (5–7 working days).`, { orderId: String(order._id) });
  return entry && entry.status === 'DONE' ? 'Refund sent' : 'Refund queued (will retry)';
}

async function runCredit(order, action) {
  await walletService().credit(order.patient, action.amount, { reason: `Support: ${action.reason}`.slice(0, 200), ref: `support:${action._id}`, by: action.requestedBy });
  await notifyCustomer(order.patient, 'Nabz credit added', `₹${action.amount} Nabz credit for ${order.orderNumber}. It is used on your next order.`, { orderId: String(order._id) });
  return 'Credit added';
}

const RUNNERS = { CANCEL: runCancel, CHANGE_RIDER: runChangeRider, MOVE_STORE: runMoveStore, REFUND: runRefund, WALLET_CREDIT: runCredit };

async function execute(action, order, now) {
  try {
    const result = await RUNNERS[action.kind](order, action, now);
    await SupportAction.updateOne({ _id: action._id }, { $set: { status: 'DONE', result } });
    await note(order, action.ticket, `${action.kind.replace('_', ' ').toLowerCase()}${action.amount ? ` ₹${action.amount}` : ''}: ${result}`, now);
    return { status: 'DONE', result };
  } catch (err) {
    await SupportAction.updateOne({ _id: action._id }, { $set: { status: 'FAILED', result: String(err.message).slice(0, 300) } });
    throw err;
  }
}

/** The rupees an action gives back, checked against the order. */
function moneyFor(kind, order, amount) {
  if (kind === 'REFUND' || kind === 'WALLET_CREDIT') {
    if (kind === 'REFUND' && (order.paymentMode !== 'PREPAID' || order.paymentStatus !== 'PAID')) {
      throw new ConflictError('Nothing was paid online. Give Nabz credit instead.');
    }
    const value = round2(amount);
    if (!(value >= 1)) throw new ValidationError('Enter an amount of at least ₹1');
    const cap = Number((order.amounts && (order.amounts.originalTotal || order.amounts.total)) || 0);
    if (value > cap) throw new ValidationError(`Can’t give back more than the order total (₹${cap})`);
    if (kind === 'REFUND' && value > refundableOnline(order)) throw new ValidationError(`At most ₹${refundableOnline(order)} can be refunded on this order`);
    return value;
  }
  // Cancelling after pickup gives the money back while the medicines are out: count it.
  if (kind === 'CANCEL' && (order.status === 'OUT_FOR_DELIVERY' || (order.deliveryStatus && !BEFORE_PICKUP.includes(order.deliveryStatus)))) {
    return refundableOnline(order);
  }
  return 0;
}

/**
 * Do something to a medicine order. Within the team member's limit it runs now;
 * above it, it waits for approval. Returns { status, result?, action }.
 */
async function act(admin, orderId, { kind, amount, reason, ticketId } = {}, req, now = new Date()) {
  if (!SupportAction.KINDS.includes(kind)) throw new ValidationError('Choose an action');
  const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
  if (why.length < 5) throw new ValidationError('Write the reason (at least 5 characters)');
  const order = await PharmacyOrder.findById(orderId).lean();
  if (!order) throw new NotFoundError('Order');
  if (kind === 'CANCEL' && !CANCELLABLE.includes(order.status)) throw new ConflictError(`An order that is ${order.status.toLowerCase()} can’t be cancelled`);
  if (ticketId) {
    const t = await SupportTicket.exists({ _id: ticketId, 'context.id': order._id });
    if (!t) throw new ValidationError('That ticket is about another order');
  }
  const money = moneyFor(kind, order, amount);
  const action = await SupportAction.create({ order: order._id, ticket: ticketId || undefined, kind, amount: money, reason: why, status: 'EXECUTING', requestedBy: adminId(admin) });

  const limit = refundLimitFor(admin);
  const total = money ? await givenOnOrder(order._id) : 0; // includes this action
  if (money && total > limit) {
    await SupportAction.updateOne({ _id: action._id }, { $set: { status: 'PENDING_APPROVAL' } });
    await audit('support_action_requested', admin, 'pharmacy_order', order._id, { kind, amount: money, actionId: String(action._id), givenOnOrder: total, limit: limit === Infinity ? null : limit }, req);
    if (ticketId) await SupportTicket.updateOne({ _id: ticketId }, { $push: { messages: { from: 'SUPPORT', by: adminId(admin), text: `Needs approval: ${kind.toLowerCase()} ₹${money}. ${why}`, internal: true, at: now } } });
    return { status: 'PENDING_APPROVAL', action: { _id: action._id, kind, amount: money } };
  }
  const done = await execute(action, order, now).catch(async (err) => {
    await audit('support_action', admin, 'pharmacy_order', order._id, { kind, amount: money, actionId: String(action._id), error: err.message }, req, 'failure');
    throw err;
  });
  await audit('support_action', admin, 'pharmacy_order', order._id, { kind, amount: money, actionId: String(action._id), result: done.result }, req);
  return { ...done, action: { _id: action._id, kind, amount: money } };
}

/** Actions waiting for approval, oldest first. */
async function pendingApprovals(admin) {
  const rows = await SupportAction.find({ status: 'PENDING_APPROVAL' }).sort({ createdAt: 1 }).limit(100).lean();
  const orders = await PharmacyOrder.find({ _id: { $in: rows.map((r) => r.order) } }).select('orderNumber').lean();
  const numbers = new Map(orders.map((o) => [String(o._id), o.orderNumber]));
  const limit = refundLimitFor(admin);
  return rows.map((r) => ({
    _id: r._id, kind: r.kind, amount: r.amount, reason: r.reason, order: r.order, orderNumber: numbers.get(String(r.order)) || null,
    ticket: r.ticket || null, requestedBy: String(r.requestedBy), createdAt: r.createdAt,
    mine: String(r.requestedBy) === String(adminId(admin)),
    canApprove: String(r.requestedBy) !== String(adminId(admin)) && limit > 0
  }));
}

/** Approve (and run) or reject a waiting action. Never your own; within your own limit. */
async function decide(admin, actionId, { approve, note: why } = {}, req, now = new Date()) {
  const pending = await SupportAction.findById(actionId).lean();
  if (!pending || pending.status !== 'PENDING_APPROVAL') throw new ConflictError('This request was already decided');
  if (String(pending.requestedBy) === String(adminId(admin))) throw new AuthorizationError('Someone else must approve your own request');
  if (approve) {
    const others = await givenOnOrder(pending.order, { except: pending._id });
    const limit = refundLimitFor(admin);
    if (others + pending.amount > limit) throw new AuthorizationError(`This needs a higher limit than yours (₹${others + pending.amount} on this order)`);
  }
  const claimed = await SupportAction.findOneAndUpdate(
    { _id: actionId, status: 'PENDING_APPROVAL' },
    { $set: { status: approve ? 'EXECUTING' : 'REJECTED', decidedBy: adminId(admin), decidedAt: now, ...(approve ? {} : { result: why ? `Rejected: ${String(why).slice(0, 280)}` : 'Rejected' }) } },
    { returnDocument: 'after' }
  ).lean();
  if (!claimed) throw new ConflictError('This request was already decided');
  await audit(approve ? 'support_action_approved' : 'support_action_rejected', admin, 'pharmacy_order', claimed.order, { actionId: String(actionId), kind: claimed.kind, amount: claimed.amount }, req);
  if (!approve) return { status: 'REJECTED' };
  const order = await PharmacyOrder.findById(claimed.order).lean();
  if (!order) throw new NotFoundError('Order');
  return execute(claimed, order, now);
}

module.exports = {
  listTickets, ticketDetail, reply, assignToMe, resolve, reveal, photoKey,
  act, pendingApprovals, decide, refundableOnline, givenOnOrder, RESOLUTION_KINDS
};
