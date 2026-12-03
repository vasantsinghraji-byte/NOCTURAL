/**
 * Help on an order: support tickets, customer side (real MongoDB, HTTP).
 *   - a damaged item with a photo opens a ticket with a number and a 2-hour deadline
 *   - someone else's order, someone else's photo, more than was ordered, an item
 *     problem before delivery, a wrong item without a photo: all refused
 *   - reporting the same problem again (or twice at once) adds to the one open ticket
 *   - the customer replies and closes with a rating; nothing after closing
 *   - internal support notes never reach the customer
 *   - the photo upload stores under the customer's own folder
 */
const request = require('supertest');
const mongoose = require('mongoose');
const Patient = require('../../models/patient');
const PharmacyOrder = require('../../models/pharmacyOrder');
const SupportTicket = require('../../models/supportTicket');

const MOBILE = { 'X-Nocturnal-Mobile': 'expo' };
const PASSWORD = 'Strong@12345';
const RUN = `${Date.now()}${process.pid}`.slice(-12);
const oid = () => new mongoose.Types.ObjectId();
// 1×1 transparent PNG (real magic bytes, so the upload check accepts it).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

describe('Support tickets, customer side (real MongoDB)', () => {
  let db = false;
  let app;
  let riya;
  let other;
  let tokenRiya;
  let tokenOther;
  const meds = [oid(), oid()];
  const auth = (t) => ({ ...MOBILE, Authorization: `Bearer ${t}` });

  const order = async (patient, status = 'DELIVERED') => {
    const _id = oid();
    await PharmacyOrder.collection.insertOne({
      _id, orderNumber: `TK${RUN}${Math.floor(Math.random() * 1e4)}`, patient, vendor: oid(), status, timeline: [],
      items: [
        { medicine: meds[0], name: 'Dolo 650 Tablet', quantity: 2, unitPrice: 29, lineTotal: 58, status: 'AVAILABLE' },
        { medicine: meds[1], name: 'ORS Sachet', quantity: 1, unitPrice: 20, lineTotal: 20, status: 'AVAILABLE' }
      ],
      amounts: { itemsSubtotal: 78, total: 78 }
    });
    return _id;
  };
  const photoKey = (patientId) => `support-tickets/${patientId}/2026-12-02/item-${Math.floor(Math.random() * 1e6)}.png`;

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping support ticket tests: MongoDB unavailable (${error.message})`);
      return;
    }
    await SupportTicket.createIndexes(); // the one-open-ticket index (tests connect with autoIndex off)
    app = require('../../app');
    [riya, other] = await Patient.create([
      { name: 'Riya Sharma', email: `riya.${RUN}@nabz.test`, password: PASSWORD, phone: `81${RUN.slice(-8)}` },
      { name: 'Aman Verma', email: `aman.${RUN}@nabz.test`, password: PASSWORD, phone: `82${RUN.slice(-8)}` }
    ]);
    tokenRiya = (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email: riya.email, password: PASSWORD })).body.tokens.accessToken;
    tokenOther = (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email: other.email, password: PASSWORD })).body.tokens.accessToken;
  });

  afterAll(async () => {
    if (!db) return;
    const ids = [riya._id, other._id];
    await Promise.all([
      SupportTicket.deleteMany({ patient: { $in: ids } }),
      PharmacyOrder.deleteMany({ patient: { $in: ids } }),
      Patient.deleteMany({ _id: { $in: ids } })
    ]);
    await mongoose.disconnect();
  });

  const create = (token, body) => request(app).post('/api/v1/support/tickets').set(auth(token)).send(body);

  it('opens a ticket for a damaged item with a photo: number, deadline, items', async () => {
    if (!db) return;
    const id = await order(riya._id);
    const before = Date.now();
    const res = await create(tokenRiya, {
      context: { kind: 'PHARMACY_ORDER', id: String(id) }, category: 'DAMAGED_ITEM',
      items: [{ medicine: String(meds[0]), quantity: 1 }, { medicine: String(meds[0]), quantity: 1 }],
      photos: [photoKey(riya._id)], description: 'The strip was crushed'
    });
    expect(res.status).toBe(201);
    const t = res.body.ticket;
    expect(t.number).toMatch(/^T[0-9A-Z]+$/);
    expect(t.status).toBe('OPEN');
    expect(t.items).toEqual([{ medicine: String(meds[0]), name: 'Dolo 650 Tablet', quantity: 2 }]);
    expect(t.photos).toBe(1);
    const due = new Date(t.dueAt).getTime() - before;
    expect(due).toBeGreaterThan(119 * 60000);
    expect(due).toBeLessThan(121 * 60000);
    expect(t.context.label).toMatch(/^TK/);
  });

  it('refuses what a customer must not report', async () => {
    if (!db) return;
    const mine = await order(riya._id);
    const notDelivered = await order(riya._id, 'PREPARING');
    const ctx = (id) => ({ kind: 'PHARMACY_ORDER', id: String(id) });
    // Someone else's order: looks like it doesn't exist.
    expect((await create(tokenOther, { context: ctx(mine), category: 'WHERE_IS_ORDER' })).status).toBe(404);
    // Someone else's photo.
    expect((await create(tokenRiya, { context: ctx(mine), category: 'WRONG_ITEM', items: [{ medicine: String(meds[1]), quantity: 1 }], photos: [photoKey(other._id)] })).status).toBe(400);
    // Path tricks in a photo key.
    expect((await create(tokenRiya, { context: ctx(mine), category: 'WRONG_ITEM', items: [{ medicine: String(meds[1]), quantity: 1 }], photos: [`support-tickets/${riya._id}/../${other._id}/x.png`] })).status).toBe(400);
    // Wrong item without a photo.
    expect((await create(tokenRiya, { context: ctx(mine), category: 'WRONG_ITEM', items: [{ medicine: String(meds[1]), quantity: 1 }] })).status).toBe(400);
    // More than was ordered.
    expect((await create(tokenRiya, { context: ctx(mine), category: 'MISSING_ITEM', items: [{ medicine: String(meds[1]), quantity: 2 }] })).status).toBe(400);
    // An item that isn't in the order.
    expect((await create(tokenRiya, { context: ctx(mine), category: 'MISSING_ITEM', items: [{ medicine: String(oid()), quantity: 1 }] })).status).toBe(400);
    // Item problems only once it has reached the customer.
    expect((await create(tokenRiya, { context: ctx(notDelivered), category: 'MISSING_ITEM', items: [{ medicine: String(meds[1]), quantity: 1 }] })).status).toBe(400);
    // "Something else" needs words.
    expect((await create(tokenRiya, { context: ctx(mine), category: 'OTHER', description: 'help' })).status).toBe(400);
    expect(await SupportTicket.countDocuments({ 'context.id': mine })).toBe(0);
  });

  it('adds to the open ticket when the same problem is reported again, or twice at once', async () => {
    if (!db) return;
    const id = await order(riya._id, 'OUT_FOR_DELIVERY');
    const body = { context: { kind: 'PHARMACY_ORDER', id: String(id) }, category: 'WHERE_IS_ORDER', description: 'It said 20 minutes' };
    const [a, b] = await Promise.all([create(tokenRiya, body), create(tokenRiya, body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.ticket._id).toBe(b.body.ticket._id);
    const again = await create(tokenRiya, { ...body, description: 'Still waiting' });
    expect(again.status).toBe(200);
    expect(again.body.existing).toBe(true);
    expect(again.body.ticket.messages.map((m) => m.text)).toContain('Still waiting');
    expect(await SupportTicket.countDocuments({ 'context.id': id })).toBe(1);
  });

  it('lets the customer reply and close with a rating; nothing after closing', async () => {
    if (!db) return;
    const id = await order(riya._id);
    const t = (await create(tokenRiya, { context: { kind: 'PHARMACY_ORDER', id: String(id) }, category: 'PAYMENT_REFUND', description: 'Charged twice' })).body.ticket;
    await SupportTicket.updateOne({ _id: t._id }, { $set: { status: 'WAITING_CUSTOMER' } });
    const replied = await request(app).post(`/api/v1/support/tickets/${t._id}/messages`).set(auth(tokenRiya)).send({ text: 'Here is the UPI reference' });
    expect(replied.status).toBe(200);
    expect(replied.body.ticket.status).toBe('IN_PROGRESS');
    // Someone else can't read or write on it.
    expect((await request(app).get(`/api/v1/support/tickets/${t._id}`).set(auth(tokenOther))).status).toBe(404);
    expect((await request(app).post(`/api/v1/support/tickets/${t._id}/messages`).set(auth(tokenOther)).send({ text: 'hi' })).status).toBe(404);
    const closed = await request(app).post(`/api/v1/support/tickets/${t._id}/close`).set(auth(tokenRiya)).send({ rating: 4 });
    expect(closed.body.ticket).toMatchObject({ status: 'CLOSED', rating: 4 });
    expect((await request(app).post(`/api/v1/support/tickets/${t._id}/messages`).set(auth(tokenRiya)).send({ text: 'one more' })).status).toBe(409);
    // A closed ticket frees the slot: the same problem can be reported again.
    expect((await create(tokenRiya, { context: { kind: 'PHARMACY_ORDER', id: String(id) }, category: 'PAYMENT_REFUND', description: 'Charged twice again' })).status).toBe(201);
  });

  it('never shows internal support notes to the customer', async () => {
    if (!db) return;
    const id = await order(riya._id);
    const t = (await create(tokenRiya, { context: { kind: 'PHARMACY_ORDER', id: String(id) }, category: 'RIDER_PROBLEM', description: 'Rider was rude' })).body.ticket;
    await SupportTicket.updateOne({ _id: t._id }, { $push: { messages: { $each: [
      { from: 'SUPPORT', text: 'Internal: rider has 2 earlier complaints', internal: true },
      { from: 'SUPPORT', text: 'Sorry about this. We have spoken to the rider.' }
    ] } } });
    const got = await request(app).get(`/api/v1/support/tickets/${t._id}`).set(auth(tokenRiya));
    const texts = got.body.ticket.messages.map((m) => m.text);
    expect(texts).toContain('Sorry about this. We have spoken to the rider.');
    expect(texts.join(' ')).not.toMatch(/Internal/);
  });

  it('stores an uploaded photo in the customer’s own folder', async () => {
    if (!db) return;
    const res = await request(app).post('/api/v1/support/tickets/photos').set(auth(tokenRiya)).attach('ticketPhoto', PNG, { filename: 'item.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.key.startsWith(`support-tickets/${riya._id}/`)).toBe(true);
    // And that key is accepted on a ticket.
    const id = await order(riya._id);
    const t = await create(tokenRiya, { context: { kind: 'PHARMACY_ORDER', id: String(id) }, category: 'DAMAGED_ITEM', items: [{ medicine: String(meds[1]), quantity: 1 }], photos: [res.body.key] });
    expect(t.status).toBe(201);
  });
});
