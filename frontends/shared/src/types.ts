/**
 * MedRush shared domain types.
 *
 * Mirrors the backend constants/enums.js and Mongoose models so web + mobile
 * stay in sync with the API. String unions match the server enum values.
 */

export type Role =
  | 'patient'
  | 'doctor'
  | 'nurse'
  | 'physiotherapist'
  | 'admin'
  | 'platform_admin'
  | 'pharmacy_vendor'
  | 'delivery_partner'
  | 'medical_staff'
  | 'phlebotomist'
  | 'lab_partner'
  | 'onboarding_reviewer'
  | 'ops_admin';

/** Admin panel sections (constants/adminAccess.js on the server). */
export type AdminSection =
  | 'tower' | 'care' | 'support' | 'users' | 'partners' | 'documents' | 'verification'
  | 'vendors' | 'medicines' | 'payments' | 'withdrawals' | 'plans' | 'campaigns' | 'ads' | 'posts' | 'logs';

/** What an admin account can open: full = the main admin; partnerKinds null = every partner type. */
export interface AdminAccess {
  full: boolean;
  sections: AdminSection[];
  partnerKinds: string[] | null;
  /** Most rupees they may give back on one order (refunds + credit); null = no limit (main admin). */
  refundLimit?: number | null;
  /** Refund level the main admin gave them (team list only). */
  refundTier?: RefundTier;
}
export type RefundTier = 'NONE' | 'SUPPORT' | 'MANAGER';

export type MedicineForm =
  | 'TABLET' | 'CAPSULE' | 'SYRUP' | 'SUSPENSION' | 'INJECTION' | 'DROPS'
  | 'CREAM' | 'OINTMENT' | 'GEL' | 'INHALER' | 'SPRAY' | 'POWDER' | 'SACHET'
  | 'SOLUTION' | 'LOTION' | 'SUPPOSITORY' | 'PATCH' | 'DEVICE' | 'OTHER';

export type MedicineScheduleType =
  | 'OTC' | 'PRESCRIPTION' | 'SCHEDULE_H' | 'SCHEDULE_H1' | 'SCHEDULE_X';

export type MedicineCategory =
  | 'PAIN_RELIEF' | 'ANTIBIOTIC' | 'ANTACID' | 'DIABETES' | 'CARDIAC'
  | 'RESPIRATORY' | 'DERMATOLOGY' | 'VITAMINS_SUPPLEMENTS' | 'COLD_FLU'
  | 'GASTRO' | 'GYNAECOLOGY' | 'PEDIATRIC' | 'OPHTHALMOLOGY' | 'FIRST_AID'
  | 'DEVICES' | 'AYURVEDA' | 'PERSONAL_CARE' | 'OTHER';

export type PharmacyOrderStatus =
  | 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'REJECTED' | 'CANCELLED';

export type PharmacyVendorStatus = 'PENDING' | 'APPROVED' | 'SUSPENDED' | 'REJECTED';

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [lng, lat]
}

export interface Address {
  label?: string;
  line1: string;
  line2?: string;
  city?: string;
  state?: string;
  pincode: string;
  /** Ordering for someone else: who receives it. */
  contactName?: string;
  contactPhone?: string;
}

export interface PharmacyVendor {
  _id: string;
  name: string;
  slug?: string;
  address?: Omit<Address, 'line1' | 'pincode'> & { line1?: string; pincode?: string };
  location?: GeoPoint;
  serviceRadiusKm?: number;
  deliveryFee?: number;
  minOrderValue?: number;
  avgPreparationMinutes?: number;
  isOpen?: boolean;
  status?: PharmacyVendorStatus;
  rating?: { average: number; count: number };
  /** Present on GET /pharmacy/vendors/nearby results. */
  distanceKm?: number;
  effectiveRadiusKm?: number;
  eta?: DeliveryEta;
}

/** Delivery promise split into legs (prep overlaps rider assignment, then last mile). */
export interface DeliveryEta {
  promisedAt: string;
  prepMinutes: number;
  assignmentMinutes: number;
  lastMileMinutes: number;
}

/** Why the customer can (not) be served at this point right now. */
export interface Serviceability {
  zone: { id: string; code: string; name: string } | null;
  stressLevel: 'NORMAL' | 'HIGH' | 'SEVERE';
  serviceable: boolean;
  reason?: 'ZONE_PAUSED' | 'NO_STORE_IN_RANGE';
}

export interface Medicine {
  _id: string;
  name: string;
  genericName?: string;
  brand?: string;
  manufacturer?: string;
  form: MedicineForm;
  strength?: string;
  packSize?: string;
  scheduleType: MedicineScheduleType;
  category: MedicineCategory;
  images?: string[];
  referenceMrp?: number;
  requiresPrescription?: boolean;
  // Admin catalogue controls (present on admin listings).
  isActive?: boolean;
  isBanned?: boolean;
  isDiscontinued?: boolean;
  coldChain?: boolean;
  maxQtyPerOrder?: number;
}

export interface StorefrontItem {
  inventoryId: string;
  medicine: Medicine;
  mrp: number;
  sellingPrice: number;
  discountPercentage: number;
  inStock: boolean;
  stockQty?: number;
  /** How many one customer may add right now (stock, at most 20). */
  maxQty?: number;
}

