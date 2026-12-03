/**
 * Razorpay gateway helper
 *
 * Lazily builds a Razorpay SDK client and exposes signature verification.
 * Uses the same feature flag as the B2C payment routes (routes/v1/index.js):
 * enabled only when RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET are set and
 * RAZORPAY_ENABLED !== 'false'. When disabled, callers get a 503.
 */

const crypto = require('crypto');
const logger = require('./logger');
const { ServiceError, ExternalServiceError } = require('./errors');
const { HTTP_STATUS } = require('../constants');

let client = null;

function isEnabled() {
  return !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
    && process.env.RAZORPAY_ENABLED !== 'false';
}

/** Publishable key id (safe to send to the browser checkout). */
function getPublicKeyId() {
  return isEnabled() ? process.env.RAZORPAY_KEY_ID : null;
}

function getClient() {
  if (client) return client;
  if (!isEnabled()) {
    throw new ServiceError(
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      'Online payment is not available right now. Please choose Cash on Delivery.'
    );
  }

  let Razorpay;
  try {
    Razorpay = require('razorpay');
  } catch (err) {
    logger.error('razorpay package is not installed', { error: err.message });
    throw new ExternalServiceError('Razorpay', err);
  }

  client = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
  });
  return client;
}

/**
 * The refund already sent on a payment whose notes match, if any. Used before a
 * retry, so a refund that went through (reply lost) is never paid twice. Refunds
 * Razorpay itself marked failed don't count. Throws if Razorpay can't be asked.
 */
async function findRefund(razorpay, paymentId, matches) {
  const list = await razorpay.payments.fetchMultipleRefund(paymentId, { count: 100 });
  return ((list && list.items) || []).find((r) => r && r.status !== 'failed' && matches(r.notes || {})) || null;
}

/**
 * The payment that paid a Razorpay order, or null if it wasn't paid. Used before
 * an unpaid hold is cancelled: the customer may have paid and lost the app before
 * it reported back. A payment only authorised is captured (else Razorpay hands it
 * back by itself). A payment for another amount doesn't count. Throws if Razorpay
 * can't be asked, so the caller can wait rather than cancel something paid.
 */
async function findOrderPayment(razorpay, orderId, expectedPaise) {
  const order = await razorpay.orders.fetch(orderId);
  if (!order || !['paid', 'attempted'].includes(order.status)) return null;
  const list = await razorpay.orders.fetchPayments(orderId);
  const items = ((list && list.items) || []).filter((p) => p && (p.order_id === undefined || p.order_id === orderId));
  const pay = items.find((p) => p.status === 'captured') || items.find((p) => p.status === 'authorized');
  if (!pay) return null;
  if (expectedPaise !== undefined && Number(pay.amount) !== Number(expectedPaise)) {
    logger.warn('Razorpay payment amount differs from the order; not treated as paid', { orderId, paid: pay.amount, expected: expectedPaise });
    return null;
  }
  if (pay.status === 'authorized') await razorpay.payments.capture(pay.id, pay.amount, pay.currency || 'INR');
  return pay;
}

/**
 * Before a new Razorpay order is made for a booking that already has one: a
 * second "Pay" tap must not strand the first order, because a UPI request sent
 * from it can still be approved on the customer's phone. Returns { paid } (that
 * payment, captured) when the saved order was paid meanwhile, { order } when it
 * is still open for this amount, or null when a new one is needed. Throws if
 * Razorpay can't be asked, so the saved order is never silently replaced.
 */
async function reusableOrder(razorpay, orderId, expectedPaise) {
  if (!orderId) return null;
  let order;
  try {
    order = await razorpay.orders.fetch(orderId);
  } catch (err) {
    throw new ExternalServiceError('Razorpay', err);
  }
  if (!order) return null;
  if (['paid', 'attempted'].includes(order.status)) {
    const paid = await findOrderPayment(razorpay, orderId, expectedPaise);
    if (paid) return { paid };
  }
  if (order.status !== 'paid' && Number(order.amount) === Number(expectedPaise)) return { order };
  return null;
}

/**
 * After the checkout signature checks out: re-read the payment from Razorpay and
 * make sure it pays this order, for this amount, and is captured. Accounts
 * without auto-capture leave payments only authorised, and Razorpay hands those
 * back to the customer by itself after a few days while we'd show them as paid.
 * Returns the payment; throws if it doesn't match or failed.
 */
async function confirmPayment(razorpay, { orderId, paymentId, expectedPaise }) {
  const pay = await razorpay.payments.fetch(paymentId);
  const ok = pay && pay.order_id === orderId && (pay.currency || 'INR') === 'INR'
    && (expectedPaise === undefined || Number(pay.amount) === Number(expectedPaise))
    && ['authorized', 'captured'].includes(pay.status);
  if (!ok) {
    logger.warn('Razorpay payment does not match the order', { orderId, paymentId, status: pay && pay.status });
    const { PaymentError } = require('./errors');
    throw new PaymentError('This payment could not be confirmed for this booking');
  }
  if (pay.status === 'authorized') await razorpay.payments.capture(pay.id, pay.amount, pay.currency || 'INR');
  return pay;
}

/**
 * Verify the checkout handler signature: HMAC-SHA256(order_id|payment_id, secret).
 * Constant-time comparison so the signature can't be probed byte-by-byte.
 */
function verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, signature) {
  if (!process.env.RAZORPAY_KEY_SECRET || typeof signature !== 'string') return false;
  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/** INR rupees → integer paise. */
const toPaise = (amount) => Math.round(Number(amount) * 100);

/** Test hook: drop the cached client (env changes between tests). */
function resetClient() {
  client = null;
}

module.exports = {
  confirmPayment,
  findOrderPayment,
  findRefund,
  reusableOrder,
  isEnabled,
  getPublicKeyId,
  getClient,
  verifyPaymentSignature,
  toPaise,
  resetClient
};
