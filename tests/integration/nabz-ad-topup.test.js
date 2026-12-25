/**
 * Partner ad-wallet top-ups (real MongoDB, fake Razorpay).
 *   - opening a checkout records it; the app reporting the payment credits it once
 *   - an only-authorised payment is captured before it is credited
 *   - paid but never reported (app closed): the reconcile job credits it, once
 *   - unpaid: left alone for a day, then closed; Razorpay unreachable: nothing changes
 *   - someone else's checkout can't be credited to you
 */
jest.mock('../../utils/razorpayGateway', () => {
  const actual = jest.requireActual('../../utils/razorpayGateway');
  return { ...actual, isEnabled: jest.fn(), getClient: jest.fn() };
});

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../../models/user');
const AdTopup = require('../../models/adTopup');
const { AdWallet, AdWalletEntry } = require('../../models/adLedger');
const gateway = require('../../utils/razorpayGateway');

const RUN = `${Date.now()}${process.pid}`.slice(-12);
const SECRET = 'test_topup_secret_0123456789';
const MIN = 60000;

/** Razorpay stand-in: orders[id] = { amount, state: 'created' | 'authorized' | 'captured' }. */
let orderSeq = 0; // across tests: Razorpay order ids are unique
function fakeRazorpay() {
  const orders = {};
  const f = {
    down: false,
    orders: {
      create: jest.fn(async ({ amount, notes }) => { orderSeq += 1; const id = `order_top_${RUN}_${orderSeq}`; orders[id] = { amount, state: 'created', notes }; return { id, amount }; }),
      fetch: jest.fn(async (id) => {
        if (f.down) throw new Error('Gateway down');
        const o = orders[id];
        return o ? { id, amount: o.amount, status: o.state === 'created' ? 'created' : 'paid', notes: o.notes } : null;
      }),
      fetchPayments: jest.fn(async (id) => {
        const o = orders[id];
        if (!o || o.state === 'created') return { items: [] };
        return { items: [{ id: `pay_${id}`, order_id: id, status: o.state, amount: o.amount, currency: 'INR' }] };
      })
    },
    payments: {
      fetch: jest.fn(async (pid) => {
        const id = pid.replace(/^pay_/, '');
        const o = orders[id];
        return { id: pid, order_id: id, status: o ? o.state : 'failed', amount: o ? o.amount : 0, currency: 'INR' };
      }),
      capture: jest.fn(async (pid) => { const o = orders[pid.replace(/^pay_/, '')]; if (o) o.state = 'captured'; return { id: pid, status: 'captured' }; })
    },
    orderState: orders
  };
  return f;
}

