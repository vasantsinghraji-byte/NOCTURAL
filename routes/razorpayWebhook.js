/**
 * POST /api/v1/webhooks/razorpay — Razorpay's server calls this; no user login.
 * Off until RAZORPAY_WEBHOOK_SECRET is set. The raw body (kept by app.js for this
 * path only) is what the signature covers. See services/razorpayWebhookService.js.
 */
const express = require('express');
const webhook = require('../services/razorpayWebhookService');

const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    if (!req.rawBody) return res.status(400).json({ success: false, message: 'Send JSON' });
    const r = await webhook.handle(req.rawBody, req.get('x-razorpay-signature'));
    return res.status(r.status).json(r.body);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