export interface OrderItem {
  medicine: string;
  name: string;
  form?: MedicineForm;
  packSize?: string;
  quantity: number;
  unitPrice: number;
  mrp?: number;
  lineTotal: number;
  requiresPrescription?: boolean;
  /** UNAVAILABLE = the store didn't have it: removed from the bill (and refunded if prepaid). */
  status?: 'AVAILABLE' | 'UNAVAILABLE';
  unavailableReason?: string;
  scheduleType?: string;
  batches?: Array<{ batchNumber: string; expiryDate: string; quantity: number }>;
  /** The store suggested the same salt from another maker; the customer decides. */
  substitution?: {
    medicine: string; name: string; manufacturer?: string; packSize?: string; unitPrice: number; mrp?: number; quantity: number; lineTotal: number;
    note?: string; status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED'; respondBy?: string;
  };
  substitutedFrom?: { medicine: string; name: string; unitPrice: number; lineTotal: number };
}

export interface SubstituteOption {
  medicineId: string; name: string; manufacturer?: string; packSize?: string; unitPrice: number; mrp?: number;
  lineTotal: number; difference: number; requiresPrescription: boolean; allowed: boolean;
}

export interface InventoryBatch {
  _id: string;
  medicine: string | { _id: string; name: string; packSize?: string };
  batchNumber: string;
  expiryDate: string;
  qty: number;
  mrp?: number;
  status: 'ACTIVE' | 'QUARANTINED' | 'RECALLED';
  statusReason?: string;
}

// ── Pharmacy store management (owner side) ──────────────────────────────
export type StoreDay = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
export interface StoreHours { day: StoreDay; open?: string; close?: string; isClosed?: boolean }

export interface StoreProfile {
  name: string;
  address?: { line1?: string; line2?: string; city?: string; state?: string; pincode?: string };
  status: string;
  isOpen: boolean;
  /** Open switch on, not paused by Nabz, and inside today's hours. */
  openNow: boolean;
  pausedUntil: string | null;
  pauseReason: string | null;
  operatingHours: StoreHours[];
  serviceRadiusKm: number;
  deliveryFee: number;
  minOrderValue: number;
  avgPreparationMinutes: number;
  acceptsPrescriptionOrders: boolean;
  contactPhone: string;
  contactEmail: string;
  rating: { average: number; count: number };
  commissionPercentage?: number;
}

export type StoreProfileUpdate = Partial<Pick<StoreProfile,
  'isOpen' | 'operatingHours' | 'serviceRadiusKm' | 'deliveryFee' | 'minOrderValue' | 'avgPreparationMinutes' | 'acceptsPrescriptionOrders' | 'contactPhone' | 'contactEmail'>>;

export interface StoreToday {
  shop: StoreProfile;
  orders: { new: number; inProgress: number; deliveredToday: number; cancelledToday: number };
  sales: { today: number; yesterday: number };
  stock: { listed: number; hidden: number; out: number; low: number; expiringBatches: number; pulledBatches: number };
  acceptanceRate: number | null;
}

export type StockFilter = 'all' | 'low' | 'out' | 'expiring' | 'hidden';

export interface StoreStockItem {
  _id: string;
  medicine: Pick<Medicine, '_id' | 'name' | 'genericName' | 'manufacturer' | 'packSize' | 'form' | 'strength' | 'scheduleType' | 'requiresPrescription'>;
  mrp: number;
  sellingPrice: number;
  discountPercentage?: number;
  stockQty: number;
  lowStockThreshold?: number;
  isAvailable: boolean;
  expiryDate?: string;
  stockUpdatedAt?: string;
  low: boolean;
  batchSummary: { count: number; nextExpiry: string | null; expiringQty: number; pulledQty: number } | null;
}

export interface StoreEarningsOrder { orderId: string; ref?: string; date: string; sales: number; commission: number; payout: number; cash: number; rate: number | null; status: 'PENDING' | 'PAID' }

export interface StoreEarnings {
  days: number;
  from: string;
  totals: { orders: number; sales: number; commission: number; payout: number; cashCollected: number; paidOut: number };
  daily: Array<{ date: string; sales: number; payout: number; orders: number }>;
  orders: StoreEarningsOrder[];
}

// ── Chat and voice calls between a customer and their provider ──
export type ChatKind = 'CARE' | 'PHARMACY' | 'LAB' | 'DELIVERY';
export type CallStatus = 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'DECLINED' | 'CANCELLED';

export interface ChatThreadView {
  _id: string;
  kind: ChatKind;
  ref: string;
  title?: string;
  /** Which side I am in this conversation. */
  me: 'patient' | 'provider';
  with: { name: string; photoUrl?: string; role?: string };
  lastMessage: { text: string; at: string; by: 'patient' | 'provider' | 'system' } | null;
  unread: number;
  /** Messages and calls are possible only while the booking connects us. */
  open: boolean;
  updatedAt: string;
}

export interface ChatMessageView {
  _id: string;
  thread: string;
  from: 'patient' | 'provider' | 'system';
  type: 'TEXT' | 'CALL' | 'SYSTEM';
  text: string;
  call?: { status: CallStatus; answeredAt?: string; endedAt?: string; endedBy?: string; seconds?: number };
  readAt?: string;
  createdAt: string;
}

export interface IncomingCall {
  _id: string;
  thread: string;
  title?: string;
  from: { name: string; photoUrl?: string; role?: string };
  ringSeconds: number;
}

// ── Partner posts (photos and short videos on a partner's profile / shop) ──
export interface PartnerPost {
  _id: string;
  author: string | { _id: string; name: string; role: string };
  kind: 'IMAGE' | 'VIDEO';
  caption: string;
  /** API path; open it with api.absoluteUrl(). */
  mediaUrl: string;
  createdAt: string;
  status?: 'VISIBLE' | 'HIDDEN';
  hiddenReason?: string;
}