describe('Ad wallet top-ups (real MongoDB)', () => {
  let db = false;
  let ads;
  let rzp;
  let partner;
  let other;
  const saved = {};

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping ad top-up tests: MongoDB unavailable (${error.message})`);
      return;
    }
    await Promise.all([AdTopup.createIndexes(), AdWalletEntry.createIndexes()]);
    for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_ENABLED']) saved[k] = process.env[k];
    process.env.RAZORPAY_KEY_ID = 'rzp_test_fake';
    process.env.RAZORPAY_KEY_SECRET = SECRET;
    delete process.env.RAZORPAY_ENABLED;
    ads = require('../../services/adService');
    [partner, other] = await User.create([
      { name: 'Store Partner', email: `adp1.${RUN}@nabz.test`, password: 'Strong@12345', phone: `75${RUN.slice(-8)}`, role: 'pharmacy_vendor', isVerified: true },
      { name: 'Other Partner', email: `adp2.${RUN}@nabz.test`, password: 'Strong@12345', phone: `76${RUN.slice(-8)}`, role: 'pharmacy_vendor', isVerified: true }
    ]);
  });

  beforeEach(() => {
    rzp = fakeRazorpay();
    gateway.isEnabled.mockReturnValue(true);
    gateway.getClient.mockReturnValue(rzp);
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (!db) return;
    const ids = [partner._id, other._id];
    await Promise.all([
      AdTopup.deleteMany({ owner: { $in: ids } }),
      AdWalletEntry.deleteMany({ owner: { $in: ids } }),
      AdWallet.deleteMany({ owner: { $in: ids } }),
      User.deleteMany({ _id: { $in: ids } })
    ]);
    await mongoose.disconnect();
  });

  const balance = async (u) => ((await AdWallet.findOne({ owner: u._id }).lean()) || { balance: 0 }).balance;
  const sign = (orderId, paymentId) => crypto.createHmac('sha256', SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  // Raw collection: Mongoose keeps createdAt read-only.
  const ageTopup = (orderId, minutes) => AdTopup.collection.updateOne({ orderId }, { $set: { createdAt: new Date(Date.now() - minutes * MIN) } });

  it('records the checkout; the app reporting it credits once, capturing an authorised payment', async () => {
    if (!db) return;
    const before = await balance(partner);
    const { orderId } = await ads.createTopupOrder(partner, 1000);
    expect(await AdTopup.findOne({ orderId }).lean()).toMatchObject({ status: 'PENDING', amount: 1000 });
    rzp.orderState[orderId].state = 'authorized';
    const paymentId = `pay_${orderId}`;
    await ads.verifyTopup(partner, { orderId, paymentId, signature: sign(orderId, paymentId) });
    expect(rzp.payments.capture).toHaveBeenCalledTimes(1);
    expect(await balance(partner)).toBe(before + 1000);
    // The app retries: no second credit.
    await ads.verifyTopup(partner, { orderId, paymentId, signature: sign(orderId, paymentId) });
    expect(await balance(partner)).toBe(before + 1000);
    expect(await AdTopup.findOne({ orderId }).lean()).toMatchObject({ status: 'PAID', paymentId });
  });

  it('credits a payment the app never reported, once', async () => {
    if (!db) return;
    const before = await balance(partner);
    const { orderId } = await ads.createTopupOrder(partner, 2500);
    rzp.orderState[orderId].state = 'captured';
    await ageTopup(orderId, 20);
    const first = await ads.reconcileTopups();
    expect(first.credited).toBe(1);
    expect(await balance(partner)).toBe(before + 2500);
    expect((await ads.reconcileTopups()).credited).toBe(0);
    expect(await balance(partner)).toBe(before + 2500);
  });

  it('leaves an unpaid checkout for a day, then closes it; waits when Razorpay is down', async () => {
    if (!db) return;
    const fresh = await ads.createTopupOrder(partner, 600);
    const stale = await ads.createTopupOrder(partner, 700);
    const paidButDown = await ads.createTopupOrder(partner, 800);
    await ageTopup(fresh.orderId, 30);
    await ageTopup(stale.orderId, 25 * 60);
    rzp.orderState[paidButDown.orderId].state = 'captured';
    await ageTopup(paidButDown.orderId, 30);
    const before = await balance(partner);
    rzp.down = true;
    await ads.reconcileTopups();
    expect(await balance(partner)).toBe(before);
    expect((await AdTopup.findOne({ orderId: paidButDown.orderId }).lean()).status).toBe('PENDING');
    rzp.down = false;
    await ads.reconcileTopups();
    expect((await AdTopup.findOne({ orderId: fresh.orderId }).lean()).status).toBe('PENDING');
    expect((await AdTopup.findOne({ orderId: stale.orderId }).lean()).status).toBe('EXPIRED');
    expect(await balance(partner)).toBe(before + 800);
  });

  it('won’t credit someone else’s checkout to you', async () => {
    if (!db) return;
    const before = await balance(partner);
    const { orderId } = await ads.createTopupOrder(other, 900);
    rzp.orderState[orderId].state = 'captured';
    const paymentId = `pay_${orderId}`;
    await expect(ads.verifyTopup(partner, { orderId, paymentId, signature: sign(orderId, paymentId) })).rejects.toThrow(/isn’t for your account/);
    expect(await balance(partner)).toBe(before);
    expect(await AdWalletEntry.countDocuments({ owner: partner._id, ref: `topup:${paymentId}` })).toBe(0);
  });
});
