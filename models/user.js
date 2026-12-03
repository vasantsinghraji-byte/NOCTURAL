const mongoose = require('mongoose');
const { hashPassword, comparePassword, upgradeAfterSignIn } = require('../utils/passwordHash');
const { encrypt, decrypt } = require('../utils/encryption');
const { STAFF_ROLES, SPECIALIZATIONS, EMPLOYMENT_STATUSES, SHIFT_PREFERENCES } = require('../constants/enums');
const logger = require('../utils/logger');

const UserSchema = new mongoose.Schema({
  // Basic Information
  name: {
    type: String,
    required: [true, 'Please provide a name'],
    trim: true,
    maxlength: [100, 'Name cannot be more than 100 characters']
  },
  email: {
    type: String,
    required: [true, 'Please provide an email'],
    unique: true,
    lowercase: true,
    match: [/^[\w.+-]+@([\w-]+\.)+[\w-]{2,24}$/, 'Please provide a valid email']
  },
  password: {
    type: String,
    required: [true, 'Please provide a password'],
    minlength: [8, 'Password must be at least 8 characters'],
    select: false
  },
  phone: {
    type: String,
    required: false
  },
  role: {
    type: String,
    enum: STAFF_ROLES,
    required: true
  },

  // Profile Photo
  profilePhoto: {
    url: String,
    publicId: String, // For cloud storage (Cloudinary/S3)
    uploadedAt: Date
  },

  // Professional Details (for doctors)
  professional: {
    mciNumber: String,
    stateMedicalCouncil: String,
    primarySpecialization: {
      type: String,
      enum: SPECIALIZATIONS
    },
    secondarySpecializations: [{
      type: String
    }], // Max 3
    yearsOfExperience: Number,
    currentEmploymentStatus: {
      type: String,
      enum: EMPLOYMENT_STATUSES
    },

    // Skills
    proceduralSkills: [{
      type: String
    }],

    // Preferences
    preferredShiftTimes: [{
      type: String,
      enum: SHIFT_PREFERENCES
    }],
    serviceRadius: {
      type: Number, // in kilometers
      default: 20
    },
    minimumRate: {
      type: Number, // per hour in rupees
      default: 0
    }
  },

  // Documents (MANDATORY for doctors)
  documents: {
    mciCertificate: {
      url: String,
      publicId: String,
      verified: { type: Boolean, default: false },
      uploadedAt: Date
    },
    photoId: {
      url: String,
      publicId: String,
      verified: { type: Boolean, default: false },
      uploadedAt: Date
    },
    mbbsDegree: {
      url: String,
      publicId: String,
      verified: { type: Boolean, default: false },
      uploadedAt: Date
    },
    additionalCertificates: [{
      name: String,
      url: String,
      publicId: String,
      uploadedAt: Date
    }]
  },

  // Bank Details
  bankDetails: {
    accountHolderName: String,
    accountNumber: String,
    ifscCode: String,
    bankName: String,
    branchName: String,
    panCard: String,
    gstNumber: String,
    verified: { type: Boolean, default: false }
  },

  // Profile Completion
  profileStrength: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },

  onboardingCompleted: {
    type: Boolean,
    default: false
  },

  onboardingStep: {
    type: Number,
    default: 1,
    min: 1,
    max: 4
  },

  // Performance Metrics
  rating: {
    type: Number,
    default: 0,
    min: 0,
    max: 5
  },
  totalReviews: {
    type: Number,
    default: 0
  },
  completedDuties: {
    type: Number,
    default: 0
  },
  completionRate: {
    type: Number,
    default: 100
  },
  averageResponseTime: {
    type: Number, // in minutes
    default: 0
  },
  rebookingRate: {
    type: Number, // percentage
    default: 0
  },

  // Structured tenant reference for hospital-scoped admins.
  hospitalId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hospital',
    required: function() {
      return this.role === 'admin';
    }
  },

  // Location
  location: {
    city: String,
    state: String,
    coordinates: {
      lat: Number,
      lng: Number
    },
    address: String
  },

  // Legacy fields for compatibility
  specialty: {
    type: String
  },
  licenseNumber: String,

  // Account Status
  isActive: {
    type: Boolean,
    default: true
  },

  // Password sign-in lockout (utils/attemptGuard.js): tries in the current
  // window and when the lock ends. Never returned by default.
  loginGuard: {
    failed: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false }
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  verifiedAt: Date,

  // Preferences
  notificationSettings: {
    email: { type: Boolean, default: true },
    sms: { type: Boolean, default: true },
    push: { type: Boolean, default: true },
    newShifts: { type: Boolean, default: true },
    applicationStatus: { type: Boolean, default: true },
    payments: { type: Boolean, default: true },
    reviews: { type: Boolean, default: true }
  },

  // Availability
  isAvailableForShifts: {
    type: Boolean,
    default: true
  },

  lastActive: Date,

  // Security
  passwordChangedAt: Date,
  sessionVersion: {
    type: Number,
    default: 0,
    min: 0,
    select: false
  },
  // Admin two-step login (authenticator app). Secrets are AES-GCM encrypted and
  // never selected by default; recovery codes are stored only as HMAC hashes.
  adminMfa: {
    totpSecret: { type: String, select: false },
    pendingSecret: { type: String, select: false },
    pendingCreatedAt: { type: Date, select: false },
    enabledAt: Date,
    lastUsedStep: { type: Number, select: false },
    recoveryCodes: {
      type: [{ hash: { type: String, required: true }, usedAt: Date, _id: false }],
      select: false,
      default: undefined
    },
    failedAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false }
  },
  webAuthnCredentials: {
    type: [{
      credentialId: { type: String, required: true },
      publicKey: { type: String, required: true },
      counter: { type: Number, default: 0 },
      transports: [String],
      deviceType: String,
      backedUp: Boolean,
      name: String,
      createdAt: { type: Date, default: Date.now },
      lastUsedAt: Date
    }],
    default: [],
    select: false
  },

  // Staging smoke accounts are auto-expired by TTL as a CI interruption safety net.
  smokeTestExpiresAt: {
    type: Date,
    select: false
  },

  // Admin team member (role ops_admin): the admin sections and partner types
  // the main admin gave them. Enforced by middleware/adminAccess.js.
  adminAccess: {
    sections: { type: [String], default: undefined },
    partnerKinds: { type: [String], default: undefined },
    // Most money they may give back on one order (constants/adminAccess.js REFUND_TIERS).
    refundTier: { type: String, enum: ['NONE', 'SUPPORT', 'MANAGER'] },
    updatedAt: Date,
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },

  // ── MedRush quick-commerce fields ──────────────────────────────────────
  // Pharmacy store this account belongs to (role: pharmacy_vendor).
  pharmacyVendor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PharmacyVendor'
  },
  // Live GeoJSON location for on-field staff/riders (distinct from the
  // address-style `location` field above). Used for nearest-match queries.
  // NOTE: no `default` on `type` — a default would create a partial
  // { type:'Point' } (no coordinates) on every user, which a 2dsphere index
  // rejects. Writers must set both `type` and `coordinates` together.
  currentLocation: {
    type: { type: String, enum: ['Point'] },
    // No default: an empty array would make the 2dsphere index reject the user.
    coordinates: { type: [Number], default: undefined }, // [lng, lat]
    updatedAt: Date // heartbeat: staff are discoverable only while this is fresh
  },
  // Real-time availability for dispatch (staff / riders).
  isOnline: { type: Boolean, default: false },
  isAvailable: { type: Boolean, default: false },
  averageResponseTimeMs: { type: Number, default: 0 },
  // Home-service catalog entries this provider offers.
  servicesOffered: [{ type: String }],
  // Home-care staff profile shown to patients (trust layer). Verification flags
  // are set only by platform admins after checking documents.
  // Where partner payouts go (services/payoutService.js). The account number
  // is encrypted and never returned by default.
  payout: {
    method: { type: String, enum: ['UPI', 'BANK'] },
    upiId: { type: String, lowercase: true, trim: true },
    accountName: String,
    accountNumberEnc: { type: String, select: false },
    accountLast4: String,
    ifsc: { type: String, uppercase: true },
    bankName: String,
    updatedAt: Date
  },
  // Partner referral programme (services/partnerReferralService.js).
  referral: {
    code: { type: String, uppercase: true, trim: true },
    credits: { type: Number, default: 0, min: 0 }, // jobs left at the reduced commission
    successful: { type: Number, default: 0 },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rewardedAt: Date // when this partner's first job rewarded their referrer
  },
  careProfile: {
    qualification: String, // e.g. B.Sc Nursing, GNM, BPT
    registrationNumber: String, // nursing council / physio council registration
    gender: { type: String, enum: ['FEMALE', 'MALE', 'OTHER'] },
    languages: [{ type: String }],
    bio: { type: String, maxlength: 400 },
    verification: {
      idVerified: { type: Boolean, default: false },
      policeVerified: { type: Boolean, default: false },
      councilVerified: { type: Boolean, default: false },
      vaccinated: { type: Boolean, default: false },
      verifiedAt: Date,
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
    },
    // Worked out daily from the last 60 days (services/reliabilityService.js).
    reliability: {
      score: { type: Number, min: 0, max: 100 },
      onTimeRate: Number,
      completionRate: Number,
      visits: Number,
      updatedAt: Date
    }
  },
  // Delivery partner vehicle details.
  vehicle: {
    type: { type: String, enum: ['BIKE', 'SCOOTER', 'BICYCLE', 'CAR', 'OTHER'] },
    registrationNumber: String
  }

}, {
  timestamps: true
});

