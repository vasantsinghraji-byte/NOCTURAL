const multer = require('multer');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');
const storageConfig = require('../config/storage');
const { createMagicByteValidatedStream } = require('../utils/uploadMagicByteValidator');
const { detectFileTypeFromBuffer } = require('../utils/fileTypeDetector');

// Ensure upload directories exist (only for local storage)
const uploadDirs = [
  'uploads/profile-photos',
  'uploads/documents/mci',
  'uploads/documents/degrees',
  'uploads/documents/ids',
  'uploads/documents/certificates',
  'uploads/investigation-reports'
];

// Initialize upload directories asynchronously (only for local storage)
const initializeUploadDirs = async () => {
  if (!storageConfig.USE_LOCAL) {
    logger.info('Using cloud storage (S3/GCS) - skipping local directory initialization');
    return;
  }

  const promises = uploadDirs.map(async (dir) => {
    const fullPath = path.join(__dirname, '..', dir);
    try {
      await fs.promises.mkdir(fullPath, { recursive: true });
    } catch (error) {
      // Directory might already exist, that's OK
      if (error.code !== 'EEXIST') {
        logger.error('Failed to create upload directory', { path: fullPath, error: error.message });
      }
    }
  });

  await Promise.all(promises);
};

// Initialize directories (non-blocking)
initializeUploadDirs().catch(err => logger.error('Failed to initialize upload directories', { error: err.message }));

// Set upload type middleware for GCS path organization
const setUploadType = (type) => {
  return (req, res, next) => {
    req.uploadType = type;
    next();
  };
};

// Use storage from config (GCS or local based on environment)
const storage = storageConfig.storage;

// File filter for validation - checks MIME type AND extension
const fileFilter = (req, file, cb) => {
  // Allowed MIME types (more secure than extension checking)
  const allowedImageMimes = ['image/jpeg', 'image/jpg', 'image/png'];
  const allowedDocMimes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];

  // Allowed extensions (as backup validation)
  const allowedImageExts = /jpeg|jpg|png/;
  const allowedDocExts = /jpeg|jpg|png|pdf/;

  const extname = path.extname(file.originalname).toLowerCase();
  const ext = extname.slice(1); // Remove the dot
  const mimetype = file.mimetype.toLowerCase();

  logger.info('File Upload Attempt', {
    fieldname: file.fieldname,
    originalname: file.originalname,
    mimetype: file.mimetype,
    size: file.size,
    userId: req.user ? req.user._id : 'anonymous'
  });

  // Profile photos and medicine pack photos - only images
  if (file.fieldname === 'profilePhoto' || file.fieldname === 'medicinePhoto') {
    if (allowedImageMimes.includes(mimetype) && allowedImageExts.test(ext)) {
      cb(null, true);
    } else {
      logger.logSecurity('invalid_file_upload', {
        fieldname: file.fieldname,
        mimetype,
        extension: ext,
        userId: req.user ? req.user._id : 'anonymous',
        reason: 'Invalid MIME type or extension for photo'
      });
      cb(Object.assign(new Error('Photos must be JPG, JPEG, or PNG with valid MIME type'), { statusCode: 400 }), false);
    }
  }
  // Documents - images or PDFs
  else {
    if (allowedDocMimes.includes(mimetype) && allowedDocExts.test(ext)) {
      cb(null, true);
    } else {
      logger.logSecurity('invalid_file_upload', {
        fieldname: file.fieldname,
        mimetype,
        extension: ext,
        userId: req.user ? req.user._id : 'anonymous',
        reason: 'Invalid MIME type or extension for document'
      });
      cb(Object.assign(new Error('Documents must be JPG, JPEG, PNG, or PDF with valid MIME type'), { statusCode: 400 }), false);
    }
  }
};

// Configure multer
const upload = multer({
  storage: storage,
  limits: storageConfig.limits,
  fileFilter: fileFilter
});

const resolveValidatedUploadPath = (file) =>
  storageConfig.resolveLocalFile(storageConfig.getStorageKey(file));

const cleanupValidatedFiles = async (validatedFiles, warning) => {
  await Promise.all(validatedFiles.map(({ file, filePath }) =>
    fs.promises.unlink(filePath) // lgtm[js/path-injection]
      .catch(error => logger.warn(warning, {
      path: storageConfig.getStorageKey(file),
      error: error.message
      }))
  ));
};

/**
 * Validate uploaded file using magic numbers (file signature)
 * This prevents MIME type spoofing attacks
 * Note: This only works for local storage - GCS files are validated differently
 */
