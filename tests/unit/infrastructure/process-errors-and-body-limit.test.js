/**
 * EC-BE-01: a stray rejected promise is logged and alerted; the server keeps
 * serving everyone (it used to shut down). Uncaught exceptions still restart.
 * EC-BE-02: JSON bodies up to 100 KB are accepted (10 KB refused real requests);
 * bigger ones are still refused with 413.
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');

jest.mock('../../../utils/monitoring', () => ({ trackError: jest.fn(), triggerAlert: jest.fn(), trackEvent: jest.fn() }));
jest.mock('../../../utils/logger', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(), http: jest.fn(), logSecurity: jest.fn() }));

const monitoring = require('../../../utils/monitoring');
const logger = require('../../../utils/logger');
const { onUnhandledRejection } = require('../../../utils/processErrors');

describe('EC-BE-01: unhandled promise rejections', () => {
  let exit;
  beforeEach(() => { exit = jest.spyOn(process, 'exit').mockImplementation(() => undefined); });
  afterEach(() => exit.mockRestore());

  it('logs and alerts, and does not stop the server', () => {
    onUnhandledRejection(new Error('late Razorpay reply'));
    expect(monitoring.trackError).toHaveBeenCalledWith('unhandled_rejection', expect.objectContaining({ message: 'late Razorpay reply' }), { serverKeptRunning: true });
    expect(exit).not.toHaveBeenCalled();
  });

  it('copes with a reason that is not an Error, and with monitoring itself failing', () => {
    monitoring.trackError.mockImplementationOnce(() => { throw new Error('sentry down'); });
    expect(() => onUnhandledRejection('plain text reason')).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/kept running/), expect.objectContaining({ error: 'plain text reason' }));
    expect(exit).not.toHaveBeenCalled();
  });

  it('server.js wires it up and no longer shuts down on a rejection (uncaught exceptions still do)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../../server.js'), 'utf8');
    expect(src).toMatch(/process\.on\('unhandledRejection', onUnhandledRejection\)/);
    expect(src).not.toMatch(/gracefulShutdown\('UNHANDLED_REJECTION'\)/);
    expect(src).toMatch(/gracefulShutdown\('UNCAUGHT_EXCEPTION'\)/);
  });
});

describe('EC-BE-02: JSON body size', () => {
  const app = require('../../../app');
  const body = (bytes) => ({ items: [{ medicineId: 'x', quantity: 1 }], note: 'a'.repeat(bytes) });

  it('accepts a 20 KB JSON body (refused as too large before)', async () => {
    const res = await request(app).post('/api/v1/pharmacy/cart/plan').set('Content-Type', 'application/json').send(body(20 * 1024));
    expect(res.status).not.toBe(413);
  });

  it('still refuses a body over the limit with 413', async () => {
    const res = await request(app).post('/api/v1/pharmacy/cart/plan').set('Content-Type', 'application/json').send(body(150 * 1024));
    expect(res.status).toBe(413);
  });
});
