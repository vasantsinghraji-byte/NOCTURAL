/**
 * Express Application Configuration
 * Separated from server.js to allow importing in tests without starting the server
 */

const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const logger = require('./utils/logger');
const { resolveFrontendStaticDir, PUBLIC_RELATIVE_PATH } = require('./utils/frontendStatic');
const metricsRouter = require('./routes/admin/metrics');

// Enhanced security imports
const {
  globalRateLimiter,
  authRateLimiter,
  customerAuthRateLimiter,
  partnerAuthRateLimiter,
  hospitalWaitlistRateLimiter,
  passwordResetRateLimiter,
  apiRateLimiter,
  uploadRateLimiter,
  searchRateLimiter,
  paymentRateLimiter,
  strictRateLimiter,
  ddosProtection
} = require('./middleware/rateLimitEnhanced');

const {
  securityHeaders,
  corsConfig,
  detectSuspiciousRequests,
  fingerprintRequest,
  preventParameterPollution,
  enforceHTTPS
} = require('./middleware/security');

// Import API versioning
const { redirectToLatestVersion, getVersions } = require('./middleware/apiVersion');
const v1Routes = require('./routes/v1');
const { protect } = require('./middleware/auth');

// Import error handler
const errorHandler = require('./middleware/errorHandler');
const { NotFoundError } = require('./utils/errors');

// Request correlation ID, centralized request limits, and safe response wrapping
const requestId = require('./middleware/requestId');
const { MAX_CONTENT_LENGTH, JSON_BODY_LIMIT, bytesToExpressLimit } = require('./config/requestLimits');
const { wrapResponseMethod } = require('./utils/responseOverride');

const app = express();
app.set('case sensitive routing', true);

// Render and similar managed platforms terminate TLS and forward client IPs
// through X-Forwarded-* headers. express-rate-limit validates this setup and
// rejects proxied requests unless Express is configured to trust that proxy.
if (process.env.TRUST_PROXY === 'false') {
  app.set('trust proxy', false);
} else {
  app.set('trust proxy', 1);
}

// ============================================================================
// ENHANCED SECURITY MIDDLEWARE - Enterprise-Grade Protection
// ============================================================================

// Skip heavy middleware in test environment
const isTest = process.env.NODE_ENV === 'test';
const shouldApplyRateLimits = !isTest && process.env.RATE_LIMIT_ENABLED !== 'false';
const isHealthCheckPath = (req) => {
  const requestPath = (req.originalUrl || req.path || '').split('?')[0];
  return requestPath === '/api/v1/health' || requestPath === '/api/health';
};

// Request correlation ID — assign/propagate X-Request-Id before anything else so
// every downstream log and response carries a stable identifier.
app.use(requestId);

// 0. Global request timeout — prevent stalled requests from holding connections open
const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS) || 30000; // 30 seconds default
app.use((req, res, next) => {
  req.setTimeout(REQUEST_TIMEOUT_MS, () => {
    if (!res.headersSent) {
      logger.warn('Request timed out', { method: req.method, path: req.path, ip: req.ip });
      res.status(408).json({ success: false, message: 'Request timed out' });
    }
  });
  next();
});

// 1. CORS and preflight must run before redirects so browsers can complete
// same-origin POST/credentialed API requests behind production proxies.
const corsOptions = corsConfig();
const applyApiCors = (req, res, next) => {
  if (isHealthCheckPath(req)) {
    return next();
  }

  return cors(corsOptions)(req, res, (err) => {
    // A disallowed origin is a client error, not a server fault: answer 403
    // (the warning is already logged by corsConfig) instead of a 500 + error log.
    if (err && err.message === 'Not allowed by CORS') {
      return res.status(403).json({ success: false, message: 'Origin not allowed' });
    }
    return next(err);
  });
};
// Express 5 matches a RegExp use-mount against the FULL path, so the pattern
// needs the trailing `.*` — without it this layer matches nothing and every
// non-preflight API response silently loses its CORS headers.
app.use(/^\/api(?:\/|$).*/i, applyApiCors);
app.options(/^\/api(?:\/|$).*/i, applyApiCors);

// 2. Enforce HTTPS in production (redirect HTTP to HTTPS). Platform health
// probes (App Runner, ALB, Docker HEALTHCHECK) call the container over plain
// HTTP with no X-Forwarded-Proto, so a redirect there would mark it unhealthy.
if (!isTest) {
  app.use((req, res, next) => (isHealthCheckPath(req) ? next() : enforceHTTPS(req, res, next)));
}

// 3. Enhanced Security Headers (CSP, HSTS, X-Frame-Options, etc.)
app.use(securityHeaders());

// 3. DDoS Protection - IP-based request tracking with automatic blacklisting
if (!isTest) {
  app.use(ddosProtection);
}

// 4. Request fingerprinting for threat intelligence
if (!isTest) {
  app.use(fingerprintRequest);
}

