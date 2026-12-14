/**
 * Razorpay webhook: payment confirmations that arrive even when the customer's
 * app never reports the payment (signal lost, app closed). Optional: it is off
 * until RAZORPAY_WEBHOOK_SECRET is set (Razorpay dashboard → Webhooks).
 *
 * The event is trusted only to say WHICH checkout to look at: its signature is
 * checked (HMAC-SHA256 of the raw body, constant time), then the payment is
 * read back from Razorpay and settled by the same code the reconcile jobs use
 * (right order, right amount, captured, once). A replayed or forged event can't
 * credit anything; Razorpay's retries are harmless.
 */
const crypto = require('crypto');
const gateway = require('../utils/razorpayGateway');
const logger = require('../utils/logger');

const SETTLE_EVENTS = ['payment.captured', 'payment.authorized', 'order.paid'];

const secret = () => process.env.RAZORPAY_WEBHOOK_SECRET || '';
const isEnabled = () => !!secret() && gateway.isEnabled();

function verifySignature(rawBody, signature) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !signature) return false;
  const expected = crypto.createHmac('sha256', secret()).update(rawBody).digest('hex');
  return signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

/** Settle whatever Nabz checkout holds this Razorpay order. Returns what it was and whether it is now paid. */
async function settleGatewayOrder(orderId) {
  const client = gateway.getClient();

  const PharmacyOrder = require('../models/pharmacyOrder');
  const medicine = await PharmacyOrder.findOne({ 'razorpay.orderId': orderId });
  if (medicine) {
    if (medicine.paymentStatus === 'PAID') return { kind: 'PHARMACY_ORDER', settled: true };
    return { kind: 'PHARMACY_ORDER', settled: await require('./pharmacyPaymentService').reconcileGatewayOrder(medicine) };
  }

  const LabOrder = require('../models/labOrder');
  const lab = await LabOrder.findOne({ 'payment.orderId': orderId, 'payment.status': 'PENDING' }).lean();
  if (lab) {
    const paid = await gateway.findOrderPayment(client, orderId, gateway.toPaise(lab.payment.amount));
    if (!paid) return { kind: 'LAB_ORDER', settled: false };
    await require('./labOrderService').markLabOrderPaid(lab._id, { orderId, paymentId: paid.id }).catch((err) => {
      if (err && err.code === 'PAID_TOO_LATE') return null; // refund queued by markLabOrderPaid
      throw err;
    });
    return { kind: 'LAB_ORDER', settled: true };
  }

  const CarePlan = require('../models/carePlan');
  const plan = await CarePlan.findOne({ 'payment.orderId': orderId, 'payment.status': { $ne: 'PAID' } }).lean();
  if (plan) {
    const paid = await gateway.findOrderPayment(client, orderId, gateway.toPaise(plan.payment.amount));
    if (!paid) return { kind: 'PLAN', settled: false };
    await require('./carePlanService').markPlanPaid(plan._id, { orderId, paymentId: paid.id }).catch((err) => {
      if (err && err.code === 'PAID_TOO_LATE') return null;
      throw err;
    });
    return { kind: 'PLAN', settled: true };
  }

  const Membership = require('../models/membership');
  const plus = await Membership.findOne({ 'razorpay.orderId': orderId, status: 'PENDING_PAYMENT' });
  if (plus) {
    const paid = await gateway.findOrderPayment(client, orderId, gateway.toPaise(plus.amount));
    if (!paid) return { kind: 'MEMBERSHIP', settled: false };
    await require('./membershipService').activatePaid(plus, paid.id);
    return { kind: 'MEMBERSHIP', settled: true };
  }

  const AdTopup = require('../models/adTopup');
  const topup = await AdTopup.findOne({ orderId, status: 'PENDING' }).lean();
  if (topup) {
    const paid = await gateway.findOrderPayment(client, orderId, gateway.toPaise(topup.amount));
    if (!paid) return { kind: 'AD_TOPUP', settled: false };
    await require('./adService').creditTopup(topup, paid.id);
    return { kind: 'AD_TOPUP', settled: true };
  }

  return { kind: null, settled: false };
}

/**
 * Handle one webhook delivery. Returns { status, body } for the route:
 * 404 when switched off, 401 for a bad signature, 503 when Razorpay can't be
 * asked (Razorpay retries later), 200 otherwise.
 */
async function handle(rawBody, signature) {
  if (!isEnabled()) return { status: 404, body: { success: false, message: 'Not found' } };
  if (!verifySignature(rawBody, signature)) {
    logger.logSecurity('razorpay_webhook_bad_signature', {});
    return { status: 401, body: { success: false, message: 'Invalid signature' } };
  }
  let event;
  try { event = JSON.parse(rawBody.toString('utf8')); } catch { return { status: 400, body: { success: false, message: 'Bad JSON' } }; }
  if (!SETTLE_EVENTS.includes(event.event)) return { status: 200, body: { success: true, ignored: true } };
  const payload = event.payload || {};
  const orderId = (payload.payment && payload.payment.entity && payload.payment.entity.order_id) || (payload.order && payload.order.entity && payload.order.entity.id);
  if (!orderId || typeof orderId !== 'string') return { status: 200, body: { success: true, ignored: true } };
  try {
    const r = await settleGatewayOrder(orderId);
    if (r.kind) logger.info('Razorpay webhook settled a checkout', { event: event.event, kind: r.kind, settled: r.settled });
    return { status: 200, body: { success: true, ...r } };
  } catch (err) {
    logger.warn('Razorpay webhook could not settle yet; Razorpay will retry', { event: event.event, error: err.message });
    return { status: 503, body: { success: false, message: 'Try again later' } };
  }
}

module.exports = { handle, verifySignature, settleGatewayOrder, isEnabled };
