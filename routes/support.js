/**
 * Support routes (/api/v1/support): "Call me back" for customers and the
 * admin queue that works them.
 */
const express = require('express');
const { body, param, query } = require('express-validator');
const { validate } = require('../middleware/validation');
const { protect, authorize, requireRecentAuth } = require('../middleware/auth');
const { adminSection } = require('../middleware/adminAccess');
const { protectBoth } = require('../middleware/patientAuth');
const supportService = require('../services/supportService');
const CallbackRequest = require('../models/callbackRequest');

const router = express.Router();
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (error) {
    next(error);
  }
};
const patient = [protectBoth, authorize('patient')];
// Admin endpoints: the admin section each belongs to (constants/adminAccess.js).
const area = (section) => [protect, adminSection(section)];
const areaSensitive = (section) => [...area(section), requireRecentAuth];
const pid = (req) => req.user._id || req.user.id;

router.post(
  '/callback',
  patient,
  [
    body('topic').optional().isIn(CallbackRequest.TOPICS),
    body('note').optional().isString().isLength({ max: 300 }),
    body('language').optional().isIn(['en', 'hi']),
    body('context.kind').optional().isIn(['VISIT', 'PLAN', 'LAB_ORDER', 'PHARMACY_ORDER']),
    body('context.id').optional().isMongoId()
  ],
  validate,
  wrap(async (req, res) => {
    const r = await supportService.requestCallback(pid(req), req.body);
    res.status(r.existing ? 200 : 201).json({ success: true, ...r });
  })
);

router.get('/callback', patient, wrap(async (req, res) => {
  res.json({ success: true, request: await supportService.myOpenCallback(pid(req)) });
}));

// ── Help tickets (customer) ───────────────────────────────────────────────
const SupportTicket = require('../models/supportTicket');
const ticketService = require('../services/supportTicketService');
const { uploadTicketPhoto } = require('../middleware/upload');
const storageConfig = require('../config/storage');

// A photo of the damaged or wrong item; returns the key to send with the ticket.
router.post('/tickets/photos', patient, uploadTicketPhoto, wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Add a photo (field name: "ticketPhoto")' });
  const stored = storageConfig.toStoredFile(req.file);
  return res.status(201).json({ success: true, key: stored.key });
}));

router.post(
  '/tickets',
  patient,
  [
    body('category').isIn(SupportTicket.CATEGORIES),
    body('context.kind').isIn(SupportTicket.CONTEXT_KINDS),
    body('context.id').isMongoId(),
    body('items').optional().isArray({ max: 50 }),
    body('items.*.medicine').optional().isMongoId(),
    body('items.*.quantity').optional().isInt({ min: 1, max: 100 }),
    body('description').optional().isString().isLength({ max: 1000 }),
    body('photos').optional().isArray({ max: ticketService.MAX_PHOTOS }),
    body('photos.*').optional().isString().isLength({ max: 512 })
  ],
  validate,
  wrap(async (req, res) => {
    const r = await ticketService.create(pid(req), req.body);
    res.status(r.existing ? 200 : 201).json({ success: true, ...r });
  })
);

router.get('/tickets', patient, [query('contextId').optional().isMongoId()], validate, wrap(async (req, res) => {
  res.json({ success: true, tickets: await ticketService.listMine(pid(req), { contextId: req.query.contextId }) });
}));

router.get('/tickets/:id', patient, [param('id').isMongoId()], validate, wrap(async (req, res) => {
  res.json({ success: true, ticket: await ticketService.getMine(pid(req), req.params.id) });
}));

router.post('/tickets/:id/messages', patient, [param('id').isMongoId(), body('text').isString().isLength({ min: 1, max: 1000 })], validate, wrap(async (req, res) => {
  res.json({ success: true, ticket: await ticketService.reply(pid(req), req.params.id, req.body.text) });
}));

router.post('/tickets/:id/close', patient, [param('id').isMongoId(), body('rating').optional().isInt({ min: 1, max: 5 })], validate, wrap(async (req, res) => {
  res.json({ success: true, ticket: await ticketService.closeMine(pid(req), req.params.id, req.body) });
}));

// ── Support Desk (admin) ──────────────────────────────────────────────────
const desk = require('../services/supportDeskService');
const SupportAction = require('../models/supportAction');
const liveBoard = require('../services/liveBoardService');

router.get('/admin/tickets', area('support'),
  [query('status').optional().isIn([...SupportTicket.STATUSES, 'ALL']), query('mine').optional().isBoolean(), query('overdue').optional().isBoolean()],
  validate,
  wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, ...(await desk.listTickets(req.user, { status: req.query.status || 'OPEN', mine: req.query.mine === 'true', overdue: req.query.overdue === 'true' })) });
  }));