// 5. Detect and block suspicious requests (SQL injection, XSS, etc.)
if (!isTest) {
  app.use(detectSuspiciousRequests);
}

// 6. Parameter pollution prevention
app.use(preventParameterPollution);

// 7. Global rate limiting (applies to all routes) - skip in tests
if (shouldApplyRateLimits) {
  app.use(globalRateLimiter);
}

// ============================================================================
// ENHANCED RATE LIMITING - Endpoint-Specific Protection (skip in tests)
// ============================================================================

if (shouldApplyRateLimits) {
  // API routes - General IP fallback safety net for public and authenticated APIs.
  app.use('/api/', apiRateLimiter);

  // Auth routes - Strict limits to prevent brute force attacks
  // Partners sign in on shared mobile-carrier IPs: 30 per IP, plus each account's own lock.
  app.use('/api/v1/auth/login', partnerAuthRateLimiter);
  app.use('/api/v1/auth/register', partnerAuthRateLimiter);
  // Google / phone OTP sign-in (brute-force and SMS-cost protection)
  app.use('/api/v1/auth/social', partnerAuthRateLimiter);
  app.use('/api/v1/auth/admin-mfa', authRateLimiter);
  // Customer sign-in had only the general API limit (750 per 15 min per IP).
  app.use('/api/v1/patients/login', customerAuthRateLimiter);
  app.use('/api/v1/patients/register', customerAuthRateLimiter);
  app.use('/api/v1/auth/password/reset', authRateLimiter);
  app.use('/api/v1/auth/password/check', authRateLimiter);
  app.use('/api/v1/hospital-waitlist', hospitalWaitlistRateLimiter);
  app.use('/api/v1/auth/forgot-password', passwordResetRateLimiter);
  app.use('/api/v1/auth/reset-password', passwordResetRateLimiter);

  // Authenticated user-scoped endpoints - authenticate before calculating the rate-limit key.
  app.use('/api/v1/uploads', protect, uploadRateLimiter);
  app.use('/api/v1/users/upload-document', protect, uploadRateLimiter);

  // Search endpoints - Prevent scraping by authenticated user instead of shared IP.
  app.use('/api/v1/duties/search', protect, searchRateLimiter);
  app.use('/api/v1/users/search', protect, searchRateLimiter);

  // Payment endpoints - Critical protection by authenticated user instead of shared IP.
  app.use('/api/v1/payments', protect, paymentRateLimiter);
  app.use('/api/v1/earnings', protect, paymentRateLimiter);
  // /payments above doesn't cover /payments-b2c (Express matches whole path segments).
  app.use('/api/v1/payments-b2c', paymentRateLimiter);

  // Admin routes - Strict rate limiting
  app.use('/api/v1/admin', strictRateLimiter);

  // Sensitive operations - Extra protection
  app.use('/api/v1/users/profile', strictRateLimiter);
  app.use('/api/v1/users/password', strictRateLimiter);
  app.use('/api/v1/security', strictRateLimiter);
}

// Reject oversized requests early — refuse to read bodies larger than allowed.
// MAX_CONTENT_LENGTH is sourced from config/requestLimits.js (env-overridable via
// MAX_CONTENT_LENGTH, default 10MB) so this global guard no longer rejects
// legitimate uploads that sit below the multer file-size cap.
app.use((req, res, next) => {
  const contentLength = parseInt(req.headers['content-length'], 10);
  if (contentLength && contentLength > MAX_CONTENT_LENGTH) {
    return res.status(413).json({ success: false, message: 'Request entity too large' });
  }
  next();
});

// Body parser with size limits
// Body size limit for JSON and forms (config/requestLimits.js, JSON_BODY_LIMIT).
// The Razorpay webhook's signature covers the raw body: keep it for that path only.
app.use(express.json({
  limit: bytesToExpressLimit(JSON_BODY_LIMIT),
  verify: (req, res, buf) => { if (req.originalUrl && req.originalUrl.startsWith('/api/v1/webhooks/razorpay')) req.rawBody = Buffer.from(buf); }
}));
app.use(express.urlencoded({ extended: true, limit: bytesToExpressLimit(JSON_BODY_LIMIT) }));

// Enhanced NoSQL injection sanitization
const { sanitizationMiddleware, detectMongoOperators } = require('./utils/sanitization');

// Apply sanitization to all requests
app.use(sanitizationMiddleware());

// Optional: Log detected injection attempts (for monitoring/alerting)
if (!isTest) {
  app.use((req, res, next) => {
    const operators = detectMongoOperators(req.body);

    if (operators.length > 0) {
      logger.warn('NoSQL injection attempt detected and blocked', {
        ip: req.ip,
        path: req.path,
        method: req.method,
        operators: operators.map(op => op.operator),
        userAgent: req.get('user-agent')
      });
    }

    next();
  });
}

