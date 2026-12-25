const securityAuditService = require('./securityAuditService');
const operationalMetrics = require('../utils/operationalMetrics');
const monitoring = require('../utils/monitoring');

const { runExclusive, holdFor } = require('../utils/exclusiveRun');
let intervalId = null;
let running = false;

// One server per interval runs it (utils/exclusiveRun.js); the others skip.
const intervalOf = () => Number(process.env.AUDIT_EXPORT_CLEANUP_INTERVAL_MS) || 60 * 60 * 1000;

async function runOnce() {
  return runExclusive('audit-export-cleanup', holdFor(intervalOf()), work).catch(() => undefined);
}

async function work() {
  if (running) return;
  running = true;
  try {
    await securityAuditService.cleanupExpiredExports();
    await securityAuditService.cleanupOverageQuarantinedExports();
    await securityAuditService.processPendingRetries();
    await securityAuditService.updateQuarantineSlaMetrics();
    operationalMetrics.increment('security_audit_export_cleanup_runs_total');
  } catch (error) {
    operationalMetrics.increment('security_audit_export_cleanup_failures_total');
    monitoring.trackError('security_audit_export_cleanup', error);
  } finally {
    running = false;
  }
}

function start() {
  if (intervalId || process.env.AUDIT_EXPORT_CLEANUP_ENABLED === 'false') return;
  const intervalMs = Number(process.env.AUDIT_EXPORT_CLEANUP_INTERVAL_MS) || 60 * 60 * 1000;
  runOnce();
  intervalId = setInterval(runOnce, intervalMs);
  if (typeof intervalId.unref === 'function') intervalId.unref();
}

function stop() {
  if (intervalId) clearInterval(intervalId);
  intervalId = null;
}

module.exports = { runOnce, start, stop };
