/**
 * Paid, but the app never said so (real MongoDB, fake Razorpay).
 * The phone loses signal, or Android kills the app, after the customer has paid
 * and before it reports the payment. Nothing may then be cancelled or left
 * pending: the system asks Razorpay first.
 *   - lab test: an expiring unpaid hold that Razorpay says is paid is confirmed, not cancelled
 *   - care plan: the same
 *   - Nabz Plus: a checkout left pending that Razorpay says is paid is switched on
 *   - Razorpay unreachable: nothing is cancelled this round
 *   - really unpaid, or never opened: cancelled as before
 *   - a payment only authorised is captured, so it isn't returned to the customer by itself
 */
jest.mock('../../utils/razorpayGateway', () => {
  const actual = jest.requireActual('../../utils/razorpayGateway');
  return { ...actual, isEnabled: jest.fn(), getClient: jest.fn() };
});

const mongoose = require('mongoose');
const LabOrder = require('../../models/labOrder');
const CarePlan = require('../../models/carePlan');
const Membership = require('../../models/membership');
const gateway = require('../../utils/razorpayGateway');

const RUN = Date.now();
const MIN = 60 * 1000;
const oid = () => new mongoose.Types.ObjectId();

/** Razorpay stand-in: orders are 'paid', 'authorized' (paid, not captured), 'created' (not paid). */
function fakeRazorpay(orders) {
  const captured = [];
  const f = {
    down: false,
    captured,
    orders: {
      fetch: jest.fn(async (id) => {
        if (f.down) throw new Error('Gateway down');
        const o = orders[id];
        return { id, status: o && o.state !== 'created' ? 'paid' : 'created', amount: o ? o.amount : 0 };
      }),
      fetchPayments: jest.fn(async (id) => {
        const o = orders[id];
        if (!o || o.state === 'created') return { items: [] };
        return { items: [{ id: `pay_${id}`, order_id: id, status: o.state === 'authorized' ? 'authorized' : 'captured', amount: o.amount, currency: 'INR' }] };
      })
    },
    payments: { capture: jest.fn(async (id, amount) => { captured.push({ id, amount }); return { id, status: 'captured' }; }) }
  };
  return f;
}