const validateFileType = async (req, res, next) => {
  let filesToValidate = [];
  let validatedFiles = [];
  try {
    if (!req.file && !req.files) {
      return next();
    }

    // Skip for cloud uploads: S3/GCS engines validate magic bytes while streaming
    if (storageConfig.USE_CLOUD) {
      return next();
    }

    if (req.file) {
      filesToValidate.push(req.file);
    }

    if (req.files) {
      if (Array.isArray(req.files)) {
        filesToValidate.push(...req.files);
      } else {
        // Handle field-based files
        Object.values(req.files).forEach(fileArray => {
          filesToValidate.push(...fileArray);
        });
      }
    }

    validatedFiles = filesToValidate.map(file => ({
      file,
      filePath: resolveValidatedUploadPath(file)
    }));

    // Validate each file's magic numbers
    for (const { file, filePath } of validatedFiles) {
      // Use async file reading (non-blocking)
      const buffer = await fs.promises.readFile(filePath); // lgtm[js/path-injection]
      const fileTypeResult = await detectFileTypeFromBuffer(buffer);

      if (!fileTypeResult) {
        await cleanupValidatedFiles(validatedFiles, 'Failed to delete invalid upload batch file');
        logger.logSecurity('file_validation_failed', {
          filename: file.filename,
          reason: 'Could not determine file type from magic numbers',
          userId: req.user ? req.user._id : 'anonymous'
        });
        return res.status(400).json({
          success: false,
          message: 'Invalid file: Could not verify file type'
        });
      }

      // Check if detected MIME type matches what was declared
      const allowedMimes = ['image/jpeg', 'image/png', 'application/pdf'];
      if (!allowedMimes.includes(fileTypeResult.mime)) {
        await cleanupValidatedFiles(validatedFiles, 'Failed to delete invalid upload batch file');
        logger.logSecurity('file_type_mismatch', {
          filename: file.filename,
          declaredMime: file.mimetype,
          actualMime: fileTypeResult.mime,
          userId: req.user ? req.user._id : 'anonymous'
        });
        return res.status(400).json({
          success: false,
          message: `Invalid file type detected: ${fileTypeResult.mime}`
        });
      }

      if (fileTypeResult.mime !== file.mimetype &&
          !(file.mimetype === 'image/jpg' && fileTypeResult.mime === 'image/jpeg')) {
        await cleanupValidatedFiles(validatedFiles, 'Failed to delete mismatched upload batch file');
        logger.logSecurity('file_type_mismatch', {
          filename: file.filename,
          declaredMime: file.mimetype,
          actualMime: fileTypeResult.mime,
          userId: req.user ? req.user._id : 'anonymous'
        });
        return res.status(400).json({
          success: false,
          message: 'File content does not match declared MIME type'
        });
      }

      logger.logFileUpload(file.filename, req.user ? req.user._id : 'anonymous', true);
    }

    next();
  } catch (error) {
    await cleanupValidatedFiles(validatedFiles, 'Failed to clean upload after validation error');
    logger.error('File Validation Error', {
      error: error.message,
      userId: req.user ? req.user._id : 'anonymous'
    });
    next(error);
  }
};

/**
 * Create multer upload instance for investigation reports
 * Allows PDF and image files with higher size limits
 * Uses GCS in production, local disk in development
 */
