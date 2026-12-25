/**
 * Pharmacy Marketplace Routes  (mounted at /api/v1/pharmacy)
 *
 * Public browse (storefront SSR) · patient orders · vendor dashboard · admin.
 */

const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { validate } = require('../middleware/validation');
const { adminSection } = require('../middleware/adminAccess');
const { protect, authorize, requireRecentAuth } = require('../middleware/auth');
const { protectPatient } = require('../middleware/patientAuth');
const idempotency = require('../middleware/idempotency');
const replayRules = require('../utils/replayRules');
const { uploadPrescription, uploadMedicinePhoto } = require('../middleware/upload');
const {
  PHARMACY_ORDER_STATUSES,
  PHARMACY_REJECTION_REASONS,
  PHARMACY_VENDOR_STATUSES,
  MEDICINE_FORMS,
  MEDICINE_SCHEDULE_TYPES,
  MEDICINE_CATEGORIES,
  ZONE_STRESS_LEVELS
} = require('../constants/enums');
const ctrl = require('../controllers/pharmacyController');

// ── Validation ────────────────────────────────────────────────────────────

const nearbyValidation = [
  query('lat').notEmpty().withMessage('lat is required').isFloat({ min: -90, max: 90 }),
  query('lng').notEmpty().withMessage('lng is required').isFloat({ min: -180, max: 180 }),
  query('radiusKm').optional().isFloat({ min: 0.5, max: 50 })
];

const createOrderValidation = [
  body('vendorId').notEmpty().isMongoId().withMessage('Valid vendorId is required'),
  body('items').isArray({ min: 1 }).withMessage('At least one item is required'),
  body('items.*.medicineId').isMongoId().withMessage('Each item needs a valid medicineId'),
  body('items.*.quantity').isInt({ min: 1, max: 100 }).withMessage('Each item needs quantity 1-100'),
  body('deliveryAddress.line1').trim().notEmpty().withMessage('Delivery address line1 is required'),
  body('deliveryAddress.pincode').trim().matches(/^\d{6}$/).withMessage('Valid 6-digit pincode required'),
  body('deliveryAddress.contactName').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }),
  body('deliveryAddress.contactPhone').optional({ values: 'falsy' }).matches(/^(\+?91)?[6-9]\d{9}$/).withMessage('Enter a valid mobile number for the recipient'),
  body('prescriptionKey').optional().isString().trim().isLength({ min: 1, max: 512 }).withMessage('prescriptionKey must be the key returned by POST /prescriptions'),
  body('paymentMode').optional().isIn(['PREPAID', 'COD']),
  body('quotedSubtotal').optional().isFloat({ min: 0 }).withMessage('quotedSubtotal must be the items total shown to the customer'),
  body('couponCode').optional({ nullable: true }).isString().trim().isLength({ max: 30 }).withMessage('That code is not valid')
];

const addItemsValidation = [
  body('items').isArray({ min: 1, max: 50 }).withMessage('Add at least one item'),
  body('items.*.medicineId').isMongoId().withMessage('Each item needs a valid medicineId'),
  body('items.*.quantity').isInt({ min: 1, max: 100 }).withMessage('Each item needs quantity 1-100'),
  body('prescriptionKey').optional().isString().trim().isLength({ min: 1, max: 512 }).withMessage('prescriptionKey must be the key returned by POST /prescriptions')
];

const availabilityValidation = [
  query('lat').notEmpty().withMessage('lat is required').isFloat({ min: -90, max: 90 }),
  query('lng').notEmpty().withMessage('lng is required').isFloat({ min: -180, max: 180 }),
  query('quantity').optional().isInt({ min: 1, max: 100 })
];

const cartPlanValidation = [
  body('lat').notEmpty().isFloat({ min: -90, max: 90 }).withMessage('lat is required'),
  body('lng').notEmpty().isFloat({ min: -180, max: 180 }).withMessage('lng is required'),
  body('items').isArray({ min: 1, max: 50 }).withMessage('1-50 items are required'),
  body('items.*.medicineId').isMongoId().withMessage('Each item needs a valid medicineId'),
  body('items.*.quantity').isInt({ min: 1, max: 100 }).withMessage('Each item needs quantity 1-100')
];

