/**
 * Customer ↔ rider chat on a medicine order (real MongoDB).
 *   - opens only once a rider is assigned, only for the customer and that rider
 *   - a new rider takes the conversation over; the old one loses access
 *   - open while delivering and for 2 hours after delivery, then closed
 *   - separate from the customer ↔ pharmacy conversation on the same order
 */
const mongoose = require('mongoose');
const Patient = require('../../models/patient');
const User = require('../../models/user');
const PharmacyOrder = require('../../models/pharmacyOrder');
const ChatThread = require('../../models/chatThread');

const RUN = `${Date.now()}${process.pid}`.slice(-12);
const PASSWORD = 'Strong@12345';
const HOUR = 3600 * 1000;

describe('Delivery chat (real MongoDB)', () => {
  let db = false;
  let chat;
  let customer;
  let stranger;
  let riderA;
  let riderB;
  const as = (doc, kind) => ({ kind, id: doc._id });

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping delivery chat tests: MongoDB unavailable (${error.message})`);
      return;
    }
    await ChatThread.createIndexes();
    chat = require('../../services/chatService');
    [customer, stranger] = await Patient.create([
      { name: 'Kamla Devi', email: `dc1.${RUN}@nabz.test`, password: PASSWORD, phone: `71${RUN.slice(-8)}` },
      { name: 'Anil Kumar', email: `dc2.${RUN}@nabz.test`, password: PASSWORD, phone: `72${RUN.slice(-8)}` }
    ]);
    [riderA, riderB] = await User.create([
      { name: 'Rider Ravi', email: `dcr1.${RUN}@nabz.test`, password: PASSWORD, phone: `73${RUN.slice(-8)}`, role: 'delivery_partner', isVerified: true },
      { name: 'Rider Sonu', email: `dcr2.${RUN}@nabz.test`, password: PASSWORD, phone: `74${RUN.slice(-8)}`, role: 'delivery_partner', isVerified: true }
    ]);
  });

  afterAll(async () => {
    if (!db) return;
    const orders = await PharmacyOrder.find({ patient: customer._id }).select('_id').lean();
    await Promise.all([
      ChatThread.deleteMany({ ref: { $in: orders.map((o) => o._id) } }),
      PharmacyOrder.deleteMany({ patient: customer._id }),
      Patient.deleteMany({ _id: { $in: [customer._id, stranger._id] } }),
      User.deleteMany({ _id: { $in: [riderA._id, riderB._id] } })
    ]);
    await mongoose.disconnect();
  });

  const order = async (extra = {}) => {
    const _id = new mongoose.Types.ObjectId();
    await PharmacyOrder.collection.insertOne({
      _id, orderNumber: `DC${RUN}${Math.floor(Math.random() * 1e4)}`, patient: customer._id, vendor: new mongoose.Types.ObjectId(),
      status: 'READY_FOR_PICKUP', items: [], amounts: { itemsSubtotal: 100, total: 100 }, paymentMode: 'COD', createdAt: new Date(), updatedAt: new Date(), ...extra
    });
    return _id;
  };

  it('opens only once a rider is assigned, only for the customer and that rider', async () => {
    if (!db) return;
    const noRider = await order();
    await expect(chat.openThread(as(customer, 'patient'), { kind: 'DELIVERY', ref: String(noRider) })).rejects.toThrow(/provider is assigned/);

    const id = await order({ rider: riderA._id, deliveryStatus: 'ACCEPTED' });
    const mine = await chat.openThread(as(customer, 'patient'), { kind: 'DELIVERY', ref: String(id) });
    expect(mine).toMatchObject({ kind: 'DELIVERY', me: 'patient', open: true, with: { name: 'Rider Ravi' } });
    const theirs = await chat.openThread(as(riderA, 'user'), { kind: 'DELIVERY', ref: String(id) });
    expect(String(theirs._id)).toBe(String(mine._id));
    expect(theirs.with.name).toBe('Kamla Devi');
    await expect(chat.openThread(as(stranger, 'patient'), { kind: 'DELIVERY', ref: String(id) })).rejects.toThrow();
    await expect(chat.openThread(as(riderB, 'user'), { kind: 'DELIVERY', ref: String(id) })).rejects.toThrow();
  });

  it('moves to the new rider when the rider changes', async () => {
    if (!db) return;
    const id = await order({ rider: riderA._id, deliveryStatus: 'ASSIGNED' });
    const t = await chat.openThread(as(customer, 'patient'), { kind: 'DELIVERY', ref: String(id) });
    await PharmacyOrder.collection.updateOne({ _id: id }, { $set: { rider: riderB._id, deliveryStatus: 'ACCEPTED' } });
    const forB = await chat.getThread(as(riderB, 'user'), String(t._id));
    expect(forB).toBeTruthy();
    await expect(chat.getThread(as(riderA, 'user'), String(t._id))).rejects.toThrow();
  });

  it('stays open for 2 hours after delivery, then closes', async () => {
    if (!db) return;
    const recent = await order({ rider: riderA._id, deliveryStatus: 'DELIVERED', status: 'DELIVERED', deliveredAt: new Date(Date.now() - HOUR) });
    const old = await order({ rider: riderA._id, deliveryStatus: 'DELIVERED', status: 'DELIVERED', deliveredAt: new Date(Date.now() - 3 * HOUR) });
    expect((await chat.openThread(as(customer, 'patient'), { kind: 'DELIVERY', ref: String(recent) })).open).toBe(true);
    expect((await chat.openThread(as(customer, 'patient'), { kind: 'DELIVERY', ref: String(old) })).open).toBe(false);
    const cancelled = await order({ rider: riderA._id, deliveryStatus: 'ACCEPTED', status: 'CANCELLED' });
    expect((await chat.openThread(as(customer, 'patient'), { kind: 'DELIVERY', ref: String(cancelled) })).open).toBe(false);
  });
});
