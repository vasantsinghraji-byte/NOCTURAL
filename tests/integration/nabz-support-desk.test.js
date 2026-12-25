/**
 * Support Desk: actions with per-order money limits, approvals, live board
 * (real MongoDB, fake Razorpay).
 *   - support (₹300) gives ₹200 credit at once; a further ₹150 on the same
 *     order waits for approval: not by themselves, not by another ₹300
 *     person, yes by a manager (₹2,000), and then it runs
 *   - two actions at the same moment can't slip past the limit together
 *   - refunds: only what was paid online and not yet refunded; none on cash orders
 *   - a team member with no refund level can't give any money without approval
 *   - cancelling after pickup counts as money and is never restocked
 *   - "move store" with no other store leaves the order where it is
 *   - change rider frees the order and remembers the rider
 *   - every action lands in the audit log and on the ticket
 *   - the live board raises store-not-accepting, late, refund-stuck and overdue-ticket alarms
 *   - no support section: no desk
 */
jest.mock('../../utils/razorpayGateway', () => {
  const actual = jest.requireActual('../../utils/razorpayGateway');
  return { ...actual, isEnabled: jest.fn(), getClient: jest.fn() };
});

const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../../models/user');
const Patient = require('../../models/patient');
const PharmacyOrder = require('../../models/pharmacyOrder');
const SupportTicket = require('../../models/supportTicket');
const SupportAction = require('../../models/supportAction');
const SecurityAuditEvent = require('../../models/securityAuditEvent');
const NurseBooking = require('../../models/nurseBooking');
const gateway = require('../../utils/razorpayGateway');

const RUN = `${Date.now()}${process.pid}`.slice(-12);
const PASSWORD = 'Strong@12345';
const MIN = 60000;
const oid = () => new mongoose.Types.ObjectId();

