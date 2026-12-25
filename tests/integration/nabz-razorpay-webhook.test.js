/**
 * Razorpay webhook (real MongoDB, HTTP, fake Razorpay).
 *   - off until RAZORPAY_WEBHOOK_SECRET is set
 *   - a bad signature is refused and settles nothing
 *   - payment.captured settles the matching checkout (ad top-up, lab test) once,
 *     after reading the payment back from Razorpay; retries don't double it
 *   - an unpaid order or an unknown one changes nothing; other events are ignored
 *   - Razorpay unreachable → 503 so Razorpay retries
 */
jest.mock('../../utils/razorpayGateway', () => {
  const actual = jest.requireActual('../../utils/razorpayGateway');
  return { ...actual, isEnabled: jest.fn(), getClient: jest.fn() };
});

const crypto = require('crypto');
const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../../models/user');
const LabOrder = require('../../models/labOrder');
const AdTopup = require('../../models/adTopup');
const { AdWallet, AdWalletEntry } = require('../../models/adLedger');
const gateway = require('../../utils/razorpayGateway');

const RUN = `${Date.now()}${process.pid}`.slice(-12);
const SECRET = 'whsec_test_0123456789abcdef';
const URL = '/api/v1/webhooks/razorpay';

function fakeRazorpay(orders) {
  const f = {
    down: false,
    orders: {
      fetch: jest.fn(async (id) => { if (f.down) throw new Error('Gateway down'); const o = orders[id]; return o ? { id, amount: o.amount, status: o.paid ? 'paid' : 'created' } : null; }),
      fetchPayments: jest.fn(async (id) => { const o = orders[id]; return { items: o && o.paid ? [{ id: `pay_${id}`, order_id: id, status: 'captured', amount: o.amount, currency: 'INR' }] : [] }; })
    },
    payments: { capture: jest.fn(async (id) => ({ id, status: 'captured' })) }
  };
  return f;
}

describe('Razorpay webhook (real MongoDB)', () => {
  let db = false;
  let app;
  let rzp;
  let partner;
  const orders = {};
  const patient = new mongoose.Types.ObjectId();

  const event = (name, orderId) => JSON.stringify({ event: name, payload: { payment: { entity: { id: `pay_${orderId}`, order_id: orderId } } } });
  const sign = (body, secret = SECRET) => crypto.createHmac('sha256', secret).update(body).digest('hex');
  const post = (body, signature = sign(body)) => request(app).post(URL).set('Content-Type', 'application/json').set('X-Razorpay-Signature', signature).send(body);

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping webhook tests: MongoDB unavailable (${error.message})`);
      return;
    }
    await Promise.all([AdTopup.createIndexes(), AdWalletEntry.createIndexes()]);
    app = require('../../app');
    partner = await User.create({ name: 'Webhook Partner', email: `wh.${RUN}@nabz.test`, password: 'Strong@12345', phone: `77${RUN.slice(-8)}`, role: 'pharmacy_vendor', isVerified: true });
  });

  beforeEach(() => {
    rzp = fakeRazorpay(orders);
    gateway.isEnabled.mockReturnValue(true);
    gateway.getClient.mockReturnValue(rzp);
    process.env.RAZORPAY_WEBHOOK_SECRET = SECRET;
  });

  afterAll(async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!db) return;
    await Promise.all([
      AdTopup.deleteMany({ owner: partner._id }),
      AdWalletEntry.deleteMany({ owner: partner._id }),
      AdWallet.deleteMany({ owner: partner._id }),
      LabOrder.collection.deleteMany({ patient }),
      User.deleteOne({ _id: partner._id })
    ]);
    await mongoose.disconnect();
  });

  const balance = async () => ((await AdWallet.findOne({ owner: partner._id }).lean()) || { balance: 0 }).balance;

  it('is off without a secret', async () => {
    if (!db) return;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    const body = event('payment.captured', 'order_x');
    expect((await post(body)).status).toBe(404);
  });

  it('refuses a bad signature and settles nothing', async () => {
    if (!db) return;
    const orderId = `order_wh_bad_${RUN}`;
    orders[orderId] = { amount: 100000, paid: true };
    await AdTopup.create({ owner: partner._id, orderId, amount: 1000 });
    const body = event('payment.captured', orderId);
    expect((await post(body, sign(body, 'wrong_secret'))).status).toBe(401);
    expect((await post(body, '')).status).toBe(401);
    expect((await AdTopup.findOne({ orderId }).lean()).status).toBe('PENDING');
  });

  it('credits a paid ad top-up once, however often Razorpay delivers the event', async () => {
    if (!db) return;
    const orderId = `order_wh_top_${RUN}`;
    orders[orderId] = { amount: 150000, paid: true };
    await AdTopup.create({ owner: partner._id, orderId, amount: 1500 });
    const before = await balance();
    const body = event('payment.captured', orderId);
    const first = await post(body);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ kind: 'AD_TOPUP', settled: true });
    await post(body);
    await post(event('order.paid', orderId));
    expect(await balance()).toBe(before + 1500);
    expect((await AdTopup.findOne({ orderId }).lean()).status).toBe('PAID');
  });

  it('confirms a paid lab test', async () => {
    if (!db) return;
    const orderId = `order_wh_lab_${RUN}`;
    orders[orderId] = { amount: 40000, paid: true };
    const lab = await LabOrder.collection.insertOne({
      patient, store: new mongoose.Types.ObjectId(), items: [], mode: 'HOME', status: 'SCHEDULED', slotKeys: [], timeline: [],
      payment: { mode: 'PREPAID', status: 'PENDING', amount: 400, orderId, holdUntil: new Date(Date.now() + 600000) }
    });
    const res = await post(event('payment.captured', orderId));
    expect(res.body).toMatchObject({ kind: 'LAB_ORDER', settled: true });
    expect((await LabOrder.collection.findOne({ _id: lab.insertedId })).payment).toMatchObject({ status: 'PAID', paymentId: `pay_${orderId}` });
  });

  it('changes nothing for an unpaid or unknown order, ignores other events', async () => {
    if (!db) return;
    const orderId = `order_wh_unpaid_${RUN}`;
    orders[orderId] = { amount: 60000, paid: false };
    await AdTopup.create({ owner: partner._id, orderId, amount: 600 });
    expect((await post(event('payment.captured', orderId))).body).toMatchObject({ kind: 'AD_TOPUP', settled: false });
    expect((await AdTopup.findOne({ orderId }).lean()).status).toBe('PENDING');
    expect((await post(event('payment.captured', 'order_nobody'))).body).toMatchObject({ kind: null, settled: false });
    expect((await post(event('refund.processed', orderId))).body).toMatchObject({ ignored: true });
  });

  it('asks Razorpay to retry when it can’t be reached', async () => {
    if (!db) return;
    const orderId = `order_wh_down_${RUN}`;
    orders[orderId] = { amount: 70000, paid: true };
    await AdTopup.create({ owner: partner._id, orderId, amount: 700 });
    rzp.down = true;
    expect((await post(event('payment.captured', orderId))).status).toBe(503);
    expect((await AdTopup.findOne({ orderId }).lean()).status).toBe('PENDING');
  });
});