const createReportUpload = () => {
  let reportStorage;

  if (storageConfig.USE_S3) {
    // S3 engine streams through the same magic-byte validator as GCS below
    reportStorage = storageConfig.createS3StorageEngine((req, file) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
      const ext = path.extname(file.originalname);
      const dateFolder = new Date().toISOString().split('T')[0];
      return `investigation-reports/${dateFolder}/report-${req.user._id}-${uniqueSuffix}${ext}`;
    });
  } else if (storageConfig.USE_GCS && storageConfig.gcsBucket) {
    // Custom GCS storage engine for investigation reports
    reportStorage = {
      _handleFile: function(req, file, cb) {
        if (!storageConfig.gcsBucket) {
          return cb(new Error('Google Cloud Storage not initialized'));
        }

        try {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
          const ext = path.extname(file.originalname);
          const dateFolder = new Date().toISOString().split('T')[0];
          const key = `investigation-reports/${dateFolder}/report-${req.user._id}-${uniqueSuffix}${ext}`;

          const blob = storageConfig.gcsBucket.file(key);
          const blobStream = blob.createWriteStream({
            resumable: false,
            metadata: {
              contentType: file.mimetype,
              metadata: {
                fieldName: file.fieldname,
                uploadedBy: req.user ? req.user._id.toString() : 'anonymous',
                uploadDate: new Date().toISOString()
              }
            }
          });

          const validatedUpload = createMagicByteValidatedStream(file, {
            userId: req.user ? req.user._id.toString() : 'anonymous'
          });
          let callbackCalled = false;

          const done = (error, result) => {
            if (callbackCalled) return;
            callbackCalled = true;
            cb(error, result);
          };

          const abortUpload = (error) => {
            blobStream.destroy(error);
            blob.delete().catch(deleteError => {
              logger.warn('Failed to delete rejected report upload from GCS', {
                key,
                error: deleteError.message
              });
            });
            done(error);
          };

          validatedUpload.stream.on('error', abortUpload);
          file.stream.on('error', abortUpload);

          file.stream.pipe(validatedUpload.stream).pipe(blobStream);

          blobStream.on('error', (error) => {
            done(error);
          });

          blobStream.on('finish', () => {
            const publicUrl = `https://storage.googleapis.com/${process.env.GCS_BUCKET}/${key}`;
            done(null, {
              key: key,
              location: publicUrl,
              bucket: process.env.GCS_BUCKET,
              size: validatedUpload.getSize(),
              mimetype: file.mimetype,
              filename: key
            });
          });
        } catch (error) {
          cb(error);
        }
      },
      _removeFile: function(req, file, cb) {
        if (!storageConfig.gcsBucket || !file.key) {
          return cb(null);
        }
        storageConfig.gcsBucket.file(file.key).delete()
          .then(() => cb(null))
          .catch((error) => cb(error));
      }
    };
  } else {
    // Fallback to local storage for development
    reportStorage = multer.diskStorage({
      destination: (_req, _file, cb) => {
        const dir = path.join(__dirname, '..', 'uploads/investigation-reports');
        fs.mkdir(dir, { recursive: true }, (err) => {
          if (err && err.code !== 'EEXIST') {
            return cb(err);
          }
          cb(null, dir);
        });
      },
      filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, `report-${req.user._id}-${uniqueSuffix}${ext}`);
      }
    });
  }

  const reportFileFilter = (req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
    const allowedExts = /jpeg|jpg|png|pdf/;
    const extname = path.extname(file.originalname).toLowerCase().slice(1);

    if (allowedMimes.includes(file.mimetype.toLowerCase()) && allowedExts.test(extname)) {
      cb(null, true);
    } else {
      logger.logSecurity('invalid_report_upload', {
        mimetype: file.mimetype,
        extension: extname,
        userId: req.user ? req.user._id : 'anonymous'
      });
      cb(Object.assign(new Error('Investigation reports must be JPG, PNG, or PDF files'), { statusCode: 400 }), false);
    }
  };

  return multer({
    storage: reportStorage,
    limits: {
      fileSize: 20 * 1024 * 1024, // 20MB per file for reports
      files: 10 // Max 10 files per report
    },
    fileFilter: reportFileFilter
  });
};

// Export upload middleware configurations
module.exports = {
  // Single file uploads (with validation)
  uploadProfilePhoto: [upload.single('profilePhoto'), validateFileType],
  // Admin: a pack photo for a master medicine (route validates :id first)
  uploadMedicinePhoto: [upload.single('medicinePhoto'), validateFileType],
  uploadMCICertificate: [upload.single('mciCertificate'), validateFileType],
  uploadMBBSDegree: [upload.single('mbbsDegree'), validateFileType],
  uploadPhotoId: [upload.single('photoId'), validateFileType],
  uploadCertificate: [upload.single('certificate'), validateFileType],
  // MedRush: patient prescription image/PDF for pharmacy orders
  uploadPrescription: [upload.single('prescription'), validateFileType],
  // Partner verification document (Aadhaar masked copy, licences, certificates)
  uploadPartnerDocument: [upload.single('partnerDocument'), validateFileType],
  // Path lab report (PDF / image) for a lab order
  uploadLabReport: [upload.single('report'), validateFileType],
  // Photo of a damaged or wrong item for a support ticket
  uploadTicketPhoto: [upload.single('ticketPhoto'), validateFileType],

  // Multiple document uploads
  uploadDocuments: [
    upload.fields([
      { name: 'mciCertificate', maxCount: 1 },
      { name: 'mbbsDegree', maxCount: 1 },
      { name: 'photoId', maxCount: 1 }
    ]),
    validateFileType
  ],

  // Investigation report upload factory
  createReportUpload,

  // File validation middleware (use AFTER multer middleware)
  validateFileType,

  // Upload type setters for GCS organization
  setUploadType,

  // Generic upload
  upload: upload,

  // Storage utilities
  storageConfig
};
