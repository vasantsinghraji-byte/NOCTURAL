/**
 * "Pay" tapped twice on a lab test or care plan (real MongoDB, fake Razorpay).
 * A UPI request sent from the first Razorpay order can still be approved on the
 * phone after the customer taps Pay again, so the first order must never be
 * replaced by a new one that the payment check would then reject.
 *   - a second tap reuses the open order
 *   - the saved order was paid meanwhile: the booking is confirmed, no new order
 *   - two taps at the same moment both get the same order
 *   - Razorpay can't be asked: the saved order is kept and the tap fails
 */
jest.mock('../../utils/razorpayGateway', () => {
  const actual = jest.requireActual('../../utils/razorpayGateway');
  return { ...actual, isEnabled: jest.fn(), getClient: jest.fn() };
});

const mongoose = require('mongoose');
const LabOrder = require('../../models/labOrder');
const CarePlan = require('../../models/carePlan');
const gateway = require('../../utils/razorpayGateway');

const MIN = 60 * 1000;
const oid = () => new mongoose.Types.ObjectId();

/** Razorpay stand-in. `orders` holds each order's state: 'created', 'paid' or 'authorized'. */
function fakeRazorpay() {
  const orders = {};
  let n = 0;
  const f = {
    orders: {
      create: jest.fn(async ({ amount }) => {
        n += 1;
        const id = `order_new_${n}`;
        orders[id] = { state: 'created', amount };
        await new Promise((r) => setTimeout(r, 5)); // let concurrent taps interleave
        return { id, amount, currency: 'INR', status: 'created' };
      }),
      fetch: jest.fn(async (id) => {
        if (f.down) throw new Error('Gateway down');
        const o = orders[id];
        if (!o) return null;
        return { id, amount: o.amount, status: o.state === 'created' ? 'created' : 'paid' };
      }),
      fetchPayments: jest.fn(async (id) => {
        const o = orders[id];
        if (!o || o.state === 'created') return { items: [] };
        return { items: [{ id: `pay_${id}`, order_id: id, status: o.state === 'authorized' ? 'authorized' : 'captured', amount: o.amount, currency: 'INR' }] };
      })
    },
    payments: { capture: jest.fn(async (id) => ({ id, status: 'captured' })) },
    down: false,
    orderState: orders
  };
  return f;
}

describe('Pay tapped twice: the first Razorpay order is kept (real MongoDB)', () => {
  let db = false;
  let rzp;
  let labs;
  let plans;
  const patient = oid();
  const savedEnv = {};

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping pay-order tests: MongoDB unavailable (${error.message})`);
      return;
    }
    for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_ENABLED']) savedEnv[k] = process.env[k];
    process.env.RAZORPAY_KEY_ID = 'rzp_test_fake';
    process.env.RAZORPAY_KEY_SECRET = 'fake_secret_for_tests';
    delete process.env.RAZORPAY_ENABLED;
    labs = require('../../services/labOrderService');
    plans = require('../../services/carePlanService');
  });

  beforeEach(() => {
    rzp = fakeRazorpay();
    gateway.getClient.mockReturnValue(rzp);
    gateway.isEnabled.mockReturnValue(true);
  });

  afterEach(async () => {
    if (!db) return;
    await Promise.all([LabOrder.collection.deleteMany({ patient }), CarePlan.collection.deleteMany({ patient })]);
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (db) await mongoose.disconnect();
  });

  const lab = async () => {
    const _id = oid();
    await LabOrder.collection.insertOne({
      _id, patient, store: oid(), items: [], mode: 'HOME', status: 'SCHEDULED', slotKeys: [], timeline: [],
      payment: { mode: 'PREPAID', status: 'PENDING', amount: 400, holdUntil: new Date(Date.now() + 10 * MIN) }
    });
    return _id;
  };
  const plan = async () => {
    const _id = oid();
    await CarePlan.collection.insertOne({
      _id, patient, store: oid(), seriesId: `series-${_id}`, status: 'PENDING_PAYMENT', expiresAt: new Date(Date.now() + 30 * 24 * 60 * MIN),
      payment: { status: 'PENDING', amount: 1200, holdUntil: new Date(Date.now() + 10 * MIN) }
    });
    return _id;
  };

  const kinds = [
    ['lab test', lab, () => labs.createPaymentOrder, LabOrder, (doc) => doc.payment.status === 'PAID'],
    ['care plan', plan, () => plans.createPaymentOrder, CarePlan, (doc) => doc.status === 'ACTIVE' && doc.payment.status === 'PAID']
  ];

  describe.each(kinds)('%s', (_name, make, pay, Model, isPaid) => {
    it('a second tap reuses the open order', async () => {
      if (!db) return;
      const id = await make();
      const first = await pay()(patient, id);
      const second = await pay()(patient, id);
      expect(second.orderId).toBe(first.orderId);
      expect(rzp.orders.create).toHaveBeenCalledTimes(1);
      expect((await Model.collection.findOne({ _id: id })).payment.orderId).toBe(first.orderId);
    });

    it('the saved order was paid meanwhile: the booking is confirmed and no new order is made', async () => {
      if (!db) return;
      const id = await make();
      const first = await pay()(patient, id);
      rzp.orderState[first.orderId].state = 'authorized'; // UPI approved, app never reported it
      await expect(pay()(patient, id)).rejects.toMatchObject({ code: 'NOT_PAYABLE' });
      expect(rzp.orders.create).toHaveBeenCalledTimes(1);
      expect(rzp.payments.capture).toHaveBeenCalledWith(`pay_${first.orderId}`, expect.any(Number), 'INR');
      const doc = await Model.collection.findOne({ _id: id });
      expect(isPaid(doc)).toBe(true);
      expect(doc.payment).toMatchObject({ orderId: first.orderId, paymentId: `pay_${first.orderId}` });
    });

    it('two taps at the same moment both get the order that was saved', async () => {
      if (!db) return;
      const id = await make();
      const [a, b] = await Promise.all([pay()(patient, id), pay()(patient, id)]);
      const saved = (await Model.collection.findOne({ _id: id })).payment.orderId;
      expect(a.orderId).toBe(saved);
      expect(b.orderId).toBe(saved);
    });

    it('Razorpay can’t be asked: the saved order is kept and the tap fails', async () => {
      if (!db) return;
      const id = await make();
      const first = await pay()(patient, id);
      rzp.down = true;
      await expect(pay()(patient, id)).rejects.toThrow();
      expect(rzp.orders.create).toHaveBeenCalledTimes(1);
      expect((await Model.collection.findOne({ _id: id })).payment.orderId).toBe(first.orderId);
    });
  });
});
