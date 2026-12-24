/**
 * Live order board (admin Support Desk): what needs a person right now.
 * Each alarm names the order, how long it has been stuck, and how bad it is.
 *
 *   STORE_NOT_ACCEPTING  placed, store hasn't accepted for STORE_ACCEPT_MIN
 *   NO_RIDER             packed or ready, no rider for NO_RIDER_MIN
 *   RIDER_STOPPED        rider on the job, location not updated for RIDER_STALE_MIN
 *   LATE                 past the time promised at checkout, not delivered
 *   REFUND_STUCK         refund still not done REFUND_STUCK_MIN after it started
 *   TICKET_OVERDUE       help request past its reply deadline
 *   VISIT_STUCK          home visit still confirmed / on the way / in progress
 *                        a day and a half after its date (never closed)
 *
 * Read-only: it computes the list on each call (a handful of indexed queries).
 */
const PharmacyOrder = require('../models/pharmacyOrder');
const SupportTicket = require('../models/supportTicket');
const User = require('../models/user');
const NurseBooking = require('../models/nurseBooking');
const VISIT_OPEN = ['ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'IN_PROGRESS'];
const VISIT_STUCK_HOURS = 36;

const LIMITS = Object.freeze({ STORE_ACCEPT_MIN: 5, NO_RIDER_MIN: 10, RIDER_STALE_MIN: 5, REFUND_STUCK_MIN: 30 });
const RIDER_ON_JOB = ['ACCEPTED', 'ARRIVED_AT_STORE', 'PICKED_UP', 'ARRIVED_AT_CUSTOMER'];
const MIN = 60000;

const minutesSince = (date, now) => Math.max(0, Math.floor((now - new Date(date).getTime()) / MIN));
const row = (kind, severity, order, since, now, detail) => ({
  kind,
  severity,
  orderId: order ? String(order._id) : null,
  orderNumber: order ? order.orderNumber : null,
  minutes: minutesSince(since, now),
  since,
  detail
});

/** Severity grows the longer it waits: amber at the limit, red at twice it. */
const sev = (minutes, limit) => (minutes >= limit * 2 ? 'RED' : 'AMBER');

async function alarms(now = new Date()) {
  const t = now.getTime();
  const out = [];

  const [placed, unassigned, withRider, late, refundFull, refundPartial, overdue, stuckVisits] = await Promise.all([
    PharmacyOrder.find({ status: 'PLACED', 'milestones.placedAt': { $lte: new Date(t - LIMITS.STORE_ACCEPT_MIN * MIN) } })
      .select('orderNumber milestones.placedAt paymentMode paymentStatus').limit(100).lean(),
    PharmacyOrder.find({
      status: { $in: ['PREPARING', 'READY_FOR_PICKUP'] }, fulfilment: 'DELIVERY', rider: null,
      'milestones.acceptedAt': { $lte: new Date(t - LIMITS.NO_RIDER_MIN * MIN) }
    }).select('orderNumber status milestones.acceptedAt milestones.readyAt coldChain').limit(100).lean(),
    PharmacyOrder.find({ rider: { $ne: null }, deliveryStatus: { $in: RIDER_ON_JOB }, status: { $nin: ['DELIVERED', 'CANCELLED', 'REJECTED'] } })
      .select('orderNumber rider deliveryStatus milestones.riderAssignedAt').limit(200).lean(),
    PharmacyOrder.find({ status: { $nin: ['DELIVERED', 'CANCELLED', 'REJECTED'] }, 'eta.promisedAt': { $lte: now } })
      .select('orderNumber status eta.promisedAt').limit(100).lean(),
    PharmacyOrder.find({ paymentStatus: 'REFUND_PENDING', updatedAt: { $lte: new Date(t - LIMITS.REFUND_STUCK_MIN * MIN) } })
      .select('orderNumber updatedAt razorpay.refundError razorpay.refundAttempts').limit(100).lean(),
    PharmacyOrder.find({ refunds: { $elemMatch: { status: { $in: ['PENDING', 'FAILED'] }, createdAt: { $lte: new Date(t - LIMITS.REFUND_STUCK_MIN * MIN) } } } })
      .select('orderNumber refunds').limit(100).lean(),
    SupportTicket.find({ open: true, dueAt: { $lt: now } }).select('number category dueAt context').sort({ dueAt: 1 }).limit(100).lean(),
    NurseBooking.find({ status: { $in: VISIT_OPEN }, scheduledDate: { $lt: new Date(t - VISIT_STUCK_HOURS * 3600000) } })
      .select('serviceType status scheduledDate scheduledTime').sort({ scheduledDate: 1 }).limit(100).lean()
  ]);

  for (const o of placed) {
    const m = minutesSince(o.milestones.placedAt, t);
    out.push(row('STORE_NOT_ACCEPTING', sev(m, LIMITS.STORE_ACCEPT_MIN), o, o.milestones.placedAt, t, 'The pharmacy hasn’t accepted yet'));
  }
  for (const o of unassigned) {
    const since = o.milestones.readyAt || o.milestones.acceptedAt;
    const m = minutesSince(since, t);
    out.push(row('NO_RIDER', o.coldChain ? 'RED' : sev(m, LIMITS.NO_RIDER_MIN), o, since, t, o.coldChain ? 'No rider for a cold-chain order' : 'No rider assigned'));
  }

  if (withRider.length) {
    const riders = await User.find({ _id: { $in: withRider.map((o) => o.rider) } }).select('currentLocation.updatedAt isOnline').lean();
    const seen = new Map(riders.map((r) => [String(r._id), r.currentLocation && r.currentLocation.updatedAt]));
    for (const o of withRider) {
      const last = seen.get(String(o.rider)) || (o.milestones && o.milestones.riderAssignedAt);
      if (!last) continue;
      const m = minutesSince(last, t);
      if (m >= LIMITS.RIDER_STALE_MIN) {
        out.push(row('RIDER_STOPPED', sev(m, LIMITS.RIDER_STALE_MIN), o, last, t, `Rider location not updated (${o.deliveryStatus.toLowerCase().replace(/_/g, ' ')})`));
      }
    }
  }

  for (const o of late) {
    const m = minutesSince(o.eta.promisedAt, t);
    out.push(row('LATE', m >= 15 ? 'RED' : 'AMBER', o, o.eta.promisedAt, t, `Past the promised time (${o.status.toLowerCase().replace(/_/g, ' ')})`));
  }

  for (const o of refundFull) {
    out.push(row('REFUND_STUCK', 'RED', o, o.updatedAt, t, o.razorpay && o.razorpay.refundError ? `Full refund failing: ${String(o.razorpay.refundError).slice(0, 80)}` : 'Full refund not finished'));
  }
  for (const o of refundPartial) {
    const stuck = (o.refunds || []).filter((r) => ['PENDING', 'FAILED'].includes(r.status) && new Date(r.createdAt).getTime() <= t - LIMITS.REFUND_STUCK_MIN * MIN);
    const first = stuck.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))[0];
    if (first) out.push(row('REFUND_STUCK', 'RED', o, first.createdAt, t, `Partial refund ₹${first.amount} ${first.status === 'FAILED' ? 'failing' : 'not finished'}`));
  }

  for (const tk of overdue) {
    out.push({
      kind: 'TICKET_OVERDUE',
      severity: minutesSince(tk.dueAt, t) >= 30 ? 'RED' : 'AMBER',
      orderId: tk.context && tk.context.kind === 'PHARMACY_ORDER' ? String(tk.context.id) : null,
      orderNumber: tk.context && tk.context.label,
      ticketId: String(tk._id),
      ticketNumber: tk.number,
      minutes: minutesSince(tk.dueAt, t),
      since: tk.dueAt,
      detail: `Help request ${tk.number} past its reply deadline`
    });
  }

  for (const v of stuckVisits) {
    const m = minutesSince(v.scheduledDate, t);
    out.push({
      kind: 'VISIT_STUCK',
      severity: m >= 3 * 24 * 60 ? 'RED' : 'AMBER',
      orderId: null,
      orderNumber: null,
      visitId: String(v._id),
      minutes: m,
      since: v.scheduledDate,
      detail: `${String(v.serviceType || 'Visit').replace(/_/g, ' ').toLowerCase()} on ${new Date(v.scheduledDate).toISOString().slice(0, 10)} still ${v.status.toLowerCase().replace('_', ' ')}: ${
        v.status === 'IN_PROGRESS'
          ? 'close it as done or cancelled (started visits are never closed automatically)'
          : `closes automatically as a no-show on ${new Date(new Date(v.scheduledDate).getTime() + 3 * 86400000).toISOString().slice(0, 10)} unless you close it first`
      }`
    });
  }

  out.sort((a, b) => (a.severity === b.severity ? b.minutes - a.minutes : a.severity === 'RED' ? -1 : 1));
  const counts = out.reduce((c, a) => ({ ...c, [a.kind]: (c[a.kind] || 0) + 1 }), {});
  return { alarms: out, counts, limits: LIMITS, at: now };
}

module.exports = { alarms, LIMITS };