router.get('/admin/tickets/:id', area('support'), [param('id').isMongoId()], validate, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, ...(await desk.ticketDetail(req.user, req.params.id)) });
}));

router.post('/admin/tickets/:id/reply', area('support'),
  [param('id').isMongoId(), body('text').isString().isLength({ min: 1, max: 1000 }), body('internal').optional().isBoolean(), body('status').optional().isIn(['IN_PROGRESS', 'WAITING_CUSTOMER'])],
  validate,
  wrap(async (req, res) => { res.json({ success: true, ...(await desk.reply(req.user, req.params.id, req.body, req)) }); }));

router.post('/admin/tickets/:id/assign', area('support'), [param('id').isMongoId()], validate, wrap(async (req, res) => {
  res.json({ success: true, ...(await desk.assignToMe(req.user, req.params.id)) });
}));

router.post('/admin/tickets/:id/resolve', area('support'),
  [param('id').isMongoId(), body('kind').isIn(desk.RESOLUTION_KINDS), body('note').optional().isString().isLength({ max: 300 }), body('close').optional().isBoolean()],
  validate,
  wrap(async (req, res) => { res.json({ success: true, ...(await desk.resolve(req.user, req.params.id, req.body, req)) }); }));

// A phone number, to call the customer, store or rider: fresh sign-in, recorded.
router.post('/admin/tickets/:id/reveal', areaSensitive('support'), [param('id').isMongoId(), body('who').isIn(['customer', 'store', 'rider'])], validate, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, ...(await desk.reveal(req.user, req.params.id, req.body.who, req)) });
}));

// A photo the customer attached (private file, short-lived link), recorded.
router.get('/admin/tickets/:id/photos/:n', area('support'), [param('id').isMongoId(), param('n').isInt({ min: 0, max: 9 })], validate, wrap(async (req, res) => {
  const key = await desk.photoKey(req.user, req.params.id, req.params.n, req);
  res.set('Cache-Control', 'private, no-store');
  if (storageConfig.USE_CLOUD) {
    const url = await storageConfig.getSignedUrl(key, 300);
    if (!url) return res.status(404).json({ success: false, message: 'Photo not found' });
    return res.redirect(302, url);
  }
  return res.sendFile(storageConfig.resolveLocalFile(key));
}));

// Cancel, change rider, move store, refund, Nabz credit: fresh sign-in; limits per order.
router.post('/admin/orders/:id/actions', areaSensitive('support'),
  [
    param('id').isMongoId(),
    body('kind').isIn(SupportAction.KINDS),
    body('amount').optional().isFloat({ min: 1, max: 50000 }),
    body('reason').isString().isLength({ min: 5, max: 300 }),
    body('ticketId').optional().isMongoId()
  ],
  validate,
  wrap(async (req, res) => {
    const r = await desk.act(req.user, req.params.id, req.body, req);
    res.status(r.status === 'PENDING_APPROVAL' ? 202 : 200).json({ success: true, ...r });
  }));

router.get('/admin/approvals', area('support'), wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, approvals: await desk.pendingApprovals(req.user) });
}));

router.post('/admin/approvals/:id', areaSensitive('support'),
  [param('id').isMongoId(), body('approve').isBoolean(), body('note').optional().isString().isLength({ max: 280 })],
  validate,
  wrap(async (req, res) => { res.json({ success: true, ...(await desk.decide(req.user, req.params.id, req.body, req)) }); }));

// Live board: orders and requests that need a person now.
router.get('/admin/board', area('support'), wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, ...(await liveBoard.alarms()) });
}));

router.get('/admin/callbacks', area(["support","care"]), [query('status').optional().isIn([...CallbackRequest.STATUSES, 'ALL'])], validate, wrap(async (req, res) => {
  res.json({ success: true, requests: await supportService.adminList({ status: req.query.status || 'OPEN' }) });
}));

// Showing a customer's number needs a fresh sign-in, and is recorded.
router.post('/admin/callbacks/:id/reveal', area(["support","care"]), requireRecentAuth, [param('id').isMongoId()], validate, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, ...(await supportService.adminReveal(pid(req), req.params.id)) });
}));

router.put('/admin/callbacks/:id', area(["support","care"]),
  [param('id').isMongoId(), body('status').isIn(['OPEN', 'CALLED', 'CLOSED']), body('outcome').optional().isString().isLength({ max: 300 })],
  validate,
  wrap(async (req, res) => {
    res.json({ success: true, request: await supportService.adminUpdate(pid(req), req.params.id, req.body) });
  })
);

module.exports = router;
