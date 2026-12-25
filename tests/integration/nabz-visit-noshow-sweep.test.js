/**
 * Home visits nobody started, three days after their date, close as a no-show
 * (product decision 24 Dec 2026): cancelled by SYSTEM, a prepaid plan refunds the
 * session in full, the partner earns nothing for it. Started visits are never
 * closed automatically, and two sweeps at once close and refund only once.
 */
const mongoose = require('mongoose');
const NurseBooking = require('../../models/nurseBooking');
const CarePlan = require('../../models/carePlan');
const Notification = require('../../models/notification');

const DAY = 24 * 60 * 60 * 1000;
const oid = () => new mongoose.Types.ObjectId();

describe('Auto-closing home visits nobody started (real MongoDB)', () => {
  let db = false;
  let plans;
  const patient = oid();
  const provider = oid();
  const made = { plans: [], visits: [] };

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping no-show sweep tests: MongoDB unavailable (${error.message})`);
      return;
    }
    plans = require('../../services/carePlanService');
  }, 120000);

  afterAll(async () => {
    if (!db) return;
    await NurseBooking.deleteMany({ _id: { $in: made.visits } });
    await CarePlan.deleteMany({ _id: { $in: made.plans } });
    await Notification.deleteMany({ 'metadata.bookingId': { $in: made.visits.map(String) } });
    await mongoose.disconnect();
  });

  /** A paid one-session plan (₹1,000) and its visit. */
  async function prepaidVisit(daysAgo, status) {
    const now = new Date();
    const planId = (await CarePlan.collection.insertOne({
      patient, store: oid(), practitioner: provider, rateCardItem: oid(), service: oid(), serviceName: 'Wound dressing',
      mode: 'HOME', seriesId: `S${Date.now()}${Math.random()}`, sessionsTotal: 1, sessionsCompleted: 0, sessionsCancelled: 0,
      price: { listPricePerSession: 1000, servicePerSession: 900, travelPerSession: 100, platformFeePerSession: 0, gstPerSession: 0, total: 1000 },
      creditUsed: 0, paymentMode: 'PREPAID', payment: { status: 'PAID', amount: 1000, paidAt: now },
      refund: { amount: 0, credit: 0, status: 'NONE' }, status: 'ACTIVE', expiresAt: new Date(now.getTime() + 30 * DAY),
      createdAt: now, updatedAt: now
    })).insertedId;
    made.plans.push(planId);
    const visitId = (await NurseBooking.collection.insertOne({
      patient, serviceProvider: provider, serviceType: 'WOUND_DRESSING', status, scheduledTime: '10:00',
      scheduledDate: new Date(now.getTime() - daysAgo * DAY), dispatch: { status: 'MATCHED' },
      marketplace: { plan: planId, slotKeys: [] }, pricing: { previousDues: 0 }, createdAt: now, updatedAt: now
    })).insertedId;
    made.visits.push(visitId);
    return { planId, visitId };
  }

  it('closes a confirmed visit 4 days old as a no-show and refunds the session in full', async () => {
    if (!db) return;
    const { planId, visitId } = await prepaidVisit(4, 'CONFIRMED');
    await plans.autoCloseNoShows(new Date());

    const visit = await NurseBooking.findById(visitId).lean();
    expect(visit.status).toBe('CANCELLED');
    expect(visit.cancellation).toMatchObject({ cancelledBy: 'SYSTEM', cancellationFee: 0 });
    expect(visit.cancellation.reason).toMatch(/did not come/);

    const plan = await CarePlan.findById(planId).lean();
    expect(plan.status).toBe('CANCELLED');
    expect(plan.refund).toMatchObject({ amount: 1000, status: 'PENDING' }); // nothing kept for the partner
    expect(plan.sessionsCompleted).toBe(0);

    const notices = await Notification.find({ 'metadata.bookingId': String(visitId) }).lean();
    expect(notices.map((n) => n.title).sort()).toEqual(['Visit closed', 'Visit closed as not done']);
  });

  it('never closes a visit that was started, nor one only 2 days old', async () => {
    if (!db) return;
    const started = await prepaidVisit(5, 'IN_PROGRESS');
    const recent = await prepaidVisit(2, 'ASSIGNED');
    await plans.autoCloseNoShows(new Date());
    expect((await NurseBooking.findById(started.visitId).lean()).status).toBe('IN_PROGRESS');
    expect((await NurseBooking.findById(recent.visitId).lean()).status).toBe('ASSIGNED');
    expect((await CarePlan.findById(started.planId).lean()).refund.status).toBe('NONE');
  });

  it('two sweeps at once close and refund the visit only once', async () => {
    if (!db) return;
    const { planId, visitId } = await prepaidVisit(6, 'EN_ROUTE');
    const now = new Date();
    await Promise.all([plans.autoCloseNoShows(now), plans.autoCloseNoShows(now)]);
    expect((await NurseBooking.findById(visitId).lean()).status).toBe('CANCELLED');
    const plan = await CarePlan.findById(planId).lean();
    expect(plan.refund.amount).toBe(1000);
    const notices = await Notification.countDocuments({ 'metadata.bookingId': String(visitId), title: 'Visit closed' });
    expect(notices).toBe(1);
  });

  it('runs as part of the care sweep', async () => {
    if (!db) return;
    const { visitId } = await prepaidVisit(3.5, 'REQUESTED');
    const result = await plans.sweep(new Date());
    expect(result.noShows).toBeGreaterThanOrEqual(1);
    expect((await NurseBooking.findById(visitId).lean()).status).toBe('CANCELLED');
  });
});