/** Where to send a post's file: straight to S3 (signed PUT), or to POST /partner-posts. */
export type PartnerPostUpload =
  | { mode: 's3'; url: string; key: string; method: 'PUT'; headers: Record<string, string> }
  | { mode: 'direct' };

export interface InventoryImport {
  _id: string;
  createdAt: string;
  counts: { total: number; applied: number; needsReview: number; errors: number; skipped: number };
  rows: Array<{
    line: number;
    raw: { name?: string; barcode?: string; mrp?: number; sellingPrice?: number; stock?: number; batchNumber?: string; expiryDate?: string };
    status: 'APPLIED' | 'NEEDS_REVIEW' | 'ERROR' | 'SKIPPED';
    matchedBy?: 'BARCODE' | 'NAME' | 'REVIEW';
    candidates?: Array<{ medicine: string; name: string; packSize?: string; manufacturer?: string }>;
    error?: string;
  }>;
}

export interface DemandItem {
  medicineId: string;
  name: string;
  packSize?: string;
  manufacturer?: string;
  unmet: number;
  areas: number;
  youList?: boolean;
}

/** Why a store turned an order down (decides whether it moves to another store). */
export type PharmacyRejectionReason =
  | 'OUT_OF_STOCK' | 'STORE_CLOSED' | 'STORE_BUSY' | 'PRESCRIPTION_INVALID' | 'PRESCRIPTION_MISSING' | 'OTHER';

export interface AssignmentAttempt {
  vendor: string;
  offeredAt: string;
  outcome: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'TIMED_OUT' | 'CANCELLED';
  reasonCode?: PharmacyRejectionReason;
  note?: string;
  resolvedAt?: string;
}

export interface StoreSummary {
  id: string;
  name: string;
  address?: Address;
  distanceKm?: number;
  etaMinutes: number;
  acceptsPrescriptionOrders: boolean;
  hasColdStorage: boolean;
}

/** GET /pharmacy/medicines/:id/availability */
export interface MedicineAvailability {
  medicine: Medicine;
  blocked?: string;
  message?: string;
  serviceable?: boolean;
  storeCount: number;
  fromPrice?: number;
  stores: Array<{
    store: StoreSummary;
    sellingPrice: number;
    mrp: number;
    discountPercentage?: number;
    stockLevel: 'IN_STOCK' | 'LOW';
    /** LIKELY = the store hasn't recounted recently. */
    confidence: 'CONFIRMED' | 'LIKELY';
  }>;
  substitutes: MedicineSubstitute[];
}

export interface MedicineSubstitute {
  medicine: { id: string; name: string; brand?: string; manufacturer?: string; packSize?: string; packUnits?: number; requiresPrescription: boolean };
  fromPrice: number;
  unitPrice?: number;
  storeCount: number;
  fastestEtaMinutes: number;
}

export interface CartPlanOption {
  store: StoreSummary;
  covered: Array<{ medicineId: string; name: string; quantity: number; unitPrice: number; mrp: number; lineTotal: number; confidence: 'CONFIRMED' | 'LIKELY' }>;
  missing: string[];
  subtotal: number;
  score: number;
}

/** POST /pharmacy/cart/plan */
export interface CartPlan {
  serviceable: boolean;
  reason?: string;
  blocked: Array<{ medicineId: string; reason: string; message: string }>;
  best: CartPlanOption | null;
  split: CartPlanOption[] | null;
  partial: CartPlanOption | null;
  options: CartPlanOption[];
  unavailable: Array<{ medicineId: string; name: string; substitutes: MedicineSubstitute[] }>;
}

/** POST /pharmacy/delivery-quote: the bill before the order is placed. */
export interface DeliveryQuote {
  itemsSubtotal: number;
  deliveryFee: number;
  total: number;
  breakdown: {
    base: number;
    distanceKm: number | null;
    chargedKm: number;
    distanceCharge: number;
    surgeMultiplier: number;
    surgeAmount: number;
    nightSurcharge: number;
    freeDeliveryAbove: number;
    /** Add this much more for free delivery (0 when already free). */
    amountToFreeDelivery: number;
    waiver: 'MEMBER' | 'FREE_ABOVE' | 'STAFF_PICKUP' | null;
  };
  serviceable: boolean;
  minOrderValue: number;
  belowMinimum: boolean;
  /** Customer's Nabz credit, used automatically at checkout. */
  creditAvailable?: number;
}

export interface OrderAmounts {
  itemsSubtotal: number;
  deliveryFee: number;
  tax: number;
  discount: number;
  total: number;
  originalTotal?: number;
  refunded?: number;
  /** Nabz credit taken off the bill (total is what is left to pay). */
  credit?: number;
}

