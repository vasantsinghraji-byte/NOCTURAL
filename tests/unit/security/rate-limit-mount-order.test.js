const fs = require('fs');
const path = require('path');

describe('rate limiter mount order', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'app.js'), 'utf8');

  it('mounts user scoped upload, search, and payment limiters after authentication', () => {
    expect(appSrc).toContain("const { protect } = require('./middleware/auth');");
    expect(appSrc).toContain("app.use('/api/v1/uploads', protect, uploadRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/users/upload-document', protect, uploadRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/duties/search', protect, searchRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/users/search', protect, searchRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/payments', protect, paymentRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/earnings', protect, paymentRateLimiter)");
    // EC-PAY-04: /payments doesn't cover /payments-b2c, so it has its own mount.
    expect(appSrc).toContain("app.use('/api/v1/payments-b2c', paymentRateLimiter)");
  });

  it('keeps public authentication and waitlist limiters before route handlers without requiring protect', () => {
    // Partner sign-in: 30 per IP for shared mobile networks (EC-BE-05); each account still locks itself.
    expect(appSrc).toContain("app.use('/api/v1/auth/login', partnerAuthRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/auth/register', partnerAuthRateLimiter)");
    // Admin second step and password checks keep the strict limit.
    expect(appSrc).toContain("app.use('/api/v1/auth/admin-mfa', authRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/auth/password/check', authRateLimiter)");
    expect(appSrc).toContain("app.use('/api/v1/hospital-waitlist', hospitalWaitlistRateLimiter)");
    expect(appSrc).not.toContain("app.use('/api/v1/auth/login', protect, authRateLimiter)");
  });
});
