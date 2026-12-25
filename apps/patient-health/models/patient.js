/**
 * Patient Model
 *
 * Represents end-users (consumers) who book healthcare services
 */

const mongoose = require('mongoose');
const { hashPassword, comparePassword, upgradeAfterSignIn } = require('@nocturnal/shared').passwordHash;

const PatientSchema = new mongoose.Schema({
  // Basic Information
  name: {
    type: String,
    required: [true, 'Please provide a name'],
    trim: true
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
    minlength: [6, 'Password must be at least 6 characters'],
    select: false
  },
  phone: {
    type: String,
    required: [true, 'Please provide a phone number'],
    unique: true,
    match: [/^[6-9]\d{9}$/, 'Please provide a valid Indian mobile number']
  },

  // Personal Details
  dateOfBirth: Date,
  gender: {
    type: String,
    enum: ['Male', 'Female', 'Other']
  },
  bloodGroup: {
    type: String,
    enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
  },

  // Profile Photo
  profilePhoto: {
    url: String,
    publicId: String,
    uploadedAt: Date
  },

  // Primary Address
  address: {
    street: String,
    landmark: String,
    city: String,
    state: String,
    pincode: String,
    coordinates: {
      lat: Number,
      lng: Number
    }
  },

  // Additional Addresses (for multi-location bookings)
  savedAddresses: [{
    label: String, // Home, Office, Parents' Home
    street: String,
    landmark: String,
    city: String,
    state: String,
    pincode: String,
    coordinates: {
      lat: Number,
      lng: Number
    },
    isDefault: Boolean
  }],

  // Medical History
  medicalHistory: {
    // Chronic Conditions
    conditions: [{
      name: String, // Diabetes, Hypertension, Asthma
      diagnosedDate: Date,
      severity: String, // Mild, Moderate, Severe
      notes: String
    }],

    // Allergies
    allergies: [{
      allergen: String, // Peanuts, Penicillin, Dust
      reaction: String, // Rash, Breathing difficulty
      severity: String
    }],

    // Current Medications
    currentMedications: [{
      name: String,
      dosage: String,
      frequency: String,
      startDate: Date,
      prescribedBy: String
    }],

    // Past Surgeries
    surgeries: [{
      name: String,
      date: Date,
      hospital: String,
      surgeon: String,
      complications: String
    }],

    // Family History
    familyHistory: [{
      relation: String, // Father, Mother, Sibling
      condition: String,
      notes: String
    }],

    // Habits
    habits: {
      smoking: { type: Boolean, default: false },
      alcohol: { type: Boolean, default: false },
      exercise: String, // Never, Rarely, Regularly
      diet: String // Vegetarian, Non-vegetarian, Vegan
    }
  },

  // Emergency Contact (primary — retained for backward compatibility)
  emergencyContact: {
    name: String,
    relation: String,
    phone: String,
    email: String
  },

  // MedRush SOS: multiple contacts notified when an emergency booking is
  // triggered (in addition to the primary contact above).
  emergencyContacts: [{
    name: String,
    relation: String,
    phone: String,
    notifyOnSos: { type: Boolean, default: true }
  }],

  // Preferred UI / communication language.
  preferredLanguage: {
    type: String,
    default: 'en'
  },

  // Insurance Details
  insurance: {
    hasInsurance: { type: Boolean, default: false },
    provider: String,
    policyNumber: String,
    policyType: String, // Individual, Family Floater
    coverageAmount: Number,
    validFrom: Date,
    validUpto: Date,
    tpa: String, // Third Party Administrator
    policyDocument: String // URL
  },

  // Payment Methods
  savedPaymentMethods: [{
    type: String, // UPI, Card, NetBanking
    details: String, // Last 4 digits, UPI ID
    isDefault: Boolean
  }],

  // Preferences
  preferences: {
    language: { type: String, default: 'English' },
    gender: String, // Prefer male/female nurse
    notificationChannels: {
      sms: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      whatsapp: { type: Boolean, default: false },
      push: { type: Boolean, default: true }
    }
  },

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
  phoneVerified: {
    type: Boolean,
    default: false
  },
  // Which Terms & Privacy Policy version they agreed to at sign-up, and when (constants/legal.js).
  consent: {
    version: String,
    acceptedAt: Date
  },
  // Linked Google account (Continue with Google). Sparse-unique: one Nabz
  // account per Google identity.
  googleId: {
    type: String,
    select: false
  },
  emailVerified: {
    type: Boolean,
    default: false
  },

  // Stats
  totalBookings: {
    type: Number,
    default: 0
  },
  totalSpent: {
    type: Number,
    default: 0
  },
  // Unpaid late-cancellation fees, added to the next visit's bill.
  pendingDues: {
    type: Number,
    default: 0,
    min: 0
  },

  // Health Intake Status (for Patient Analytics Dashboard)
  intakeStatus: {
    type: String,
    enum: ['NOT_STARTED', 'PENDING_PATIENT', 'PENDING_REVIEW', 'APPROVED'],
    default: 'NOT_STARTED'
  },
  intakeCompletedAt: Date,
  intakeApprovedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  intakeAssignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User' // Doctor assigned to review
  },
  intakeAssignedAt: Date,

  // Current health record version (links to HealthRecord)
  currentHealthRecordVersion: {
    type: Number,
    default: 0
  },

  // Emergency summary reference
  emergencySummaryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EmergencySummary'
  },

  // Quick flag for dashboard alerts
  hasAbnormalMetrics: {
    type: Boolean,
    default: false
  },

  // Referral
  referralCode: String,
  referredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Patient'
  },
  // Saved medicines (the hearts in the app), newest first, at most 100
  // (services/pharmacyService.js saveSavedMedicines). Not returned by default.
  savedMedicines: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' }], default: undefined, select: false },
  // Saved booking preferences ("Use my saved preferences").
  carePreferences: {
    preferredGender: { type: String, enum: ['ANY', 'FEMALE', 'MALE'] },
    preferredProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    allowSubstitute: Boolean,
    language: { type: String, maxlength: 30 },
    street: { type: String, maxlength: 200 },
    city: { type: String, maxlength: 80 },
    pincode: { type: String, maxlength: 6 },
    updatedAt: Date
  },
  // A Nabz partner's code used at sign-up; rewards them after the first order.
  referredByPartner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  partnerReferralRewardedAt: Date,

  // Security
  passwordChangedAt: Date,
  sessionVersion: {
    type: Number,
    default: 0,
    min: 0,
    select: false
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

  // Timestamps
  lastActive: Date,
  deletedAt: Date // Soft delete

}, {
  timestamps: true
});