const markUnavailableValidation = [
  body('medicineIds').isArray({ min: 1, max: 50 }).withMessage('medicineIds must list the missing items'),
  body('medicineIds.*').isMongoId().withMessage('Invalid medicine id'),
  body('reason').optional().isString().trim().isLength({ max: 200 })
];

const confirmInventoryValidation = [
  body('medicineIds').optional().isArray({ max: 500 }),
  body('medicineIds.*').optional().isMongoId()
];

const orderStatusValidation = [
  body('status').notEmpty().isIn(PHARMACY_ORDER_STATUSES).withMessage('Invalid order status'),
  body('note').optional().trim().isLength({ max: 500 }),
  body('reasonCode').optional().isIn(PHARMACY_REJECTION_REASONS).withMessage('Invalid rejection reason'),
  body('unavailableMedicineIds').optional().isArray({ max: 50 }),
  body('unavailableMedicineIds.*').optional().isMongoId(),
  body('deliveryCode').optional().isString().isLength({ max: 8 }),
  body('deliveredWithoutCodeReason').optional().isString().trim().isLength({ max: 200 })
];

const inventoryValidation = [
  body('medicineId').notEmpty().isMongoId().withMessage('Valid medicineId is required'),
  body('mrp').notEmpty().isFloat({ min: 0 }),
  body('sellingPrice').notEmpty().isFloat({ min: 0 }),
  body('stockQty').optional().isInt({ min: 0 }),
  body('isAvailable').optional().isBoolean(),
  body('lowStockThreshold').optional().isInt({ min: 0, max: 1000 })
];

