/**
 * EC-DB-03: background schedulers run once per interval across all API
 * instances, not once per instance (real MongoDB).
 */
const mongoose = require('mongoose');
const JobLease = require('../../models/jobLease');
const { runExclusive, holdFor } = require('../../utils/exclusiveRun');

const RUN = Date.now();
const MIN = 60 * 1000;

describe('One server runs each background job (real MongoDB)', () => {
  let db = false;
  const name = (n) => `test-job-${RUN}-${n}`;

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      await JobLease.createIndexes();
      db = true;
    } catch (error) {
      console.warn(`Skipping exclusive-run tests: MongoDB unavailable (${error.message})`);
    }
  });

  afterAll(async () => {
    if (!db) return;
    await JobLease.deleteMany({ name: new RegExp(`^test-job-${RUN}`) });
    await mongoose.disconnect();
  });

  it('4 servers start the same job at once: it runs once', async () => {
    if (!db) return;
    let runs = 0;
    const job = async () => { runs += 1; await new Promise((r) => setTimeout(r, 30)); return 'done'; };
    const now = new Date();
    const out = await Promise.all([1, 2, 3, 4].map(() => runExclusive(name('a'), 5 * MIN, job, now)));
    expect(runs).toBe(1);
    expect(out.filter((o) => o.ran)).toEqual([{ ran: true, result: 'done' }]);
    expect(out.filter((o) => o.skipped)).toHaveLength(3);
  });

  it('within the interval nobody runs it again; after it, the next server does', async () => {
    if (!db) return;
    let runs = 0;
    const job = async () => { runs += 1; };
    const t0 = new Date();
    await runExclusive(name('b'), holdFor(5 * MIN), job, t0);
    await runExclusive(name('b'), holdFor(5 * MIN), job, new Date(t0.getTime() + 2 * MIN));
    expect(runs).toBe(1);
    await runExclusive(name('b'), holdFor(5 * MIN), job, new Date(t0.getTime() + 5 * MIN));
    expect(runs).toBe(2);
  });

  it('a failed run frees the lease so it can be tried again straight away', async () => {
    if (!db) return;
    const t0 = new Date();
    await expect(runExclusive(name('c'), 5 * MIN, async () => { throw new Error('boom'); }, t0)).rejects.toThrow('boom');
    expect((await JobLease.findOne({ name: name('c') }).lean()).lastError).toBe('boom');
    const again = await runExclusive(name('c'), 5 * MIN, async () => 'ok', new Date(t0.getTime() + 1000));
    expect(again).toEqual({ ran: true, result: 'ok' });
  });

  it('each scheduler goes through the lease, held for just under its interval', () => {
    jest.isolateModules(() => {
      const calls = [];
      jest.doMock('../../utils/exclusiveRun', () => ({ runExclusive: jest.fn(async (n, hold) => { calls.push([n, hold]); return { skipped: true }; }), holdFor: (ms) => Math.floor(ms * 0.9) }));
      const schedulers = [
        ['../../services/reconciliationScheduler', 'reconciliation', 5 * MIN],
        ['../../services/auditExportCleanupScheduler', 'audit-export-cleanup', 60 * MIN],
        ['../../services/auditLifecycleReportCleanupScheduler', 'audit-lifecycle-report-cleanup', 60 * MIN]
      ];
      return Promise.all(schedulers.map(([p]) => require(p).runOnce())).then(() => {
        expect(calls).toEqual(schedulers.map(([, n, interval]) => [n, Math.floor(interval * 0.9)]));
      });
    });
  });
});