describe('Support Desk (real MongoDB)', () => {
  let db = false;
  let desk;
  let board;
  let wallet;
  let support;
  let support2;
  let manager;
  let noTier;
  let main;
  let outsider;
  let customer;
  const refunds = [];
  const req = { ip: '127.0.0.1', headers: {}, get: () => 'jest' };

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping support desk tests: MongoDB unavailable (${error.message})`);
      return;
    }
    await SupportTicket.createIndexes();
    desk = require('../../services/supportDeskService');
    board = require('../../services/liveBoardService');
    wallet = require('../../services/walletService');
    const ops = (name, n, access) => ({ name, email: `${name.toLowerCase().replace(/\s/g, '')}.${RUN}@nabz.test`, password: PASSWORD, phone: `90${RUN.slice(-6)}${n}`, role: 'ops_admin', isVerified: true, adminAccess: access });
    [support, support2, manager, noTier, main, outsider] = await User.create([
      ops('Sup One', '01', { sections: ['support'], refundTier: 'SUPPORT' }),
      ops('Sup Two', '02', { sections: ['support'], refundTier: 'SUPPORT' }),
      ops('Mgr One', '03', { sections: ['support'], refundTier: 'MANAGER' }),
      ops('No Tier', '04', { sections: ['support'] }),
      { name: 'Main Admin', email: `main.${RUN}@nabz.test`, password: PASSWORD, phone: `90${RUN.slice(-6)}05`, role: 'platform_admin', isVerified: true },
      ops('Outsider', '06', { sections: ['users'] })
    ]);
    customer = await Patient.create({ name: `Ravi ${RUN}`, email: `ravi.${RUN}@nabz.test`, password: PASSWORD, phone: `91${RUN.slice(-8)}` });
  });

  // The jest config resets mocks before each test.
  beforeEach(() => {
    gateway.isEnabled.mockReturnValue(true);
    gateway.getClient.mockReturnValue({
      payments: { refund: jest.fn(async (paymentId, { amount }) => { refunds.push({ paymentId, amount }); return { id: `rfnd_${refunds.length}` }; }) }
    });
  });

  afterAll(async () => {
    if (!db) return;
    const admins = [support, support2, manager, noTier, main, outsider].map((u) => u._id);
    const orders = await PharmacyOrder.find({ patient: customer._id }).select('_id').lean();
    await Promise.all([
      SupportAction.deleteMany({ order: { $in: orders.map((o) => o._id) } }),
      SupportTicket.deleteMany({ patient: customer._id }),
      PharmacyOrder.deleteMany({ patient: customer._id }),
      SecurityAuditEvent.deleteMany({ actorId: { $in: admins } }),
      mongoose.connection.collection('walletentries').deleteMany({ patient: customer._id }),
      mongoose.connection.collection('walletaccounts').deleteMany({ patient: customer._id }),
      NurseBooking.collection.deleteMany({ patient: customer._id }),
      Patient.deleteOne({ _id: customer._id }),
      User.deleteMany({ _id: { $in: admins } })
    ]);
    await mongoose.disconnect();
  });

  const order = async (extra = {}) => {
    const _id = oid();
    await PharmacyOrder.collection.insertOne({
      _id, orderNumber: `SD${RUN}${Math.floor(Math.random() * 1e5)}`, patient: customer._id, vendor: oid(), status: 'DELIVERED', fulfilment: 'DELIVERY',
      paymentMode: 'COD', paymentStatus: 'PENDING', items: [], timeline: [], refunds: [],
      amounts: { itemsSubtotal: 450, total: 450, refunded: 0 }, milestones: { placedAt: new Date() }, createdAt: new Date(), updatedAt: new Date(),
      ...extra
    });
    return _id;
  };
  const ticketFor = async (orderId) => SupportTicket.create({
    number: SupportTicket.newNumber(), patient: customer._id, context: { kind: 'PHARMACY_ORDER', id: orderId, label: 'SD' },
    category: 'DAMAGED_ITEM', dueAt: new Date(Date.now() + 120 * MIN)
  });

  it('within the limit runs now; above it waits for a manager, never the requester or a peer', async () => {
    if (!db) return;
    const id = await order();
    const t = await ticketFor(id);
    const before = await wallet.balance(customer._id);
    const a = await desk.act(support, id, { kind: 'WALLET_CREDIT', amount: 200, reason: 'Strip crushed in transit', ticketId: t._id }, req);
    expect(a.status).toBe('DONE');
    expect(await wallet.balance(customer._id)).toBe(before + 200);

    const b = await desk.act(support, id, { kind: 'WALLET_CREDIT', amount: 150, reason: 'Second strip also crushed', ticketId: t._id }, req);
    expect(b.status).toBe('PENDING_APPROVAL');
    expect(await wallet.balance(customer._id)).toBe(before + 200);

    await expect(desk.decide(support, b.action._id, { approve: true }, req)).rejects.toThrow(/Someone else/);
    await expect(desk.decide(support2, b.action._id, { approve: true }, req)).rejects.toThrow(/higher limit/);
    const ok = await desk.decide(manager, b.action._id, { approve: true }, req);
    expect(ok.status).toBe('DONE');
    expect(await wallet.balance(customer._id)).toBe(before + 350);
    // Decided once only.
    await expect(desk.decide(main, b.action._id, { approve: true }, req)).rejects.toThrow(/already decided/);

    const notes = (await SupportTicket.findById(t._id).lean()).messages.filter((m) => m.internal).map((m) => m.text).join(' | ');
    expect(notes).toMatch(/Needs approval/);
    expect(notes).toMatch(/wallet credit ₹200/i);
    const audits = await SecurityAuditEvent.find({ targetId: String(id) }).lean();
    expect(audits.map((e) => e.event)).toEqual(expect.arrayContaining(['support_action', 'support_action_requested', 'support_action_approved']));
  });

  it('two actions at the same moment can’t pass the limit together', async () => {
    if (!db) return;
    const id = await order();
    const results = await Promise.all([
      desk.act(support, id, { kind: 'WALLET_CREDIT', amount: 200, reason: 'Parallel one' }, req),
      desk.act(support, id, { kind: 'WALLET_CREDIT', amount: 200, reason: 'Parallel two' }, req)
    ]);
    const done = await SupportAction.find({ order: id, status: 'DONE' }).lean();
    expect(done.reduce((s, a) => s + a.amount, 0)).toBeLessThanOrEqual(300);
    expect(results.some((r) => r.status === 'PENDING_APPROVAL')).toBe(true);
  });

  it('refunds only what was paid online and not yet refunded; none on cash orders', async () => {
    if (!db) return;
    const paid = await order({ paymentMode: 'PREPAID', paymentStatus: 'PAID', razorpay: { paymentId: `pay_${RUN}` }, refunds: [{ _id: oid(), amount: 400, status: 'DONE', createdAt: new Date() }] });
    await expect(desk.act(main, paid, { kind: 'REFUND', amount: 100, reason: 'Too much asked' }, req)).rejects.toThrow(/At most ₹50/);
    const r = await desk.act(support, paid, { kind: 'REFUND', amount: 50, reason: 'Damaged item refund' }, req);
    expect(r.status).toBe('DONE');
    expect(refunds.at(-1)).toEqual({ paymentId: `pay_${RUN}`, amount: 5000 });
    const after = await PharmacyOrder.findById(paid).lean();
    expect(after.refunds.at(-1)).toMatchObject({ amount: 50, status: 'DONE' });

    const cash = await order();
    await expect(desk.act(main, cash, { kind: 'REFUND', amount: 50, reason: 'Cash order refund' }, req)).rejects.toThrow(/Nabz credit instead/);
    await expect(desk.act(main, cash, { kind: 'WALLET_CREDIT', amount: 5000, reason: 'More than the order' }, req)).rejects.toThrow(/order total/);
  });

  it('no refund level: every money action waits for approval', async () => {
    if (!db) return;
    const id = await order();
    expect((await desk.act(noTier, id, { kind: 'WALLET_CREDIT', amount: 20, reason: 'Small goodwill' }, req)).status).toBe('PENDING_APPROVAL');
  });

  it('cancelling after pickup counts as money and is never restocked', async () => {
    if (!db) return;
    const id = await order({ status: 'OUT_FOR_DELIVERY', deliveryStatus: 'PICKED_UP', rider: oid(), paymentMode: 'PREPAID', paymentStatus: 'PAID', razorpay: { paymentId: `pay2_${RUN}` } });
    const asked = await desk.act(support, id, { kind: 'CANCEL', reason: 'Customer not reachable at address' }, req);
    expect(asked.status).toBe('PENDING_APPROVAL');
    expect(asked.action.amount).toBe(450);
    const done = await desk.decide(main, asked.action._id, { approve: true }, req);
    expect(done.status).toBe('DONE');
    expect(done.result).toMatch(/not restocked/);
    const o = await PharmacyOrder.findById(id).lean();
    expect(o).toMatchObject({ status: 'CANCELLED', cancelledBy: 'ADMIN', deliveryStatus: 'CANCELLED' });
    expect(['REFUND_PENDING', 'REFUNDED']).toContain(o.paymentStatus);
  });

  it('move store with no other store leaves the order where it is', async () => {
    if (!db) return;
    const vendor = oid();
    const id = await order({ status: 'PLACED', vendor });
    await expect(desk.act(support, id, { kind: 'MOVE_STORE', reason: 'Store phone switched off' }, req)).rejects.toThrow(/No other nearby store/);
    const o = await PharmacyOrder.findById(id).lean();
    expect(String(o.vendor)).toBe(String(vendor));
    expect(o.status).toBe('PLACED');
    expect((await SupportAction.findOne({ order: id }).lean()).status).toBe('FAILED');
  });

  it('change rider frees the order before pickup and remembers the rider', async () => {
    if (!db) return;
    const rider = oid();
    const id = await order({ status: 'READY_FOR_PICKUP', rider, deliveryStatus: 'ACCEPTED' });
    const r = await desk.act(support, id, { kind: 'CHANGE_RIDER', reason: 'Rider not moving for 20 min' }, req);
    expect(r.status).toBe('DONE');
    const o = await PharmacyOrder.findById(id).lean();
    expect(o.riderDeclined).toContain(String(rider));
    expect(o.deliveryStatus).toBeUndefined();
    // After pickup it can't be changed.
    const picked = await order({ status: 'OUT_FOR_DELIVERY', rider, deliveryStatus: 'PICKED_UP' });
    await expect(desk.act(support, picked, { kind: 'CHANGE_RIDER', reason: 'Too late to change' }, req)).rejects.toThrow(/already picked it up/);
  });

  it('live board raises the alarms that need a person', async () => {
    if (!db) return;
    const now = new Date();
    const stuck = await order({ status: 'PLACED', milestones: { placedAt: new Date(now - 12 * MIN) } });
    const late = await order({ status: 'PREPARING', eta: { promisedAt: new Date(now - 20 * MIN) }, milestones: { placedAt: new Date(now - 60 * MIN) } });
    const refund = await order({ paymentMode: 'PREPAID', paymentStatus: 'PAID', refunds: [{ _id: oid(), amount: 30, status: 'FAILED', createdAt: new Date(now - 45 * MIN) }] });
    const t = await ticketFor(await order());
    await SupportTicket.updateOne({ _id: t._id }, { $set: { dueAt: new Date(now - 40 * MIN) } });
    const { alarms } = await board.alarms(now);
    const find = (kind, id) => alarms.find((a) => a.kind === kind && a.orderId === String(id));
    expect(find('STORE_NOT_ACCEPTING', stuck)).toMatchObject({ severity: 'RED', minutes: 12 });
    expect(find('LATE', late)).toMatchObject({ severity: 'RED' });
    expect(find('REFUND_STUCK', refund)).toMatchObject({ severity: 'RED' });
    expect(alarms.find((a) => a.kind === 'TICKET_OVERDUE' && a.ticketId === String(t._id))).toMatchObject({ severity: 'RED' });
    // Most urgent first.
    expect(alarms[0].severity).toBe('RED');
  });

  it('live board flags a home visit left open days after its date, not yesterday’s', async () => {
    if (!db) return;
    const now = new Date();
    const visit = (daysAgo, status) => NurseBooking.collection.insertOne({
      patient: customer._id, serviceType: 'WOUND_DRESSING', status, scheduledTime: '18:00',
      scheduledDate: new Date(now.getTime() - daysAgo * 24 * 60 * MIN), createdAt: now, updatedAt: now
    });
    const old = (await visit(60, 'EN_ROUTE')).insertedId;
    const recent = (await visit(1, 'IN_PROGRESS')).insertedId;
    const done = (await visit(60, 'COMPLETED')).insertedId;
    const { alarms } = await board.alarms(now);
    const stuck = (id) => alarms.find((a) => a.kind === 'VISIT_STUCK' && a.visitId === String(id));
    expect(stuck(old)).toMatchObject({ severity: 'RED' });
    expect(stuck(old).detail).toMatch(/still en route/);
    expect(stuck(recent)).toBeUndefined();
    expect(stuck(done)).toBeUndefined();
  });

  it('reveals a number only on an audited request', async () => {
    if (!db) return;
    const t = await ticketFor(await order());
    const { phone } = await desk.reveal(support, t._id, 'customer', req);
    expect(phone).toBe(customer.phone);
    expect(await SecurityAuditEvent.exists({ event: 'support_number_revealed', actorId: support._id, targetId: String(t._id) })).toBeTruthy();
    const detail = await desk.ticketDetail(support, t._id);
    expect(JSON.stringify(detail)).not.toContain(customer.phone);
  });

  it('keeps the desk closed to team members without the support section', async () => {
    if (!db) return;
    const app = require('../../app');
    const login = async (u) => (await request(app).post('/api/v1/auth/login').set({ 'X-Nocturnal-Mobile': 'expo' }).send({ email: u.email, password: PASSWORD, portal: 'admin' })).body;
    const outsiderLogin = await login(outsider);
    const token = outsiderLogin.tokens && outsiderLogin.tokens.accessToken;
    if (!token) return; // admin sign-in needs a 2-step code in this environment
    const res = await request(app).get('/api/v1/support/admin/tickets').set({ 'X-Nocturnal-Mobile': 'expo', Authorization: `Bearer ${token}` });
    expect(res.status).toBe(403);
  });
});