// Shop settings the owner can change (the service also allow-lists the keys).
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const vendorProfileValidation = [
  body('isOpen').optional().isBoolean(),
  body('acceptsPrescriptionOrders').optional().isBoolean(),
  body('operatingHours').optional().isArray({ max: 7 }),
  body('operatingHours.*.day').optional().isIn(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']),
  body('operatingHours.*.open').optional({ values: 'falsy' }).matches(HHMM).withMessage('Opening time must look like 09:00'),
  body('operatingHours.*.close').optional({ values: 'falsy' }).matches(HHMM).withMessage('Closing time must look like 21:00'),
  body('operatingHours.*.isClosed').optional().isBoolean(),
  body('serviceRadiusKm').optional().isFloat({ min: 0.5, max: 20 }).withMessage('Delivery distance must be 0.5 to 20 km'),
  body('deliveryFee').optional().isFloat({ min: 0, max: 200 }).withMessage('Delivery fee must be ₹0 to ₹200'),
  body('minOrderValue').optional().isFloat({ min: 0, max: 5000 }).withMessage('Minimum order must be ₹0 to ₹5000'),
  body('avgPreparationMinutes').optional().isInt({ min: 5, max: 120 }).withMessage('Packing time must be 5 to 120 minutes'),
  body('contactPhone').optional({ values: 'falsy' }).matches(/^[6-9]\d{9}$/).withMessage('Enter a 10-digit mobile number'),
  body('contactEmail').optional({ values: 'falsy' }).isEmail().withMessage('Enter a valid email')
];

const medicineValidation = [
  body('name').trim().notEmpty().withMessage('Medicine name is required'),
  body('form').optional().isIn(MEDICINE_FORMS),
  body('scheduleType').optional().isIn(MEDICINE_SCHEDULE_TYPES),
  body('category').optional().isIn(MEDICINE_CATEGORIES),
  body('referenceMrp').optional().isFloat({ min: 0 }),
  body('packUnits').optional().isInt({ min: 1 }),
  body('maxQtyPerOrder').optional().isInt({ min: 1 }),
  body('coldChain').optional().isBoolean(),
  body('isBanned').optional().isBoolean(),
  body('isDiscontinued').optional().isBoolean(),
  body('barcodes').optional().isArray({ max: 20 })
];

const verifyPaymentValidation = [
  body('razorpay_order_id').isString().trim().notEmpty().withMessage('razorpay_order_id is required'),
  body('razorpay_payment_id').isString().trim().notEmpty().withMessage('razorpay_payment_id is required'),
  body('razorpay_signature').isString().trim().notEmpty().withMessage('razorpay_signature is required')
];

const paymentFailureValidation = [
  body('reason').optional().isString().trim().isLength({ max: 300 })
];

const vendorStatusValidation = [
  body('status').notEmpty().isIn(PHARMACY_VENDOR_STATUSES).withMessage('Invalid vendor status')
];

const zoneBoundaryValidation = (field) => [
  body(`${field}.type`).isIn(['Polygon', 'MultiPolygon']).withMessage('boundary must be a GeoJSON Polygon or MultiPolygon'),
  body(`${field}.coordinates`).isArray({ min: 1 }).withMessage('boundary.coordinates must be an array of rings')
];

const createZoneValidation = [
  body('code').trim().matches(/^[A-Za-z0-9_-]{2,40}$/).withMessage('code: 2-40 chars A-Z, 0-9, _ or -'),
  body('name').trim().notEmpty().isLength({ max: 120 }),
  body('city').trim().notEmpty(),
  ...zoneBoundaryValidation('boundary'),
  body('maxLastMileKm').optional().isFloat({ min: 0.5, max: 50 })
];

const updateZoneValidation = [
  body('name').optional().trim().notEmpty().isLength({ max: 120 }),
  body('isActive').optional().isBoolean(),
  body('maxLastMileKm').optional().isFloat({ min: 0.5, max: 50 }),
  body('stress.level').optional().isIn(ZONE_STRESS_LEVELS),
  body('stress.radiusMultiplier').optional().isFloat({ min: 0.1, max: 1 }),
  body('stress.reason').optional().isString().isLength({ max: 200 }),
  body('stress.until').optional().isISO8601(),
  body('boundary').optional().isObject(),
  body('boundary.type').optional().isIn(['Polygon', 'MultiPolygon'])
];

const mongoIdParam = (name) => [param(name).isMongoId().withMessage(`Invalid ${name}`)];

const batchValidation = [
  body('medicineId').isMongoId().withMessage('Valid medicineId is required'),
  body('batchNumber').isString().trim().isLength({ min: 1, max: 40 }).withMessage('batchNumber is required'),
  body('expiryDate').isISO8601().withMessage('expiryDate must be a date'),
  body('qty').isInt({ min: 1, max: 100000 }),
  body('mrp').optional().isFloat({ min: 0 }),
  body('sellingPrice').optional().isFloat({ min: 0 })
];

const verifyRxValidation = [
  body('prescriberName').isString().trim().isLength({ min: 3, max: 120 }),
  body('prescriberRegistrationNumber').isString().trim().isLength({ min: 3, max: 60 }),
  body('prescriberAddress').optional().isString().trim().isLength({ max: 200 }),
  body('prescribedOn').isISO8601().withMessage('prescribedOn must be a date')
];

const registerValidation = [
  query('from').optional().isISO8601(),
  query('to').optional().isISO8601(),
  query('format').optional().isIn(['json', 'csv'])
];

const splitCheckoutValidation = [
  body('groups').isArray({ min: 2, max: 5 }).withMessage('groups must list 2+ pharmacies'),
  body('groups.*.vendorId').isMongoId(),
  body('groups.*.items').isArray({ min: 1, max: 50 }),
  body('groups.*.items.*.medicineId').isMongoId(),
  body('groups.*.items.*.quantity').isInt({ min: 1, max: 100 }),
  body('groups.*.quotedSubtotal').optional().isFloat({ min: 0 }),
  body('deliveryAddress.line1').trim().notEmpty().withMessage('Delivery address line1 is required'),
  body('deliveryAddress.pincode').trim().matches(/^\d{6}$/).withMessage('Valid 6-digit pincode required'),
  body('deliveryAddress.contactName').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }),
  body('deliveryAddress.contactPhone').optional({ values: 'falsy' }).matches(/^(\+?91)?[6-9]\d{9}$/).withMessage('Enter a valid mobile number for the recipient'),
  body('prescriptionKey').optional().isString().trim().isLength({ min: 1, max: 512 }),
  body('paymentMode').optional().isIn(['COD', 'PREPAID'])
];

// Stock files from billing software: raw CSV, bigger than the 10 kb JSON cap.
const csvBody = express.text({ type: ['text/csv', 'text/plain', 'application/csv'], limit: '1mb' });

