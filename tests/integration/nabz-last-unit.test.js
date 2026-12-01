/**
 * Many customers, one unit left (real MongoDB):
 *   - 100 customers order the last unit at the same moment: exactly one gets it,
 *     stock never goes below zero, the others are told it just sold out
 *   - a basket that can't be filled gives back what it had already taken
 *   - asking for more than the store has says how many are left
 *   - the store page tells the app how many it may add (no more than 20)
 */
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

const RUN = Date.now();
const PASSWORD = 'Strong@12345';
const MOBILE = { 'X-Nocturnal-Mobile': 'expo' };
const STORE = { lat: 26.9124, lng: 75.7873 };
const ADDRESS = { line1: 'Tonk Road', city: 'Jaipur', pincode: '302015' };

describe('The last unit, many customers (real MongoDB)', () => {
  let app;
  let pharmacy;
  let db = false;
  let vendor;
  let vendorUser;
  const patients = [];
  const meds = {};
  let token;

  const stockOf = async (med) => (await VendorInventory.findOne({ vendor: vendor._id, medicine: med._id }).lean()).stockQty;
  const setStock = (med, qty) => VendorInventory.updateOne({ vendor: vendor._id, medicine: med._id }, { $set: { stockQty: qty } });
  const order = (patient, items) => pharmacy.createOrder(patient._id, {
    vendorId: String(vendor._id), items: items.map(([m, q]) => ({ medicineId: String(m._id), quantity: q })), paymentMode: 'COD', deliveryAddress: ADDRESS
  });

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping last-unit tests: MongoDB unavailable (${error.message})`);
      return;
    }
    for (const M of [PharmacyVendor, VendorInventory, PharmacyOrder, Patient, User]) await M.createIndexes();
    app = require('../../app');
    pharmacy = require('../../services/pharmacyService');
    vendor = await PharmacyVendor.create({
      name: `Last Unit Store ${RUN}`, slug: `last-unit-${RUN}`, location: { type: 'Point', coordinates: [STORE.lng, STORE.lat] },
      serviceRadiusKm: 8, status: 'APPROVED', isActive: true, isOpen: true, deliveryFee: 25
    });
    vendorUser = await User.create({ name: 'Store', email: `lustore.${RUN}@nabz.test`, password: PASSWORD, phone: '9876574001', role: 'pharmacy_vendor', pharmacyVendor: vendor._id, isVerified: true });
    vendor.owner = vendorUser._id;
    await vendor.save();
    for (const key of ['last', 'other', 'plenty']) {
      meds[key] = await Medicine.create({ name: `${key} L${RUN}`, slug: `${key}-l-${RUN}` });
    }
    await VendorInventory.create([
      { vendor: vendor._id, medicine: meds.last._id, mrp: 120, sellingPrice: 110, stockQty: 1 },
      { vendor: vendor._id, medicine: meds.other._id, mrp: 60, sellingPrice: 55, stockQty: 10 },
      { vendor: vendor._id, medicine: meds.plenty._id, mrp: 30, sellingPrice: 25, stockQty: 500 }
    ]);
    for (let i = 0; i < 20; i += 1) {
      patients.push(await Patient.create({ name: `Customer ${i}`, email: `lu${i}.${RUN}@nabz.test`, password: PASSWORD, phone: `91${String(RUN + i).slice(-8)}` }));
    }
    token = (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email: patients[0].email, password: PASSWORD })).body.tokens?.accessToken;
  }, 120000);

  afterAll(async () => {
    if (!db) return;
    await Promise.all([
      PharmacyOrder.deleteMany({ vendor: vendor._id }),
      InventoryMovement.deleteMany({ vendor: vendor._id }),
      Notification.deleteMany({ user: { $in: [vendorUser._id, ...patients.map((p) => p._id)] } }),
      VendorInventory.deleteMany({ vendor: vendor._id }),
      Medicine.deleteMany({ _id: { $in: Object.values(meds).map((m) => m._id) } }),
      PharmacyVendor.deleteOne({ _id: vendor._id }),
      Patient.deleteMany({ _id: { $in: patients.map((p) => p._id) } }),
      User.deleteOne({ _id: vendorUser._id })
    ]);
    await mongoose.disconnect();
  });

  it('100 customers order the last unit at once: exactly one gets it, the rest are told it sold out', async () => {
    if (!db) return;
    await setStock(meds.last, 1);
    const results = await Promise.allSettled(Array.from({ length: 100 }, (_, i) => order(patients[i % patients.length], [[meds.last, 1]])));
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(99);
    expect(lost.every((e) => e.code === 'OUT_OF_STOCK')).toBe(true);
    expect(lost[0].publicDetails.items).toEqual([expect.objectContaining({ medicineId: String(meds.last._id), available: 0, wanted: 1 })]);
    expect(await stockOf(meds.last)).toBe(0);
    expect(await InventoryMovement.countDocuments({ vendor: vendor._id, medicine: meds.last._id, type: 'ORDER_RESERVED' })).toBe(1);
  }, 120000);

  it('a basket that cannot be filled gives back what it had already taken, even under a rush', async () => {
    if (!db) return;
    await setStock(meds.last, 1);
    await setStock(meds.other, 10);
    // `other` is taken first, then `last` decides who wins.
    const results = await Promise.allSettled(patients.map((p) => order(p, [[meds.other, 1], [meds.last, 1]])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await stockOf(meds.last)).toBe(0);
    expect(await stockOf(meds.other)).toBe(9);
  }, 120000);

  it('asking for more than the store has says how many are left, and names the item', async () => {
    if (!db) return;
    await setStock(meds.last, 3);
    const res = await request(app).post('/api/v1/pharmacy/orders').set({ ...MOBILE, Authorization: `Bearer ${token}` }).send({
      vendorId: String(vendor._id), items: [{ medicineId: String(meds.plenty._id), quantity: 2 }, { medicineId: String(meds.last._id), quantity: 5 }], paymentMode: 'COD', deliveryAddress: ADDRESS
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUT_OF_STOCK');
    expect(res.body.message).toMatch(new RegExp(`Only 3 .*${meds.last.name}`));
    expect(res.body.details.items).toEqual([{ medicineId: String(meds.last._id), name: meds.last.name, available: 3, wanted: 5 }]);
    expect(await stockOf(meds.last)).toBe(3);
    expect(await stockOf(meds.plenty)).toBe(500);
  });

  it('the store page says how many the app may add, never more than 20, and nothing for sold-out items', async () => {
    if (!db) return;
    await setStock(meds.last, 0);
    await setStock(meds.other, 4);
    const res = await request(app).get(`/api/v1/pharmacy/vendors/${vendor._id}`);
    const rows = new Map((res.body.data?.items || res.body.items).map((i) => [String(i.medicine._id), i]));
    expect(rows.get(String(meds.other._id))).toMatchObject({ inStock: true, maxQty: 4 });
    expect(rows.get(String(meds.plenty._id))).toMatchObject({ inStock: true, maxQty: 20 });
    expect(rows.get(String(meds.last._id)).inStock).toBe(false);
    expect(rows.get(String(meds.last._id)).maxQty).toBeUndefined();
  });
});