// Response compression - reduces bandwidth usage
app.use(compression({
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  },
  level: 6,
  threshold: 1024
}));

// Request tracking middleware for analytics (skip in tests)
if (!isTest) {
  app.use((req, res, next) => {
    req.startTime = Date.now();

    // Wrap res.end so request metrics are recorded even if tracking throws,
    // rather than letting an error in the override break the response.
    wrapResponseMethod(res, 'end', {
      req,
      errorMessage: 'Request tracking failed',
      beforeCall: () => {
        req.responseTime = Date.now() - req.startTime;
        metricsRouter.recordRequest(req, res.statusCode === 429);
      }
    });

    next();
  });
}

// Optional: send browsers that open the API host to the Nabz website instead of
// the legacy Nocturnal pages (e.g. WEB_REDIRECT_URL=http://localhost:3000 in dev).
// Unset by default, so the legacy frontend and its contract tests are unchanged.
const WEB_REDIRECT_URL = (process.env.WEB_REDIRECT_URL || '').replace(/\/+$/, '');
if (/^https?:\/\/[^\s/]+$/i.test(WEB_REDIRECT_URL)) {
  const NABZ_PATHS = new Set(['/', '/login', '/signup', '/register', '/forgot-password', '/reset-password', '/pharmacy', '/book', '/plus', '/orders']);
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api') || !req.accepts('html')) return next();
    // Same page on the website when it exists there, otherwise its home page.
    const target = NABZ_PATHS.has(req.path) ? req.path : '/';
    return res.redirect(302, `${WEB_REDIRECT_URL}${target}`);
  });
}

// Prefer optimized frontend assets in production containers, but keep local/public fallback.
const frontendStaticDir = resolveFrontendStaticDir();
const publicStaticDir = path.resolve(__dirname, PUBLIC_RELATIVE_PATH);

app.get('/service-worker.js', (req, res, next) => {
  res.set({
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0'
  });

  // `root` keeps the dotfiles check to this file only, so a checkout inside a
  // hidden folder (e.g. .claude/worktrees) still serves it.
  res.sendFile('service-worker.js', { root: frontendStaticDir }, (error) => {
    if (error) {
      next(error);
    }
  });
});

app.use(express.static(frontendStaticDir));
if (frontendStaticDir !== publicStaticDir) {
  app.use(express.static(publicStaticDir));
}

// Compatibility for older/public links that pointed at a root registration page.
app.get('/register.html', (req, res) => {
  res.redirect(302, '/shared/register.html');
});

// Compatibility for older/public links that pointed at a root registration page.
app.get('/register.html', (req, res) => {
  res.redirect(302, '/shared/register.html');
});

// Authenticated file access middleware
const authenticatedFileAccess = require('./middleware/auth').protect;

// Legacy links must pass through stored-record authorization.
app.get('/uploads/*path', authenticatedFileAccess, (req, res) => {
  const pathParts = Array.isArray(req.params.path) ? req.params.path : [req.params.path];
  const key = pathParts.filter(Boolean).join('/');
  res.redirect(302, `/api/v1/uploads/file?key=${encodeURIComponent(key)}`);
});

// ============================================================================
// LEGAL DOCUMENTS - Publicly Accessible (Required for Indian Compliance)
// ============================================================================
const legalRoutes = require('./routes/legal');
app.use('/legal', legalRoutes);

// API version information endpoint
app.get('/api/versions', getVersions);

// Root API info
app.get('/api', (req, res) => {
  res.json({
    name: 'Nocturnal API',
    version: 'v1',
    documentation: '/api/versions',
    endpoints: {
      v1: '/api/v1',
      versions: '/api/versions',
      legal: '/legal'
    }
  });
});

// API Documentation - Swagger UI
// Disabled by default in test/production to avoid exposing an incomplete public
// API surface and to keep swagger-jsdoc's deprecated transitive URL parser out
// of normal startup. Set ENABLE_API_DOCS=true to mount it deliberately.
const shouldEnableApiDocs = process.env.ENABLE_API_DOCS === 'true' ||
  (!isTest && process.env.NODE_ENV !== 'production');

if (shouldEnableApiDocs) {
  const swaggerUi = require('swagger-ui-express');
  const swaggerSpec = require('./config/swagger');

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Nocturnal API Documentation'
  }));
}

// Redirect unversioned requests to latest version
app.use(redirectToLatestVersion);

// Mount versioned routes
app.use('/api/v1', v1Routes);

// Legacy health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Server is running',
    apiVersion: 'unversioned (legacy)',
    recommendation: 'Use /api/v1/health for versioned endpoint'
  });
});

// Unknown API routes answer in JSON like every other API error (apps parse
// the body; Express's default is an HTML page that echoes the path back).
app.use('/api', (req, res, next) => next(new NotFoundError('Endpoint')));

// Error handling (must be last)
app.use(errorHandler);

module.exports = app;