// ══ Public browse (no auth — powers storefront SSR) ═══════════════════════

router.get('/vendors/nearby', nearbyValidation, validate, ctrl.getNearbyVendors);
router.get('/medicines/search', ctrl.searchMedicines);
// Catalogue pack photos are public, like the catalogue itself.
router.get('/medicine-photos/:id/:token', mongoIdParam('id'), param('token').matches(/^[A-Za-z0-9_-]{8,600}$/), validate, ctrl.getMedicinePhoto);
router.get('/medicines/:id/availability', mongoIdParam('id'), availabilityValidation, validate, ctrl.getMedicineAvailability);
router.post('/cart/plan', cartPlanValidation, validate, ctrl.planCart);
router.get('/vendors/:vendorId', mongoIdParam('vendorId'), validate, ctrl.getVendorStorefront);
// Whether online payment is available + the publishable Razorpay key id.
router.get('/payment-options', ctrl.getPaymentOptions);

// ══ Vendor dashboard (role: pharmacy_vendor) ══════════════════════════════

router.get('/vendor/orders', protect, authorize('pharmacy_vendor'), ctrl.listVendorOrders);
router.get('/vendor/orders/:id', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), validate, ctrl.getOrder);
router.get('/vendor/orders/:id/prescription', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), validate, ctrl.getPrescription);
router.get('/vendor/orders/:id/prescription/link', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), validate, ctrl.getPrescriptionLink);
router.patch('/vendor/orders/:id/status', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), orderStatusValidation, validate, ctrl.updateOrderStatus);
router.post('/vendor/orders/:id/items/unavailable', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), markUnavailableValidation, validate, ctrl.markItemsUnavailable);
// Substitution with the customer's consent (services/pharmacySubstitutionService.js).
const substitution = () => require('../services/pharmacySubstitutionService');
const wrapSub = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (err) { next(err); } };
router.get('/vendor/orders/:id/substitutes', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), query('medicineId').isMongoId(), validate, wrapSub(async (req, res) => {
  res.json({ success: true, substitutes: await substitution().candidates(req.user.pharmacyVendor, req.params.id, req.query.medicineId) });
}));
router.post('/vendor/orders/:id/substitutions', protect, authorize('pharmacy_vendor'), mongoIdParam('id'),
  body('medicineId').isMongoId(), body('substituteId').isMongoId(), body('note').optional().isString().isLength({ max: 200 }), validate,
  wrapSub(async (req, res) => {
    const order = await substitution().propose(req.params.id, { vendorId: req.user.pharmacyVendor, actorUserId: req.user._id, ...req.body });
    res.status(201).json({ success: true, order });
  }));
router.post('/orders/:id/substitutions/:medicineId', protectPatient, mongoIdParam('id'), param('medicineId').isMongoId(), body('accept').isBoolean(), validate,
  wrapSub(async (req, res) => {
    const order = await substitution().respond(req.params.id, req.params.medicineId, req.body.accept === true || req.body.accept === 'true', { patientId: req.user._id || req.user.id });
    res.json({ success: true, order });
  }));
router.get('/vendor/inventory', protect, authorize('pharmacy_vendor'),
  query('q').optional().isString().isLength({ max: 60 }), query('filter').optional().isIn(['all', 'low', 'out', 'expiring', 'hidden']),
  query('page').optional().isInt({ min: 1 }), query('limit').optional().isInt({ min: 1, max: 100 }), validate, ctrl.listInventory);