describe('Paid but not reported: reconcile before expiring (real MongoDB)', () => {
  let db = false;
  let rzp;
  let labs;
  let plans;
  let plus;
  const patient = oid();

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping reconcile tests: MongoDB unavailable (${error.message})`);
      return;
    }
    labs = require('../../services/labOrderService');
    plans = require('../../services/carePlanService');
    plus = require('../../services/membershipService');
  });

  afterEach(async () => {
    if (!db) return;
    await Promise.all([
      LabOrder.collection.deleteMany({ patient }),
      CarePlan.collection.deleteMany({ patient }),
      Membership.collection.deleteMany({ patient })
    ]);
  });

  afterAll(async () => { if (db) await mongoose.disconnect(); });

  const use = (orders) => {
    rzp = fakeRazorpay(orders);
    gateway.getClient.mockReturnValue(rzp);
    gateway.isEnabled.mockReturnValue(true);
  };
  const lab = async (orderId) => {
    const _id = oid();
    await LabOrder.collection.insertOne({
      _id, patient, store: oid(), items: [], mode: 'HOME', status: 'SCHEDULED', slotKeys: [], timeline: [],
      payment: { mode: 'PREPAID', status: 'PENDING', amount: 400, holdUntil: new Date(Date.now() - MIN), ...(orderId ? { orderId } : {}) }
    });
    return _id;
  };
  const plan = async (orderId) => {
    const _id = oid();
    await CarePlan.collection.insertOne({
      _id, patient, store: oid(), seriesId: `series-${_id}`, status: 'PENDING_PAYMENT', expiresAt: new Date(Date.now() + 30 * 24 * 60 * MIN),
      payment: { status: 'PENDING', amount: 1200, holdUntil: new Date(Date.now() - MIN), ...(orderId ? { orderId } : {}) }
    });
    return _id;
  };

  it('lab tests: paid ones are confirmed, unpaid and never-opened ones are cancelled', async () => {
    if (!db) return;
    use({ ord_lab_paid: { state: 'paid', amount: 40000 }, ord_lab_auth: { state: 'authorized', amount: 40000 }, ord_lab_unpaid: { state: 'created', amount: 40000 } });
    const paid = await lab('ord_lab_paid');
    const auth = await lab('ord_lab_auth');
    const unpaid = await lab('ord_lab_unpaid');
    const never = await lab(null);
    await labs.expireUnpaid(new Date());
    const get = async (id) => LabOrder.collection.findOne({ _id: id });
    expect(await get(paid)).toMatchObject({ status: 'SCHEDULED', payment: expect.objectContaining({ status: 'PAID', paymentId: 'pay_ord_lab_paid' }) });
    expect(await get(auth)).toMatchObject({ status: 'SCHEDULED', payment: expect.objectContaining({ status: 'PAID' }) });
    expect(rzp.captured).toEqual([{ id: 'pay_ord_lab_auth', amount: 40000 }]);
    expect((await get(unpaid)).status).toBe('CANCELLED');
    expect((await get(never)).status).toBe('CANCELLED');
  });

  it('lab tests: if Razorpay can’t be asked, nothing is cancelled this round', async () => {
    if (!db) return;
    use({ ord_lab_x: { state: 'paid', amount: 40000 } });
    rzp.down = true;
    const id = await lab('ord_lab_x');
    await labs.expireUnpaid(new Date());
    expect((await LabOrder.collection.findOne({ _id: id })).status).toBe('SCHEDULED');
  });

  it('care plans: a paid one is switched on, an unpaid one is cancelled', async () => {
    if (!db) return;
    use({ ord_plan_paid: { state: 'paid', amount: 120000 }, ord_plan_unpaid: { state: 'created', amount: 120000 } });
    const paid = await plan('ord_plan_paid');
    const unpaid = await plan('ord_plan_unpaid');
    await plans.expireUnpaidPlans(new Date());
    expect(await CarePlan.collection.findOne({ _id: paid })).toMatchObject({ status: 'ACTIVE', payment: expect.objectContaining({ status: 'PAID', paymentId: 'pay_ord_plan_paid' }) });
    expect((await CarePlan.collection.findOne({ _id: unpaid })).status).toBe('CANCELLED');
  });

  it('care plans: if Razorpay can’t be asked, nothing is cancelled this round', async () => {
    if (!db) return;
    use({});
    rzp.down = true;
    const id = await plan('ord_plan_x');
    await plans.expireUnpaidPlans(new Date());
    expect((await CarePlan.collection.findOne({ _id: id })).status).toBe('PENDING_PAYMENT');
  });

  it('Nabz Plus: a checkout left pending is switched on once Razorpay says it was paid', async () => {
    if (!db) return;
    use({ ord_plus_paid: { state: 'paid', amount: 9900 }, ord_plus_unpaid: { state: 'created', amount: 9900 } });
    const make = (orderId, minutesAgo) => Membership.collection.insertOne({
      _id: oid(), patient, plan: `PLUS_TEST_${RUN}`, source: 'PAID', status: 'PENDING_PAYMENT', amount: 99, days: 30,
      startsAt: new Date(), endsAt: new Date(), razorpay: { orderId }, createdAt: new Date(Date.now() - minutesAgo * MIN)
    }).then((r) => r.insertedId);
    const paid = await make('ord_plus_paid', 20);
    const recent = await make('ord_plus_paid_too_new', 2); // still in checkout: left alone
    const unpaid = await make('ord_plus_unpaid', 20);
    await plus.reconcilePending({ now: new Date() });
    const p = await Membership.collection.findOne({ _id: paid });
    expect(p.status).toBe('ACTIVE');
    expect(p.razorpay.paymentId).toBe('pay_ord_plus_paid');
    expect(new Date(p.endsAt) - new Date(p.startsAt)).toBe(30 * 24 * 60 * MIN);
    expect((await Membership.collection.findOne({ _id: recent })).status).toBe('PENDING_PAYMENT');
    expect((await Membership.collection.findOne({ _id: unpaid })).status).toBe('PENDING_PAYMENT');
    expect(rzp.orders.fetch).not.toHaveBeenCalledWith('ord_plus_paid_too_new');
  });

  it('Nabz Plus: a payment for a different amount is not taken as paying the checkout', async () => {
    if (!db) return;
    use({ ord_plus_odd: { state: 'paid', amount: 100 } });
    const { insertedId } = await Membership.collection.insertOne({
      _id: oid(), patient, plan: `PLUS_TEST_${RUN}`, source: 'PAID', status: 'PENDING_PAYMENT', amount: 99, days: 30,
      startsAt: new Date(), endsAt: new Date(), razorpay: { orderId: 'ord_plus_odd' }, createdAt: new Date(Date.now() - 20 * MIN)
    });
    await plus.reconcilePending({ now: new Date() });
    expect((await Membership.collection.findOne({ _id: insertedId })).status).toBe('PENDING_PAYMENT');
  });
});

/**
 * EC-PAY-03: when the app reports a payment, it must pay this booking, for its
 * amount, and be captured (an only-authorised payment is handed back by
 * Razorpay after a few days while we'd show it as paid).
 */
describe('Confirming a reported payment (real MongoDB, fake Razorpay)', () => {
  const crypto = require('crypto');
  let db = false;
  let labs;
  const patient = oid();
  const SECRET = 'reconcile_test_secret';
  const saved = {};
  const sign = (o, p) => crypto.createHmac('sha256', SECRET).update(`${o}|${p}`).digest('hex');

  beforeAll(async () => {
    for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_ENABLED']) saved[k] = process.env[k];
    process.env.RAZORPAY_KEY_ID = 'rzp_test_reconcile';
    process.env.RAZORPAY_KEY_SECRET = SECRET;
    delete process.env.RAZORPAY_ENABLED;
    try {
      if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping payment confirmation tests: ${error.message}`);
      return;
    }
    labs = require('../../services/labOrderService');
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (!db) return;
    await LabOrder.collection.deleteMany({ patient });
    await mongoose.disconnect();
  });

  const lab = async (orderId) => {
    const _id = oid();
    await LabOrder.collection.insertOne({
      _id, patient, store: oid(), items: [], mode: 'HOME', status: 'SCHEDULED', slotKeys: [], timeline: [],
      payment: { mode: 'PREPAID', status: 'PENDING', amount: 400, holdUntil: new Date(Date.now() + 10 * MIN), orderId }
    });
    return _id;
  };
  const payments = (byId) => {
    const captured = [];
    const client = {
      captured,
      payments: {
        fetch: jest.fn(async (id) => byId[id]),
        capture: jest.fn(async (id, amount) => { captured.push({ id, amount }); return { id, status: 'captured' }; })
      }
    };
    gateway.getClient.mockReturnValue(client);
    gateway.isEnabled.mockReturnValue(true);
    return client;
  };

  it('an only-authorised payment is captured, then the booking is marked paid', async () => {
    if (!db) return;
    const client = payments({ pay_a: { id: 'pay_a', order_id: 'ord_a', amount: 40000, currency: 'INR', status: 'authorized' } });
    const id = await lab('ord_a');
    await labs.verifyPayment(patient, id, { orderId: 'ord_a', paymentId: 'pay_a', signature: sign('ord_a', 'pay_a') });
    expect(client.captured).toEqual([{ id: 'pay_a', amount: 40000 }]);
    expect((await LabOrder.collection.findOne({ _id: id })).payment.status).toBe('PAID');
  });

  it('a payment for another order, another amount, or one that failed is refused and nothing is marked paid', async () => {
    if (!db) return;
    payments({
      pay_x: { id: 'pay_x', order_id: 'ord_other', amount: 40000, currency: 'INR', status: 'captured' },
      pay_y: { id: 'pay_y', order_id: 'ord_y', amount: 100, currency: 'INR', status: 'captured' },
      pay_z: { id: 'pay_z', order_id: 'ord_z', amount: 40000, currency: 'INR', status: 'failed' }
    });
    for (const [ord, pay] of [['ord_x', 'pay_x'], ['ord_y', 'pay_y'], ['ord_z', 'pay_z']]) {
      const id = await lab(ord);
      await expect(labs.verifyPayment(patient, id, { orderId: ord, paymentId: pay, signature: sign(ord, pay) })).rejects.toThrow(/could not be confirmed/);
      expect((await LabOrder.collection.findOne({ _id: id })).payment.status).toBe('PENDING');
    }
  });
});
