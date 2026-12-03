/**
 * Edge cases a busy quick-commerce pharmacy meets (real MongoDB):
 *   1. an online payment holds the stock for its 15 minutes, then gives it back
 *   2. a code with one use left, claimed by many customers at once: used once
 *   3. the same Nabz credit spent by several orders at once: never more than the balance
 *   4. one medicine sent as many separate lines can't get past the per-order limit
 *   5. the store accepts while the customer cancels: one outcome, stock right
 */
jest.mock('../../utils/razorpayGateway', () => {
  const actual = jest.requireActual('../../utils/razorpayGateway');
  return { ...actual, isEnabled: jest.fn(() => true), getClient: jest.fn() };
});

const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../../models/user');
const Patient = require('../../models/patient');
const Medicine = require('../../models/medicine');
const PharmacyVendor = require('../../models/pharmacyVendor');
const VendorInventory = require('../../models/vendorInventory');
const PharmacyOrder = require('../../models/pharmacyOrder');
const InventoryMovement = require('../../models/inventoryMovement');
const Notification = require('../../models/notification');
const Coupon = require('../../models/coupon');
const CouponRedemption = require('../../models/couponRedemption');
const WalletAccount = require('../../models/walletAccount');
const WalletEntry = require('../../models/walletEntry');

const RUN = Date.now();
const PASSWORD = 'Strong@12345';
const MOBILE = { 'X-Nocturnal-Mobile': 'expo' };
const STORE = { lat: 26.9124, lng: 75.7873 };
const ADDRESS = { line1: 'Tonk Road', city: 'Jaipur', pincode: '302015' };
const MIN = 60 * 1000;