// REMOVED - Duplicate pre-save hook moved to line 371 (combined version)

// Method to calculate profile strength
UserSchema.methods.calculateProfileStrength = function() {
  let strength = 0;

  // Basic info (25%)
  if (this.name) strength += 5;
  if (this.email) strength += 5;
  if (this.phone) strength += 5;
  if (this.profilePhoto && this.profilePhoto.url) strength += 10;

  if (this.role === 'doctor') {
    // Professional details (30%)
    if (this.professional) {
      if (this.professional.mciNumber) strength += 10;
      if (this.professional.primarySpecialization) strength += 10;
      if (this.professional.yearsOfExperience) strength += 5;
      if (this.professional.proceduralSkills && this.professional.proceduralSkills.length > 0) strength += 5;
    }

    // Documents (30%)
    if (this.documents) {
      if (this.documents.mciCertificate && this.documents.mciCertificate.url) strength += 10;
      if (this.documents.photoId && this.documents.photoId.url) strength += 10;
      if (this.documents.mbbsDegree && this.documents.mbbsDegree.url) strength += 10;
    }

    // Bank details (10%)
    if (this.bankDetails) {
      if (this.bankDetails.accountNumber && this.bankDetails.ifscCode) strength += 10;
    }

    // Preferences (5%)
    if (this.professional && this.professional.preferredShiftTimes && this.professional.preferredShiftTimes.length > 0) strength += 5;
  }

  this.profileStrength = Math.min(strength, 100);
  return this.profileStrength;
};

