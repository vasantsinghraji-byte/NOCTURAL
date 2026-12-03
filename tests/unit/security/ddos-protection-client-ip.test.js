/**
 * EC-BE-05: the flood guard counts per real visitor (the website's signed
 * forwarded IP), not per connection, so one busy minute can't block every
 * website visitor or a whole mobile-carrier IP. Forged forwarded IPs are ignored.
 */
jest.mock('../../../utils/logger', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }));
jest.mock('../../../utils/monitoring', () => ({ triggerAlert: jest.fn(), trackError: jest.fn() }));

const KEY = 'k'.repeat(48);

describe('flood guard', () => {
  let guard;
  const saved = process.env.PROXY_SHARED_SECRET;
  beforeAll(() => { process.env.PROXY_SHARED_SECRET = KEY; });
  afterAll(() => { if (saved === undefined) delete process.env.PROXY_SHARED_SECRET; else process.env.PROXY_SHARED_SECRET = saved; });
  beforeEach(() => {
    jest.isolateModules(() => { guard = require('../../../middleware/rateLimitEnhanced').createDdosProtection({ perMinute: 5, blockMs: 60000 }); });
  });

  // All website traffic arrives from the web server's address (req.ip).
  const req = (headers = {}) => ({ method: 'POST', path: '/api/v1/pharmacy/orders', ip: '172.31.0.9', get: (h) => headers[h.toLowerCase()] });
  const viaWebsite = (visitor) => req({ 'x-nabz-client-ip': visitor, 'x-nabz-proxy-key': KEY });
  const hit = (r) => {
    let status = 200;
    const res = { status: (s) => { status = s; return { json: () => undefined }; } };
    let passed = false;
    guard(r, res, () => { passed = true; });
    return passed ? 200 : status;
  };

  it('blocks one visitor past the limit, but not other website visitors behind the same web server', () => {
    for (let i = 0; i < 5; i += 1) expect(hit(viaWebsite('49.36.1.1'))).toBe(200);
    expect(hit(viaWebsite('49.36.1.1'))).toBe(403);
    expect(hit(viaWebsite('49.36.1.2'))).toBe(200);
    expect(hit(viaWebsite('49.36.1.3'))).toBe(200);
  });

  it('ignores a forged forwarded IP: unsigned requests count against their real address', () => {
    for (let i = 0; i < 5; i += 1) expect(hit(req({ 'x-nabz-client-ip': `1.2.3.${i}`, 'x-nabz-proxy-key': 'wrong' }))).toBe(200);
    expect(hit(req({ 'x-nabz-client-ip': '1.2.3.99', 'x-nabz-proxy-key': 'wrong' }))).toBe(403);
  });

  it('defaults to 600 a minute (a shared mobile network is not one attacker)', () => {
    let g;
    jest.isolateModules(() => { g = require('../../../middleware/rateLimitEnhanced').createDdosProtection(); });
    const r = viaWebsite('49.36.9.9');
    const res = { status: () => ({ json: () => undefined }) };
    let passed = 0;
    for (let i = 0; i < 600; i += 1) g(r, res, () => { passed += 1; });
    expect(passed).toBe(600);
    g(r, res, () => { passed += 1; });
    expect(passed).toBe(600);
  });
});
