/**
 * What the API does with a promise that failed without anyone catching it.
 *
 * It used to shut the whole server down: one stray background error (a late
 * Razorpay or database reply, a notification that failed) dropped every
 * customer's request at once. A rejected promise doesn't leave the process in a
 * broken state, so it is logged and counted towards the error alert instead, and
 * the server keeps running. A real uncaught exception still restarts cleanly
 * (server.js), as Node advises.
 */
const logger = require('./logger');
const monitoring = require('./monitoring');

function onUnhandledRejection(reason) {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  try {
    // Logs it (with the stack), sends it to Sentry when set up, and alerts past the threshold.
    monitoring.trackError('unhandled_rejection', err, { serverKeptRunning: true });
  } catch {
    // Monitoring must never take the server down either.
    logger.error('Unhandled promise rejection (server kept running)', { error: err.message, stack: err.stack });
  }
}

module.exports = { onUnhandledRejection };