// Hash password before saving and track password change time
PatientSchema.pre('save', async function() {
  if (this.isModified('password')) {
    this.password = await hashPassword(this.password);
    if (!this.isNew) {
      this.passwordChangedAt = new Date();
    }
  }
});

// Compare password method
PatientSchema.methods.comparePassword = async function(candidatePassword) {
  try {
    const ok = await comparePassword(candidatePassword, this.password);
    if (ok) await upgradeAfterSignIn(this, candidatePassword); // bcrypt → Argon2id, once
    return ok;
  } catch (error) {
    throw new Error('Password comparison failed', { cause: error });
  }
};

// Generate referral code
PatientSchema.pre('save', function() {
  if (!this.referralCode) {
    this.referralCode = 'PAT' + Math.random().toString(36).substring(2, 8).toUpperCase();
  }
});

// Indexes
// Note: email and phone already indexed via unique: true in schema
PatientSchema.index({ referralCode: 1 });
PatientSchema.index({ googleId: 1 }, { unique: true, sparse: true });
PatientSchema.index({ 'address.city': 1, 'address.pincode': 1 });
PatientSchema.index({ isActive: 1, isVerified: 1 });
PatientSchema.index({ createdAt: -1 });

module.exports = mongoose.models.Patient || mongoose.model('Patient', PatientSchema);