export interface PharmacyOrder {
  _id: string;
  orderNumber: string;
  patient: string;
  vendor: string | PharmacyVendor;
  items: OrderItem[];
  requiresPrescription: boolean;
  prescription?: {
    key?: string;
    verified?: boolean;
    verifiedAt?: string;
    prescriber?: { name?: string; registrationNumber?: string; address?: string };
    prescribedOn?: string;
  };
  riskFlags?: Array<{ code: string; detail?: string }>;
  checkout?: string;
  status: PharmacyOrderStatus;
  timeline?: Array<{ status: PharmacyOrderStatus; at: string; note?: string }>;
  deliveryAddress?: Address;
  amounts: OrderAmounts;
  /** Discount code used at checkout (amounts.discount is what it took off). */
  coupon?: { code: string; description?: string };
  paymentMode: 'PREPAID' | 'COD';
  paymentStatus: PaymentStatus;
  /** PREPAID only: unpaid orders are auto-cancelled after this. */
  paymentExpiresAt?: string;
  razorpay?: { orderId?: string; paymentId?: string; failureReason?: string; refundId?: string };
  distanceKm?: number;
  eta?: DeliveryEta;
  /** STAFF_PICKUP = supplies for a home-care visit, collected by the nurse. */
  fulfilment?: 'DELIVERY' | 'STAFF_PICKUP';
  feeBreakdown?: { base: number; surgeMultiplier: number; surgeAmount: number; nightSurcharge: number; waiver: 'MEMBER' | 'FREE_ABOVE' | 'STAFF_PICKUP' | null };
  careVisit?: { booking: string; serviceType: string; scheduledDate: string; scheduledTime: string };
  cancellationReason?: string;
  /** Customer only: the 4-digit code to give the delivery person. */
  deliveryOtp?: { code?: string; verifiedAt?: string };
  rejectionReasonCode?: PharmacyRejectionReason;
  /** The current store must accept by this time or the order moves on. */
  acceptBy?: string;
  assignmentAttempts?: AssignmentAttempt[];
  refunds?: Array<{ amount: number; reason?: string; status: 'PENDING' | 'DONE' | 'FAILED'; doneAt?: string }>;
  /** When each stage was first reached. */
  milestones?: Partial<Record<'placedAt' | 'paidAt' | 'acceptedAt' | 'readyAt' | 'riderAssignedAt' | 'pickedUpAt' | 'deliveredAt' | 'cancelledAt', string>>;
  deliveryStatus?: string;
  /** The delivery point ([lng, lat]) when the address was pinned on a map. */
  deliveryLocation?: { type?: string; coordinates: [number, number] };
  /** Customer view only: the rider's name, and their number while the delivery is live. */
  riderContact?: {
    name: string;
    phone?: string;
    /** Only while the order is out for delivery and the rider's position is under 3 minutes old. */
    location?: { lat: number; lng: number; updatedAt: string; distanceKm: number | null; minutesAway: number | null } | null;
  } | null;
  /** Customer view only: items can be added (cash orders, before packing) until this time. */
  changeWindowEndsAt?: string | null;
  createdAt?: string;
}

/** A prescription the app can open: a short-lived link, or (local dev) the file route plus sign-in. */
export interface PrescriptionLink { url: string; kind: 'image' | 'pdf'; needsAuth: boolean; expiresInSeconds?: number }

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';

/** GET /pharmacy/payment-options */
export interface PaymentOptions {
  online: boolean;
  razorpayKeyId: string | null;
  currency: string;
  paymentWindowMinutes: number;
}

/** POST /pharmacy/orders/:id/payment — everything the Razorpay checkout needs. */
export interface PaymentCheckout {
  razorpayKeyId: string;
  gatewayOrder: { id: string; amount: number; currency: string };
  order: { _id: string; orderNumber: string; total: number; paymentExpiresAt?: string };
}

/** Razorpay checkout `handler` response, forwarded verbatim to /payment/verify. */
export interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