// Store management: the day at a glance, shop settings and the sales statement.
router.get('/vendor/today', protect, authorize('pharmacy_vendor'), ctrl.vendorToday);
router.get('/vendor/profile', protect, authorize('pharmacy_vendor'), ctrl.getVendorProfile);
router.get('/vendor/earnings', protect, authorize('pharmacy_vendor'), query('days').optional().isInt({ min: 1, max: 90 }), validate, ctrl.vendorEarnings);
router.post('/vendor/inventory/confirm', protect, authorize('pharmacy_vendor'), confirmInventoryValidation, validate, ctrl.confirmInventory);
router.get('/vendor/inventory/batches', protect, authorize('pharmacy_vendor'), ctrl.listBatches);
router.post('/vendor/inventory/batches', protect, authorize('pharmacy_vendor'), batchValidation, validate, ctrl.receiveBatch);
router.patch('/vendor/inventory/batches/:batchId', protect, authorize('pharmacy_vendor'), mongoIdParam('batchId'), body('qty').isInt({ min: 0, max: 100000 }), validate, ctrl.setBatchCount);
router.post('/vendor/inventory/import', protect, authorize('pharmacy_vendor'), csvBody, ctrl.importInventory);
router.get('/vendor/inventory/imports/:importId', protect, authorize('pharmacy_vendor'), mongoIdParam('importId'), validate, ctrl.getImport);
router.post('/vendor/inventory/imports/:importId/rows/:line', protect, authorize('pharmacy_vendor'), mongoIdParam('importId'), param('line').isInt({ min: 1 }), body('medicineId').optional().isMongoId(), body('skip').optional().isBoolean(), validate, ctrl.resolveImportRow);
router.post('/vendor/orders/:id/prescription/verify', protect, authorize('pharmacy_vendor'), mongoIdParam('id'), verifyRxValidation, validate, ctrl.verifyPrescription);
router.get('/vendor/register/h1', protect, authorize('pharmacy_vendor'), registerValidation, validate, ctrl.vendorH1Register);
router.get('/vendor/demand', protect, authorize('pharmacy_vendor'), query('days').optional().isInt({ min: 1, max: 90 }), validate, ctrl.vendorDemand);
router.put('/vendor/inventory', protect, authorize('pharmacy_vendor'), inventoryValidation, validate, ctrl.upsertInventory);
router.patch('/vendor/profile', protect, authorize('pharmacy_vendor'), vendorProfileValidation, validate, ctrl.updateVendorProfile);

// ══ Admin (role: admin / platform_admin) ══════════════════════════════════

router.get('/admin/vendors', protect, adminSection('vendors', { legacyAdmin: true }), ctrl.adminListVendors);
router.post('/admin/vendors', protect, adminSection('vendors', { legacyAdmin: true }), requireRecentAuth, ctrl.adminCreateVendor);
router.patch('/admin/vendors/:id/status', protect, adminSection('vendors', { legacyAdmin: true }), requireRecentAuth, mongoIdParam('id'), vendorStatusValidation, validate, ctrl.adminSetVendorStatus);
router.get('/admin/orders/:id/prescription', protect, adminSection('vendors', { legacyAdmin: true }), mongoIdParam('id'), validate, ctrl.getPrescription);
router.get('/admin/zones', protect, adminSection('vendors', { legacyAdmin: true }), ctrl.adminListZones);
router.post('/admin/zones', protect, adminSection('vendors', { legacyAdmin: true }), createZoneValidation, validate, ctrl.adminCreateZone);
router.patch('/admin/zones/:id', protect, adminSection('vendors', { legacyAdmin: true }), mongoIdParam('id'), updateZoneValidation, validate, ctrl.adminUpdateZone);
router.get('/admin/medicines', protect, adminSection('medicines', { legacyAdmin: true }), ctrl.adminListMedicines);
router.post('/admin/medicines', protect, adminSection('medicines', { legacyAdmin: true }), medicineValidation, validate, ctrl.adminCreateMedicine);
router.patch('/admin/medicines/:id', protect, adminSection('medicines', { legacyAdmin: true }), mongoIdParam('id'), validate, ctrl.adminUpdateMedicine);
router.post('/admin/medicines/:id/photos', protect, adminSection('medicines', { legacyAdmin: true }), mongoIdParam('id'), validate, uploadMedicinePhoto, ctrl.adminAddMedicinePhoto);
router.delete('/admin/medicines/:id/photos', protect, adminSection('medicines', { legacyAdmin: true }), mongoIdParam('id'), body('url').isString().isLength({ min: 1, max: 1000 }), validate, ctrl.adminRemoveMedicinePhoto);
router.post('/admin/medicines/:id/merge', protect, adminSection('medicines', { legacyAdmin: true }), requireRecentAuth, mongoIdParam('id'), body('intoId').isMongoId(), body('force').optional().isBoolean(), validate, ctrl.adminMergeMedicine);
router.post('/admin/recalls', protect, adminSection('medicines', { legacyAdmin: true }), requireRecentAuth, body('medicineId').isMongoId(), body('batchNumber').isString().trim().isLength({ min: 1, max: 40 }), body('reason').optional().isString().isLength({ max: 200 }), body('notifyPatients').optional().isBoolean(), validate, ctrl.adminRecallBatch);
router.get('/admin/demand', protect, adminSection('tower', { legacyAdmin: true }), query('days').optional().isInt({ min: 1, max: 90 }), query('geohash').optional().isString().isLength({ max: 6 }), validate, ctrl.adminDemand);
router.get('/admin/orders/flagged', protect, adminSection('vendors', { legacyAdmin: true }), ctrl.adminFlaggedOrders);
router.get('/admin/register/h1', protect, adminSection('vendors', { legacyAdmin: true }), registerValidation, query('vendorId').optional().isMongoId(), validate, ctrl.adminH1Register);