// Method to get missing profile fields
UserSchema.methods.getMissingFields = function() {
  const missing = [];

  if (!this.profilePhoto || !this.profilePhoto.url) missing.push('Profile Photo');

  if (this.role === 'doctor') {
    if (!this.professional || !this.professional.mciNumber) missing.push('MCI Registration Number');
    if (!this.professional || !this.professional.primarySpecialization) missing.push('Primary Specialization');
    if (!this.professional || !this.professional.yearsOfExperience) missing.push('Years of Experience');
    if (!this.documents || !this.documents.mciCertificate || !this.documents.mciCertificate.url) missing.push('MCI Certificate');
    if (!this.documents || !this.documents.photoId || !this.documents.photoId.url) missing.push('Photo ID');
    if (!this.documents || !this.documents.mbbsDegree || !this.documents.mbbsDegree.url) missing.push('MBBS Degree');
    if (!this.bankDetails || !this.bankDetails.accountNumber) missing.push('Bank Account Details');
    if (!this.professional || !this.professional.proceduralSkills || this.professional.proceduralSkills.length === 0) missing.push('Procedural Skills');
  }

  return missing;
};

// COMBINED pre-save hook: Handle password hashing AND bank details encryption
UserSchema.pre('save', async function() {
  // 1. Hash password if modified
  if (this.isModified('password')) {
    this.password = await hashPassword(this.password);
    if (!this.isNew) {
      this.passwordChangedAt = new Date();
    }
  }

  // 2. Encrypt bank account number if modified
  if (this.isModified('bankDetails.accountNumber') && this.bankDetails && this.bankDetails.accountNumber) {
    // Only encrypt if not already encrypted (check format)
    if (!this.bankDetails.accountNumber.includes(':')) {
      this.bankDetails.accountNumber = encrypt(this.bankDetails.accountNumber);
    }
  }

  // 3. Encrypt PAN card if modified
  if (this.isModified('bankDetails.panCard') && this.bankDetails && this.bankDetails.panCard) {
    if (!this.bankDetails.panCard.includes(':')) {
      this.bankDetails.panCard = encrypt(this.bankDetails.panCard);
    }
  }
});