/** Request body for POST /pharmacy/orders */
export interface CreateOrderInput {
  vendorId: string;
  items: Array<{ medicineId: string; quantity: number }>;
  deliveryAddress: Address;
  deliveryLocation?: { coordinates: [number, number] };
  /** `key` returned by POST /pharmacy/prescriptions (must be the patient's own upload). */
  prescriptionKey?: string;
  paymentMode?: 'PREPAID' | 'COD';
  /** Items total the customer saw; the order is refused (409) if prices changed since. */
  quotedSubtotal?: number;
  /** Discount code (single-pharmacy orders); checked again when the order is placed. */
  couponCode?: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

/** Standard API envelope (responseHelper spreads data into the top level). */
export interface ApiEnvelope {
  success: boolean;
  message?: string;
  [key: string]: unknown;
}

// ── Auth ──────────────────────────────────────────────────────────────────

export interface SavedAddress {
  _id?: string;
  label?: string;
  street?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  coordinates?: { lat?: number; lng?: number };
  isDefault?: boolean;
}

/** Authenticated patient profile (GET /patients/me). */
export interface PatientProfile {
  _id: string;
  id?: string;
  name: string;
  email: string;
  phone: string;
  savedAddresses?: SavedAddress[];
  address?: SavedAddress;
  preferredLanguage?: string;
  profilePhoto?: { url?: string; uploadedAt?: string } | null;
}

/** Authenticated staff/partner user (GET /auth/me). */
export interface AuthUser {
  _id: string;
  id?: string;
  name: string;
  email: string;
  role: Role;
  pharmacyVendor?: string;
  /** Admin accounts only: the sections and partner types they can open. */
  adminAccess?: AdminAccess;
}

export interface RegisterPatientInput {
  name: string;
  email: string;
  password: string;
  phone: string;
}


// ── Home care (nurse / physio visits) ──────────────────────────────────────

export type CareSupplySource = 'PATIENT_HAS' | 'STAFF_BRINGS';

export interface CareSupply {
  key: string;
  name: string;
  medicineSlug?: string;
  quantity: number;
  kind: 'MEDICINE' | 'CONSUMABLE';
  defaultSource: CareSupplySource;
  note?: string;
}

/** GET /care/services */
export interface CareService {
  _id: string;
  serviceType: string;
  name: string;
  displayName?: string;
  category: 'NURSING' | 'PHYSIOTHERAPY' | 'PACKAGE';
  subCategory?: string;
  shortDescription?: string;
  pricing: { basePrice: number; currency?: string; packageDetails?: { sessions?: number; totalPrice?: number; pricePerSession?: number; duration?: number } };
  serviceDetails?: { duration?: number };
  requirements?: { prescriptionRequired?: boolean; advanceBookingHours?: number };
  included?: string[];
  supplies?: CareSupply[];
  /** Server-computed customer price, without and with Nabz Plus. */
  pricingPreview?: { regular: CarePriceQuote; member: CarePriceQuote };
}

export interface CarePriceQuote {
  basePrice: number;
  platformFee: number;
  gst: number;
  totalAmount: number;
  payableAmount: number;
  memberFeeWaived: boolean;
}

/** GET /care/supplies/quote */
export interface CareSuppliesQuote {
  serviceType: string;
  serviceName: string;
  basePrice?: number;
  vendor: { _id: string; name: string; distanceKm?: number } | null;
  items: Array<{
    key: string;
    name: string;
    kind: 'MEDICINE' | 'CONSUMABLE';
    quantity: number;
    note?: string;
    defaultSource: CareSupplySource;
    medicineId: string | null;
    productName: string | null;
    requiresPrescription: boolean;
    available: boolean;
    unitPrice: number | null;
  }>;
}

export interface CreateCareBookingInput {
  serviceType: string;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:MM (24h)
  scheduledTimezone: string;
  scheduledTimezoneOffsetMinutes: number;
  serviceLocation: {
    type?: 'HOME';
    address: { street: string; city: string; pincode: string; state?: string; coordinates?: { lat: number; lng: number } };
    /** Booking for someone else: who the professional calls at the address. */
    contactPerson?: string;
    contactPhone?: string;
  };
  patientDetails: { name: string; age: number; gender: 'Male' | 'Female' | 'Other' };
  /** A professional the customer chose (GET /care/providers). */
  requestedProvider?: string;
  /** If the chosen professional can't come: send another (true) or ask me (false). */
  allowSubstitute?: boolean;
  specialRequirements?: string;
  supplies?: Array<{ key: string; source: CareSupplySource }>;
  suppliesVendorId?: string;
  prescriptionKey?: string;
  prescriptionUrl?: string;
  /** Book without the prescription; upload it from Bookings before the visit starts. */
  prescriptionLater?: boolean;
  /** Book now (nearest online nurse is offered the visit) or schedule for later. */
  mode?: 'ASAP' | 'SCHEDULED';
  /** Discount code (POST /coupons/check with service CARE_VISIT to preview it). */
  couponCode?: string;
}

export interface CareBooking {
  _id: string;
  serviceType: string;
  scheduledDate: string;
  scheduledTime: string;
  status: string;
  pricing?: { payableAmount?: number; basePrice?: number; previousDues?: number };
  payment?: { status?: string; method?: string; amount?: number };
  cancellation?: { reason?: string; cancellationFee?: number };
  serviceLocation?: CreateCareBookingInput['serviceLocation'];
  patientDetails?: { name?: string; age?: number; gender?: string };
  /** PENDING: booked with "Upload later"; the visit can't start until it's ATTACHED. */
  prescription?: { status: 'NONE' | 'ATTACHED' | 'PENDING'; uploadedAt?: string };
  /** Package session: n of total, linked by id. */
  series?: { id: string; index: number; total: number };
  supplies?: {
    items: Array<{ key: string; name: string; quantity: number; source: CareSupplySource; lineTotal?: number }>;
    pharmacyVendor?: string;
    pharmacyOrder?: string;
    amount?: number;
    status: 'NONE' | 'ORDERED' | 'CANCELLED';
  };
  dispatch?: { mode: 'ASAP' | 'SCHEDULED'; status: DispatchStatus; preferredGender?: string };
  rating?: { stars?: number; ratedAt?: string; tags?: string[] };
  serviceProvider?: { _id: string; name: string } | string;
  createdAt?: string;
}

/** GET /bookings/:id/cancel-quote */
export interface CareCancelQuote { allowed: boolean; fee: number; reason: string | null }

/** Password step of an admin login: finish with /auth/admin-mfa/*. */
export interface AdminMfaChallenge { success: true; mfaRequired: true; mfaToken: string; enrolled: boolean }

/** Separate login per partner type (server enforces the role). */
export type LoginPortal = 'staff' | 'pharmacy' | 'lab' | 'rider' | 'admin' | 'onboarding';

/** A member of the onboarding team (GET /onboarding/team). */
export interface OnboardingReviewer {
  _id: string;
  name: string;
  email: string;
  role: 'ops_admin' | 'onboarding_reviewer';
  access: AdminAccess;
  isActive: boolean;
  /** Has set up their authenticator app (they can't sign in until they do). */
  mfaEnrolled: boolean;
  createdAt: string;
  lastActive: string | null;
}

// ── Nabz Plus membership ───────────────────────────────────────────────────

export interface MembershipPlan { code: string; name: string; price: number; days: number; note?: string }

// ── Admin: pharmacy operations ─────────────────────────────────────────────

export interface AdminZone {
  _id: string; code: string; name: string; city: string; isActive: boolean; maxLastMileKm?: number;
  stress?: { level: 'NORMAL' | 'HIGH' | 'SEVERE'; radiusMultiplier?: number; reason?: string; until?: string; source?: string };
}

export interface AdminFlaggedOrder {
  _id: string; orderNumber: string; status: string; createdAt: string;
  patient?: { _id: string; name?: string; phone?: string } | null;
  vendor?: { _id: string; name?: string } | null;
  riskFlags: Array<{ code: string; detail?: string }>;
  items: Array<{ name: string; quantity: number }>;
}

export interface H1RegisterRow {
  suppliedOn?: string; orderNumber: string; store?: string; storeLicence?: string; patientName?: string; patientAddress?: string;
  prescriberName?: string; prescriberRegistration?: string; prescriberAddress?: string; prescribedOn?: string; drug: string; batches?: string; quantity: number;
}

export interface AdminRateCardLine {
  _id: string; service: string; isActive: boolean; clinic: number | null; home: number | null;
  band: { min: number | null; max: number | null } | null;
  approved: { min: number; max: number; at?: string } | null;
}

// ── Discount coupons ───────────────────────────────────────────────────────

export type CouponService = 'PHARMACY' | 'CARE_VISIT' | 'LAB' | 'CARE_PLAN' | 'MEMBERSHIP';

/** What a code takes off at checkout (POST /coupons/check). */
export interface CouponPreview { code: string; description: string; offer: string; discount: number; payable: number }

export interface CouponInput {
  code?: string;
  description: string;
  kind: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscount?: number | null;
  minOrder?: number;
  services: CouponService[];
  startsAt: string;
  endsAt: string;
  totalLimit?: number | null;
  perCustomerLimit?: number;
  firstOrderOnly?: boolean;
  /** Only customers with a verified mobile number (always on for first-order codes). */
  requireVerifiedPhone?: boolean;
  active?: boolean;
}

export interface AdminCoupon extends CouponInput {
  _id: string;
  code: string;
  usedCount: number;
  uses: number;
  discountGiven: number;
  offer: string;
  status: 'LIVE' | 'SCHEDULED' | 'ENDED' | 'USED_UP' | 'OFF';
  createdAt: string;
}

/** A plan as the admin panel sees it (members = paid customers on it now). */
export interface AdminMembershipPlan extends MembershipPlan { active: boolean; sortOrder: number; members: number; trials: number; updatedAt?: string }

export interface MembershipStatus {
  active: boolean;
  validUntil: string | null;
  trialAvailable: boolean;
  trialDays: number;
  plans: MembershipPlan[];
  onlinePayment: boolean;
  /** Benefits switched on in admin settings (older servers omit it: assume both). */
  benefits?: { freeDelivery: boolean; noVisitFee: boolean; visitFeePercent: number };
}

// ── Live tracking & staff availability ─────────────────────────────────────

export interface StaffVerification { id?: boolean; police?: boolean; council?: boolean; vaccinated?: boolean }

export type DispatchStatus = 'IDLE' | 'SEARCHING' | 'OFFERED' | 'MATCHED' | 'NO_STAFF' | 'CANCELLED';

export interface VisitTracking {
  bookingId: string;
  status: string;
  serviceType?: string;
  dispatch?: { mode: 'ASAP' | 'SCHEDULED'; status: DispatchStatus; attempts: number };
  /** Patient only: tell this to the nurse at the door. */
  visitCode?: string;
  /** Patient only: public family tracking link token. */
  shareToken?: string;
  staff: {
    name: string;
    phone?: string;
    qualification?: string;
    experienceYears?: number;
    languages?: string[];
    rating?: number | null;
    totalReviews?: number;
    photo?: string;
    verification?: StaffVerification;
  } | null;
  staffLocation: { lat: number; lng: number; lastUpdated: string } | null;
  destination: { lat: number; lng: number } | null;
  distanceKm: number | null;
  estimatedArrival: string | null;
}

export interface SharedTracking {
  status: string;
  serviceType: string;
  staff: { firstName: string; qualification?: string } | null;
  staffLocation: { lat: number; lng: number; lastUpdated: string } | null;
  estimatedArrival: string | null;
  expired: boolean;
}

export interface VisitOffer {
  bookingId: string;
  serviceType: string;
  area: string;
  distanceKm: number | null;
  when: string;
  earnings: number;
  patientFirstName?: string;
  supplies: { store?: string; items: string[] } | null;
  expiresAt: string;
}

export interface StaffDashboard {
  name: string;
  today: { earnings: number; visits: number };
  week: { earnings: number; visits: number };
  /** Gross earnings not yet paid out (before cash you collected). */
  pendingPayout: number;
  /** What you'll actually be paid: earned − cash collected (same as Account › Payouts). */
  payout?: { available: number; earned: number; cashHeld: number; owes: number } | null;
  rating: number | null;
  totalReviews: number;
  availability: StaffAvailability;
  offer: VisitOffer | null;
  upcomingVisits: number;
  demand: Array<{ lat: number; lng: number; count: number; pincode?: string }>;
  profile: { qualification?: string; languages: string[]; gender?: string; experienceYears?: number; verified: Required<StaffVerification> };
}

export interface HomeBanner { id: string; kind: 'PLUS' | 'SUPPLIES' | 'PHARMACY' | 'TRUST'; title: string; subtitle: string; cta: string; action: 'plus' | 'book' | 'pharmacy' | 'trust' }

export interface HomeFeed { banners: HomeBanner[]; packages: CareService[]; popular: CareService[] }

// ── Sign-in (phone OTP / Google) & partner onboarding ─────────────────────

export interface SignInMethods { google: boolean; phone: boolean; email: boolean; /** Website's Google client id (public). */ googleWebClientId?: string | null }

export type SocialSignInResult =
  | { success: true; needsProfile: true; signupToken: string; profile: { phone?: string; email?: string; name?: string; needs: string[] } }
  | { success: true; needsProfile?: undefined; patient: PatientProfile; tokens?: { accessToken: string; refreshToken: string } };

export type PartnerKind = 'MEDICAL_STAFF' | 'PHARMACY' | 'PATH_LAB' | 'DELIVERY' | 'PHLEBOTOMIST' | 'PRP_TECHNICIAN' | 'HOSPITAL';

/** Partners who work in people's homes: we ask their gender (physio hiring mix, patient preference). */
export const PEOPLE_PARTNER_KINDS: PartnerKind[] = ['MEDICAL_STAFF', 'PHLEBOTOMIST', 'PRP_TECHNICIAN', 'DELIVERY'];

/** Staff by role and gender (GET /partners/admin/staff-mix). */
export type StaffMix = Record<string, { FEMALE: number; MALE: number; OTHER: number; UNKNOWN: number }>;

export interface PartnerApplicationInput {
  kind: PartnerKind;
  name: string;
  phone: string;
  email?: string;
  city?: string;
  gender?: 'FEMALE' | 'MALE' | 'OTHER';
  /** Another partner's referral code. */
  referralCode?: string;
  /** Accepted the partner terms (required by the API). */
  acceptTerms?: boolean;
  qualification?: string;
  registrationNumber?: string;
  experienceYears?: number;
  businessName?: string;
  gstin?: string;
  address?: string;
  vehicle?: string;
}

/** Admin review queue row (GET /partners/admin/applications). */
export interface PartnerApplication extends Omit<PartnerApplicationInput, 'qualification' | 'registrationNumber' | 'experienceYears' | 'businessName' | 'gstin' | 'address' | 'vehicle'> {
  _id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  details?: Omit<PartnerApplicationInput, 'kind' | 'name' | 'phone' | 'email' | 'city'>;
  createdAt?: string;
  provisioned?: { user?: string; vendor?: string; inviteEmailed?: boolean };
  /** Only on the approve response: whether the set-password invite was emailed. */
  invite?: { sent: boolean; link?: string };
}

/** GET /care/providers: a professional the customer can choose (public profile only). */
export interface CareProvider {
  _id: string;
  name: string;
  role: string;
  qualification?: string;
  languages: string[];
  experienceYears?: number;
  rating: number | null;
  reviews: number;
  vaccinated?: boolean;
}

/** Saved booking preferences ("Use my saved preferences"). */
export interface CarePreferences {
  preferredGender?: 'ANY' | 'FEMALE' | 'MALE';
  preferredProvider?: { _id: string; name: string } | string | null;
  allowSubstitute?: boolean;
  language?: string;
  street?: string;
  city?: string;
  pincode?: string;
}

/** POST /bookings/package: every session of a package, same professional throughout. */
export type CarePackageInput = Omit<CreateCareBookingInput, 'scheduledDate' | 'scheduledTime' | 'mode'> & {
  startDate: string;
  time: string;
  /** 0 = Sunday … 6 = Saturday */
  weekdays: number[];
};

/** Partner payouts (GET /partners/me/payouts). */
export interface PayoutDetails { method: 'UPI' | 'BANK'; display: string; accountName?: string; ifsc?: string; updatedAt?: string; withdrawalsFrom?: string | null }
export interface Withdrawal {
  _id: string;
  amount: number;
  status: 'REQUESTED' | 'PAID' | 'REJECTED';
  destination: { method: 'UPI' | 'BANK'; display: string };
  utr?: string;
  note?: string;
  createdAt: string;
  processedAt?: string;
  user?: { _id: string; name: string; phone?: string; email?: string; role: string };
}
export interface PayoutSummary {
  available: number;
  earned: number;
  cashHeld: number;
  owes: number;
  minimum: number;
  details: PayoutDetails | null;
  canWithdraw: boolean;
  history: Withdrawal[];
}
export type PayoutDetailsInput =
  | { method: 'UPI'; upiId: string; accountName?: string }
  | { method: 'BANK'; accountNumber: string; ifsc: string; accountName: string; bankName?: string };

/** GET /partners/me/account: the partner's Account screen. */
export interface PartnerAccount {
  kind: 'STAFF' | 'PHARMACY';
  name: string;
  /** Path to the profile picture (GET, signed-in only), or null. */
  photoUrl?: string | null;
  email: string;
  phone?: string;
  role: string;
  memberSince?: string;
  profile?: { qualification?: string; registrationNumber?: string; gender?: string; languages: string[] };
  verification?: { id: boolean; police: boolean; council: boolean; vaccinated: boolean };
  store?: { name: string; status: string; isOpen?: boolean; address?: string; licence?: string } | null;
  rating: { average: number | null; count: number };
  earnings: { today: number; todayJobs: number; week: number; allTime: number; jobs: number; pendingPayout: number; cashHeld: number; netPayout: number } | null;
  referral: { code: string; credits: number; successful: number; reducedCommissionPercent: number; rewardJobs: number; minFirstOrder: number };
  /** Nabz commission: monthly tiers for visits, flat for pharmacies. */
  commission?: {
    currentRatePercent: number;
    flat?: boolean;
    jobsThisMonth?: number;
    nextRatePercent?: number | null;
    jobsToNextTier?: number | null;
    tiers?: Array<{ from: number; to: number | null; ratePercent: number }>;
  };
}

export interface StaffAvailability { online: boolean; wentStale: boolean; lastSeenAt: string | null }

export interface NearbyStaff { count: number; nearestKm: number | null; staff: Array<{ role: string; lat: number; lng: number }> }

// ── Revenue (platform admin) ───────────────────────────────────────────────

export interface RevenueSummary {
  from: string | null;
  to: string | null;
  platformRevenue: number;
  partnerEarnings: number;
  grossValue: number;
  pendingPayouts: number;
  byType: Record<string, number>;
  revenueByLine: { PHARMACY_ORDER: number; CARE_BOOKING: number; MEMBERSHIP: number };
}

// ── Admin panel operations (/admin/ops) ────────────────────────────────────

export type AdminUserType = 'customers' | 'partners';
export interface StaffVerificationFlags { id: boolean; police: boolean; council: boolean; vaccinated: boolean; verifiedAt?: string | null }
/** A row in the admin user database. Email and phone are masked. */
export interface AdminUserRow {
  _id: string;
  type: AdminUserType;
  name: string;
  email: string | null;
  phone: string | null;
  active: boolean;
  joinedAt: string;
  city?: string | null;
  phoneVerified?: boolean;
  bookings?: number;
  role?: string;
  online?: boolean;
  verification?: StaffVerificationFlags;
  rating?: number | null;
}
export interface AdminUserDetail extends AdminUserRow {
  stats?: { visits?: number; orders?: number; completedVisits?: number | null };
  membership?: { plan: string; endsAt: string } | null;
  profile?: { qualification: string | null; gender: string | null; registrationNumber: string | null } | null;
  payout?: { method: 'UPI' | 'BANK'; display: string } | null;
  referralCode?: string | null;
  openWithdrawal?: { amount: number; since: string } | null;
}
export interface AdminVerificationRow extends AdminUserRow {
  qualification: string | null;
  registrationNumber: string | null;
  gender: string | null;
  verification: StaffVerificationFlags;
}
export interface AdminLogEntry { seq: number; at: string; level: string; message: string; meta?: Record<string, unknown>; stack?: string }
export interface AdminLogs { instance: string; latestSeq: number; capacity: number; entries: AdminLogEntry[] }
export type PaymentLogKind = 'PAYMENT' | 'REFUND' | 'CASH' | 'FAILED' | 'WITHDRAWAL';
export interface PaymentLogEntry {
  kind: PaymentLogKind;
  source: 'PHARMACY' | 'CARE' | 'MEMBERSHIP' | 'PAYOUT';
  ref: string;
  who: string | null;
  partner?: string | null;
  service?: string;
  method: string | null;
  amount: number;
  status: string;
  at: string;
  gatewayRef?: string | null;
  note?: string | null;
}
export interface PaymentLog { from: string; to: string; totals: Record<PaymentLogKind, { count: number; amount: number }>; entries: PaymentLogEntry[] }
export type CampaignAudience = 'CUSTOMERS' | 'PARTNERS' | 'MEDICAL_STAFF' | 'PHARMACIES';
export interface Campaign {
  _id: string;
  title: string;
  body: string;
  cta?: { label?: string; path?: string };
  offerCode?: string;
  audience: CampaignAudience;
  sendAt: string;
  expiresAt: string;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  push: { status: 'OFF' | 'PENDING' | 'SENDING' | 'DONE' | 'SKIPPED' | 'FAILED'; targeted: number; sent: number; failed: number; note?: string };
  opens: number;
  createdAt: string;
}
export interface CampaignInput {
  title: string;
  body: string;
  audience: CampaignAudience;
  sendAt?: string;
  expiresAt?: string;
  push?: boolean;
  offerCode?: string;
  cta?: { label?: string; path?: string };
}
/** A live offer / update shown to customers and partners. */
export interface FeedUpdate {
  _id: string;
  title: string;
  body: string;
  cta: { label: string; path: string } | null;
  offerCode: string | null;
  sendAt: string;
  expiresAt: string;
}

// ── Partner verification documents ─────────────────────────────────────────

export type PartnerDocumentKind =
  | 'AADHAAR' | 'NURSING_REGISTRATION' | 'NURSING_QUALIFICATION' | 'PHYSIO_DEGREE' | 'PHYSIO_REGISTRATION' | 'QUALIFICATION'
  | 'PHLEBOTOMY_CERTIFICATE' | 'POLICE_CHECK' | 'VACCINATION' | 'DRUG_LICENCE' | 'PHARMACIST_REGISTRATION' | 'GST_CERTIFICATE'
  | 'NABL_CERTIFICATE' | 'CLINICAL_ESTABLISHMENT' | 'DRIVING_LICENCE' | 'VEHICLE_RC';
export type PartnerDocumentStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
export interface PartnerDocument {
  _id: string;
  kind: PartnerDocumentKind;
  status: PartnerDocumentStatus;
  source: 'UPLOAD' | 'DIGILOCKER';
  number: string | null;
  expiresAt: string | null;
  uploadedAt: string;
  note: string | null;
  fileName: string | null;
  awaitingSecondApproval?: boolean;
  digilocker: { name: string; dob: string; nameMatches: boolean } | null;
}
export interface VerificationItem {
  kind: PartnerDocumentKind;
  label: string;
  hint: string | null;
  numberLabel: string | null;
  hasExpiry: boolean;
  optional: boolean;
  digilocker: boolean;
  /** VERIFIED / EXPIRING (valid, <30 days left) / PENDING / REJECTED / EXPIRED / MISSING */
  state: 'VERIFIED' | 'EXPIRING' | PartnerDocumentStatus | 'MISSING';
  valid: PartnerDocument | null;
  latest: PartnerDocument | null;
}
export interface VerificationStatus {
  role: string;
  complete: boolean;
  missing: number;
  inReview: number;
  items: VerificationItem[];
  digilocker: { available: boolean };
}
export interface AdminDocumentRow extends PartnerDocument {
  label: string;
  hasExpiry: boolean;
  mimeType: string | null;
  user: { _id: string; name: string; role: string } | null;
}