// ══ Patient orders (role: patient) ════════════════════════════════════════

router.post('/prescriptions', protectPatient, uploadPrescription, ctrl.uploadPrescription);
router.post('/delivery-quote', protectPatient, [
  body('vendorId').isMongoId().withMessage('Valid vendorId is required'),
  body('itemsSubtotal').isFloat({ min: 0, max: 1000000 }).withMessage('itemsSubtotal must be the items total in rupees'),
  body('lat').optional({ values: 'null' }).isFloat({ min: -90, max: 90 }),
  body('lng').optional({ values: 'null' }).isFloat({ min: -180, max: 180 })
], validate, ctrl.quoteDelivery);
router.post('/orders', protectPatient, createOrderValidation, validate, idempotency({ route: 'pharmacy/orders/create', isOver: replayRules.pharmacyOrder }), ctrl.createOrder);
router.post('/checkouts', protectPatient, splitCheckoutValidation, validate, idempotency({ route: 'pharmacy/checkouts/create', isOver: replayRules.pharmacyCheckout }), ctrl.createSplitCheckout);
router.get('/checkouts/:id', protectPatient, mongoIdParam('id'), validate, ctrl.getCheckout);
router.post('/medicines/:id/notify-me', protectPatient, mongoIdParam('id'), body('lat').isFloat({ min: -90, max: 90 }), body('lng').isFloat({ min: -180, max: 180 }), validate, ctrl.subscribeStockAlert);
router.delete('/medicines/:id/notify-me', protectPatient, mongoIdParam('id'), validate, ctrl.unsubscribeStockAlert);
router.get('/orders', protectPatient, ctrl.getMyOrders);
// Saved medicines (hearts): the whole list, newest first, replaced on each change.
router.get('/saved', protectPatient, ctrl.getSavedMedicines);
router.put('/saved', protectPatient, body('ids').isArray({ max: 100 }).withMessage('Up to 100 saved medicines'), body('ids.*').isMongoId(), validate, ctrl.saveSavedMedicines);
router.get('/orders/:id', protectPatient, mongoIdParam('id'), validate, ctrl.getOrder);
router.get('/orders/:id/prescription', protectPatient, mongoIdParam('id'), validate, ctrl.getPrescription);
router.get('/orders/:id/prescription/link', protectPatient, mongoIdParam('id'), validate, ctrl.getPrescriptionLink);
router.post('/orders/:id/cancel', protectPatient, mongoIdParam('id'), validate, ctrl.cancelOrder);
router.post('/orders/:id/items', protectPatient, mongoIdParam('id'), addItemsValidation, validate, idempotency({ route: 'pharmacy/orders/items' }), ctrl.addItems);
router.post('/orders/:id/payment', protectPatient, mongoIdParam('id'), validate, idempotency({ route: 'pharmacy/orders/payment' }), ctrl.createPaymentOrder);
router.post('/orders/:id/payment/verify', protectPatient, mongoIdParam('id'), verifyPaymentValidation, validate, idempotency({ route: 'pharmacy/orders/payment/verify' }), ctrl.verifyPayment);
router.post('/orders/:id/payment/failure', protectPatient, mongoIdParam('id'), paymentFailureValidation, validate, ctrl.reportPaymentFailure);

module.exports = router;