// Method to get decrypted bank details (for authorized access only)
UserSchema.methods.getDecryptedBankDetails = function() {
  if (!this.bankDetails) return null;

  const hasBankDetails = [
    this.bankDetails.accountHolderName,
    this.bankDetails.accountNumber,
    this.bankDetails.ifscCode,
    this.bankDetails.bankName,
    this.bankDetails.branchName,
    this.bankDetails.panCard,
    this.bankDetails.gstNumber
  ].some(Boolean);

  if (!hasBankDetails) return null;

  try {
    return {
      accountHolderName: this.bankDetails.accountHolderName,
      accountNumber: this.bankDetails.accountNumber ? decrypt(this.bankDetails.accountNumber) : null,
      ifscCode: this.bankDetails.ifscCode,
      bankName: this.bankDetails.bankName,
      branchName: this.bankDetails.branchName,
      panCard: this.bankDetails.panCard ? decrypt(this.bankDetails.panCard) : null,
      gstNumber: this.bankDetails.gstNumber,
      verified: this.bankDetails.verified
    };
  } catch (error) {
    logger.error('Error decrypting bank details', { error: error.message, userId: this._id });
    return null;
  }
};

// Compare password method
UserSchema.methods.comparePassword = async function(candidatePassword) {
  try {
    const ok = await comparePassword(candidatePassword, this.password);
    if (ok) await upgradeAfterSignIn(this, candidatePassword); // bcrypt → Argon2id, once
    return ok;
  } catch (error) {
    throw new Error('Password comparison failed', { cause: error });
  }
};

// Database Indexes for Performance
// Note: email index created automatically by unique: true in schema
UserSchema.index({ role: 1 });
UserSchema.index({ 'referral.code': 1 }, { unique: true, sparse: true });
UserSchema.index({ 'professional.primarySpecialization': 1 });
UserSchema.index({ 'professional.mciNumber': 1 });
UserSchema.index({ createdAt: -1 });
UserSchema.index({ isActive: 1, role: 1 });
// Compound indexes for common query patterns
UserSchema.index({ role: 1, 'professional.primarySpecialization': 1, isActive: 1 }); // Doctor search by specialty
UserSchema.index({ 'location.city': 1, 'location.state': 1, role: 1 }); // Location-based search
UserSchema.index({ role: 1, rating: -1, completedDuties: -1 }); // Top-rated doctors
UserSchema.index({ role: 1, isAvailableForShifts: 1, isActive: 1 }); // Available doctors
UserSchema.index({ lastActive: -1 }); // Recent activity tracking
UserSchema.index({ smokeTestExpiresAt: 1 }, { expireAfterSeconds: 0 });
// MedRush: nearest-available staff/rider dispatch and vendor scoping
UserSchema.index({ currentLocation: '2dsphere' });
UserSchema.index({ role: 1, isOnline: 1, isAvailable: 1 });
UserSchema.index({ pharmacyVendor: 1 });

module.exports = mongoose.models.User || mongoose.model('User', UserSchema);