describe('Edge scenarios (real MongoDB)', () => {
  let app;
  let pharmacy;
  let payments;
  let wallet;
  let db = false;
  let vendor;
  let vendorUser;
  const patients = [];
  const meds = {};
  const tokens = {};
  const auth = (t) => ({ ...MOBILE, Authorization: `Bearer ${t}` });

  const stockOf = async (med) => (await VendorInventory.findOne({ vendor: vendor._id, medicine: med._id }).lean()).stockQty;
  const setStock = (med, qty) => VendorInventory.updateOne({ vendor: vendor._id, medicine: med._id }, { $set: { stockQty: qty } });
  const order = (patient, items, extra = {}) => pharmacy.createOrder(patient._id, {
    vendorId: String(vendor._id), items: items.map(([m, q]) => ({ medicineId: String(m._id), quantity: q })), paymentMode: 'COD', deliveryAddress: ADDRESS, ...extra
  });

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping edge scenarios: MongoDB unavailable (${error.message})`);
      return;
    }
    for (const M of [PharmacyVendor, VendorInventory, PharmacyOrder, Patient, User, Coupon, CouponRedemption, WalletEntry, WalletAccount]) await M.createIndexes();
    app = require('../../app');
    pharmacy = require('../../services/pharmacyService');
    payments = require('../../services/pharmacyPaymentService');
    wallet = require('../../services/walletService');
    vendor = await PharmacyVendor.create({
      name: `Edge Store ${RUN}`, slug: `edge-store-${RUN}`, location: { type: 'Point', coordinates: [STORE.lng, STORE.lat] },
      serviceRadiusKm: 8, status: 'APPROVED', isActive: true, isOpen: true, deliveryFee: 25
    });
    vendorUser = await User.create({ name: 'Store', email: `edstore.${RUN}@nabz.test`, password: PASSWORD, phone: '9876575001', role: 'pharmacy_vendor', pharmacyVendor: vendor._id, isVerified: true });
    vendor.owner = vendorUser._id;
    await vendor.save();
    for (const key of ['scarce', 'common']) meds[key] = await Medicine.create({ name: `${key} E${RUN}`, slug: `${key}-e-${RUN}` });
    await VendorInventory.create([
      { vendor: vendor._id, medicine: meds.scarce._id, mrp: 220, sellingPrice: 200, stockQty: 1 },
      { vendor: vendor._id, medicine: meds.common._id, mrp: 60, sellingPrice: 50, stockQty: 5000 }
    ]);
    for (let i = 0; i < 15; i += 1) {
      patients.push(await Patient.create({ name: `Edge ${i}`, email: `ed${i}.${RUN}@nabz.test`, password: PASSWORD, phone: `92${String(RUN + i).slice(-8)}` }));
    }
    tokens.patient = (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email: patients[0].email, password: PASSWORD })).body.tokens?.accessToken;
    tokens.vendor = (await request(app).post('/api/v1/auth/login').set(MOBILE).send({ email: vendorUser.email, password: PASSWORD, portal: 'pharmacy' })).body.tokens?.accessToken;
  }, 120000);

  beforeEach(() => {
    // Mocks are reset between tests (jest config): online payment is on for these.
    const gateway = require('../../utils/razorpayGateway');
    gateway.isEnabled.mockReturnValue(true);
  });

  afterAll(async () => {
    if (!db) return;
    const ids = patients.map((p) => p._id);
    await Promise.all([
      PharmacyOrder.deleteMany({ vendor: vendor._id }),
      InventoryMovement.deleteMany({ vendor: vendor._id }),
      Notification.deleteMany({ user: { $in: [vendorUser._id, ...ids] } }),
      CouponRedemption.deleteMany({ patient: { $in: ids } }),
      Coupon.deleteMany({ code: new RegExp(`^EDGE${String(RUN).slice(-6)}`) }),
      WalletEntry.deleteMany({ patient: { $in: ids } }),
      WalletAccount.deleteMany({ patient: { $in: ids } }),
      VendorInventory.deleteMany({ vendor: vendor._id }),
      Medicine.deleteMany({ _id: { $in: Object.values(meds).map((m) => m._id) } }),
      PharmacyVendor.deleteOne({ _id: vendor._id }),
      Patient.deleteMany({ _id: { $in: ids } }),
      User.deleteOne({ _id: vendorUser._id })
    ]);
    await mongoose.disconnect();
  });

  it('1. an online payment holds the last unit while the customer pays, and gives it back after 15 minutes', async () => {
    if (!db) return;
    await setStock(meds.scarce, 1);
    const held = await order(patients[1], [[meds.scarce, 1]], { paymentMode: 'PREPAID' });
    expect(held.paymentStatus).toBe('PENDING');
    const holdMinutes = (new Date(held.paymentExpiresAt) - Date.now()) / MIN;
    expect(holdMinutes).toBeGreaterThan(14);
    expect(holdMinutes).toBeLessThanOrEqual(15);
    // While they pay, nobody else can take it.
    await expect(order(patients[2], [[meds.scarce, 1]])).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    // Not released early.
    await payments.expireUnpaidOrders({ now: new Date(Date.now() + 10 * MIN) });
    expect(await stockOf(meds.scarce)).toBe(0);
    // Released once the hold runs out; the next customer gets it.
    await payments.expireUnpaidOrders({ now: new Date(Date.now() + 16 * MIN) });
    expect((await PharmacyOrder.findById(held._id).lean()).status).toBe('CANCELLED');
    expect(await stockOf(meds.scarce)).toBe(1);
    const next = await order(patients[2], [[meds.scarce, 1]]);
    expect(next.status).toBe('PLACED');
  });

  it('2. a code with one use left, used by many customers at the same moment, is used once', async () => {
    if (!db) return;
    const code = `EDGE${String(RUN).slice(-6)}A`;
    await Coupon.create({ code, description: '₹30 off', kind: 'FLAT', value: 30, services: ['PHARMACY'], totalLimit: 1, perCustomerLimit: 1, createdBy: vendorUser._id, startsAt: new Date(Date.now() - MIN), endsAt: new Date(Date.now() + 60 * MIN) });
    const results = await Promise.allSettled(patients.slice(0, 12).map((p) => order(p, [[meds.common, 4]], { couponCode: code })));
    const withCode = results.filter((r) => r.status === 'fulfilled' && r.value.amounts.discount > 0);
    expect(withCode).toHaveLength(1);
    expect(await CouponRedemption.countDocuments({ code })).toBe(1);
  });

  it('2b. a checkout that really failed still gives its use back (after the 10-minute grace)', async () => {
    if (!db) return;
    const code = `EDGE${String(RUN).slice(-6)}B`;
    const coupon = await Coupon.create({ code, description: '₹30 off', kind: 'FLAT', value: 30, services: ['PHARMACY'], totalLimit: 1, perCustomerLimit: 1, usedCount: 1, createdBy: vendorUser._id, startsAt: new Date(Date.now() - 60 * MIN), endsAt: new Date(Date.now() + 60 * MIN) });
    // A use whose order was never saved, reserved 20 minutes ago.
    const stale = await CouponRedemption.create({ coupon: coupon._id, code, patient: patients[5]._id, service: 'PHARMACY', order: { kind: 'PHARMACY_ORDER', id: new mongoose.Types.ObjectId() }, amount: 200, discount: 30 });
    await CouponRedemption.collection.updateOne({ _id: stale._id }, { $set: { createdAt: new Date(Date.now() - 20 * MIN) } });
    const placed = await order(patients[6], [[meds.common, 4]], { couponCode: code });
    expect(placed.amounts.discount).toBe(30);
  });

  it('3. the same credit spent by several orders at once is never spent twice', async () => {
    if (!db) return;
    const p = patients[3];
    await wallet.credit(p._id, 50, { reason: 'Test', ref: `edge:${RUN}` });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => order(p, [[meds.common, 2]])));
    const placed = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    const used = placed.reduce((s, o) => s + (o.amounts.creditSpent || 0), 0);
    expect(used).toBe(50);
    expect(await wallet.balance(p._id)).toBe(0);
    // Every order's bill matches what it actually used.
    for (const o of placed) expect(o.amounts.total).toBe(125 - (o.amounts.credit || 0));
  });

  it('4. one medicine sent as many lines cannot get past the per-order limit', async () => {
    if (!db) return;
    const before = await stockOf(meds.common);
    const res = await request(app).post('/api/v1/pharmacy/orders').set(auth(tokens.patient)).send({
      vendorId: String(vendor._id), items: Array.from({ length: 30 }, () => ({ medicineId: String(meds.common._id), quantity: 100 })), paymentMode: 'COD', deliveryAddress: ADDRESS
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/at most 100/);
    expect(await stockOf(meds.common)).toBe(before);
  });

  it('4b. adding to an order cannot push one medicine past the limit either', async () => {
    if (!db) return;
    const placed = await order(patients[0], [[meds.common, 90]]);
    const res = await request(app).post(`/api/v1/pharmacy/orders/${placed._id}/items`).set(auth(tokens.patient)).send({ items: [{ medicineId: String(meds.common._id), quantity: 20 }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/at most 100/);
  });

  it('5. the store accepts while the customer cancels: one outcome, stock counted once', async () => {
    if (!db) return;
    for (let round = 0; round < 5; round += 1) {
      await setStock(meds.scarce, 1);
      const placed = await order(patients[0], [[meds.scarce, 1]]);
      const [accept, cancel] = await Promise.all([
        request(app).patch(`/api/v1/pharmacy/vendor/orders/${placed._id}/status`).set(auth(tokens.vendor)).send({ status: 'ACCEPTED' }),
        request(app).post(`/api/v1/pharmacy/orders/${placed._id}/cancel`).set(auth(tokens.patient)).send({ reason: 'Changed my mind' })
      ]);
      const final = await PharmacyOrder.findById(placed._id).lean();
      // Cancelling is still allowed after acceptance (before packing), so both may succeed in order;
      // what matters is one final state and stock that matches it.
      expect(['ACCEPTED', 'CANCELLED']).toContain(final.status);
      expect([accept.status, cancel.status].every((s) => [200, 409].includes(s))).toBe(true);
      expect(await stockOf(meds.scarce)).toBe(final.status === 'CANCELLED' ? 1 : 0);
      const restocks = await InventoryMovement.countDocuments({ order: placed._id, delta: { $gt: 0 } });
      expect(restocks).toBe(final.status === 'CANCELLED' ? 1 : 0);
    }
  }, 120000);
});
