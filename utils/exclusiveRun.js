/**
 * Run a background job on one server only.
 *
 * Every API instance (up to 4 on App Runner) starts the same background
 * schedulers. Without a lock each ran the job itself, so a 5-minute job ran up
 * to 4 times per 5 minutes. The first instance to take the lease runs it and
 * keeps the lease for `holdMs` (a little under the job's interval); the others
 * skip, so the job runs once per interval across all instances. If that server
 * dies, the lease simply runs out and another one takes over.
 */
const crypto = require('crypto');
const os = require('os');
const JobLease = require('../models/jobLease');

async function runExclusive(name, holdMs, fn, now = new Date()) {
  const owner = `${os.hostname()}:${process.pid}:${crypto.randomUUID()}`;
  let lease;
  try {
    lease = await JobLease.findOneAndUpdate(
      { name, $or: [{ until: null }, { until: { $lte: now } }] },
      { $set: { owner, until: new Date(now.getTime() + holdMs) } },
      { returnDocument: 'after', upsert: true }
    );
  } catch (err) {
    if (err && err.code === 11000) return { skipped: true }; // another server took it at the same moment
    throw err;
  }
  if (!lease || lease.owner !== owner) return { skipped: true };
  const started = Date.now();
  try {
    const result = await fn();
    await JobLease.updateOne({ name, owner }, { $set: { lastRunAt: now, lastDurationMs: Date.now() - started }, $unset: { lastError: 1 } }).catch(() => undefined);
    return { ran: true, result };
  } catch (err) {
    // Failed: let the next run (here or elsewhere) try again straight away.
    await JobLease.updateOne({ name, owner }, { $set: { until: new Date(), lastError: String(err.message || err).slice(0, 300) } }).catch(() => undefined);
    throw err;
  }
}

/** Lease time for a job that runs every `intervalMs`: just under one interval. */
const holdFor = (intervalMs) => Math.max(1000, Math.floor(intervalMs * 0.9));

module.exports = { runExclusive, holdFor };
