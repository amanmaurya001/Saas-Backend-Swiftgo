import { body, validationResult } from "express-validator";
import logger from "../utility/winston-log-auth.js";
import { v4 as uuidv4 } from "uuid";

// ========== VALIDATION ERROR HANDLER ==========
export const handleValidationErrors = (req, res, next) => {
  const requestId = uuidv4();
  const errors = validationResult(req);

  logger.info('Validation check initiated', {
    requestId,
    route: req.originalUrl,
    method: req.method,
    ip: req.ip
  });

  if (!errors.isEmpty()) {
    logger.warn('Validation failed', {
      requestId,
      route: req.originalUrl,
      errors: errors.array().map(err => ({
        field: err.path,
        message: err.msg
      })),
      ip: req.ip
    });

    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: errors.array().map(err => ({
        field: err.path,
        message: err.msg
      }))
    });
  }

  logger.info('Validation passed', { requestId, route: req.originalUrl });
  next();
};

// ========== ADVANCED SANITIZATION ==========
const sanitizeString = (value) => {
  if (typeof value !== 'string') return '';

  let sanitized = value
    .trim()
    // Remove script tags
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    // Remove all HTML tags
    .replace(/<[^>]*>/g, '')
    // Remove SQL injection keywords
    .replace(/(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|DECLARE|SCRIPT|JAVASCRIPT|ONERROR|ONLOAD)\b)/gi, '')
    // Remove SQL comments
    .replace(/(--|\/\*|\*\/|;)/g, '')
    // Remove dangerous special characters
    .replace(/['"`;\\<>]/g, '')
    // Remove null bytes
    .replace(/\0/g, '')
    // Remove control characters
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  return sanitized;
};

// Sanitize for names (allows apostrophes and hyphens)
const sanitizeName = (value) => {
  if (typeof value !== 'string') return '';

  let sanitized = value
    .trim()
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|DECLARE)\b)/gi, '')
    .replace(/(--|\/\*|\*\/|;)/g, '')
    .replace(/["`\\<>]/g, '') // Allow apostrophes for O'Brien, Mary-Jane
    .replace(/\0/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  return sanitized;
};

// Sanitize numbers only (strict)
const sanitizeNumeric = (value) => {
  if (typeof value !== 'string') return '';
  return value.replace(/[^0-9]/g, '');
};

// ========== REGISTRATION VALIDATION MIDDLEWARE ==========
export const validateRegistration = [

  body('name')
    .exists().withMessage('Name is required')
    .notEmpty().withMessage('Name cannot be empty')
    .isString().withMessage('Name must be a string')
    .trim()
    .customSanitizer(sanitizeName)
    .isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters')
    .matches(/^[a-zA-Z\s.'-]+$/).withMessage('Name can only contain letters, spaces, dots, hyphens, and apostrophes')
    .custom((value) => {
      // Check for repeated special characters (SQL injection pattern)
      if (/[.'-]{2,}/.test(value)) {
        throw new Error('Invalid name format');
      }
      return true;
    }),

  body('dob')
    .exists().withMessage('Date of birth is required')
    .notEmpty().withMessage('Date of birth cannot be empty')
    .trim()
    .customSanitizer(sanitizeString)
    .matches(/^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/)
    .withMessage('Date must be in YYYY-MM-DD format')
    .custom((value) => {
      const dob = new Date(value);
      const today = new Date();
      
      if (isNaN(dob.getTime())) {
        throw new Error('Invalid date');
      }
      
      const age = today.getFullYear() - dob.getFullYear();
      const monthDiff = today.getMonth() - dob.getMonth();
      
      let actualAge = age;
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
        actualAge--;
      }

      if (actualAge < 18 || actualAge > 120) {
        throw new Error('Age must be between 18 and 120 years');
      }
      
      if (dob > today) {
        throw new Error('Date of birth cannot be in the future');
      }
      
      return true;
    }),

  body('gender')
    .exists().withMessage('Gender is required')
    .notEmpty().withMessage('Gender cannot be empty')
    .trim()
    .toLowerCase()
    .customSanitizer(sanitizeString)
    .isIn(['male', 'female', 'other'])
    .withMessage('Gender must be male, female, or other'),

  body('username')
    .exists().withMessage('Username is required')
    .notEmpty().withMessage('Username cannot be empty')
    .trim()
    .customSanitizer(sanitizeString)
    .isLength({ min: 3, max: 30 }).withMessage('Username must be 3-30 characters')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Username can only contain letters, numbers, underscore, and hyphen')
    .custom((value) => {
      // Block common SQL injection patterns
      const blocked = ['admin', 'root', 'administrator', 'test', 'null', 'undefined'];
      if (blocked.includes(value.toLowerCase())) {
        throw new Error('This username is not allowed');
      }
      return true;
    }),

  body('password_hash')
    .exists().withMessage('Password is required')
    .notEmpty().withMessage('Password cannot be empty')
    .isString().withMessage('Password must be a string')
    .isLength({ min: 8, max: 128 })
    .withMessage('Password must be 8-128 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]+$/)
    .withMessage('Password must contain uppercase, lowercase, number & special char')
    .custom((value) => {
      // Check for common weak passwords
      const weakPasswords = ['password', '12345678', 'qwerty'];
      if (weakPasswords.some(weak => value.toLowerCase().includes(weak))) {
        throw new Error('Password is too weak');
      }
      return true;
    }),

  body('phone_no')
    .exists().withMessage('Phone number is required')
    .notEmpty().withMessage('Phone number cannot be empty')
    .trim()
    .customSanitizer(sanitizeNumeric)
    .matches(/^[6-9][0-9]{9}$/)
    .withMessage('Phone number must be 10 digits starting with 6-9')
    .isLength({ min: 10, max: 10 }).withMessage('Phone number must be exactly 10 digits'),

  body('email')
    .exists().withMessage('Email is required')
    .notEmpty().withMessage('Email cannot be empty')
    .trim()
    .toLowerCase()
    .customSanitizer(sanitizeString)
    .isEmail().withMessage('Invalid email format')
    .isLength({ max: 254 }).withMessage('Email must not exceed 254 characters')
    .normalizeEmail()
    .custom((value) => {
      // Block disposable email domains
      const disposableDomains = ['tempmail.com', 'throwaway.email', '10minutemail.com'];
      const domain = value.split('@')[1];
      if (disposableDomains.includes(domain)) {
        throw new Error('Disposable email addresses are not allowed');
      }
      return true;
    }),

  body('adhar_no')
    .exists().withMessage('Aadhar number is required')
    .notEmpty().withMessage('Aadhar number cannot be empty')
    .trim()
    .customSanitizer(sanitizeNumeric)
    .matches(/^[2-9][0-9]{11}$/)
    .withMessage('Aadhar number must be 12 digits and cannot start with 0 or 1')
    .isLength({ min: 12, max: 12 }).withMessage('Aadhar number must be exactly 12 digits'),

  body('business_type')
    .exists().withMessage('Business type is required')
    .notEmpty().withMessage('Business type cannot be empty')
    .trim()
    .customSanitizer(sanitizeString)
    .isLength({ min: 2, max: 50 })
    .withMessage('Business type must be 2-50 characters')
    .matches(/^[a-zA-Z0-9\s&,-]+$/)
    .withMessage('Business type contains invalid characters'),

  handleValidationErrors
];

// ========== OTP VERIFICATION ==========
export const validateOtpVerification = [

  body('registration_id')
    .exists().withMessage('Registration ID is required')
    .notEmpty().withMessage('Registration ID cannot be empty')
    .trim()
    .customSanitizer(sanitizeString)
    .isUUID(4).withMessage('Invalid registration ID format')
    .custom((value) => {
      // Additional UUID format validation
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(value)) {
        throw new Error('Invalid registration ID format');
      }
      return true;
    }),

  body('otp')
    .exists().withMessage('OTP is required')
    .notEmpty().withMessage('OTP cannot be empty')
    .trim()
    .customSanitizer(sanitizeNumeric)
    .matches(/^[0-9]{6}$/)
    .withMessage('OTP must be exactly 6 digits')
    .isLength({ min: 6, max: 6 }).withMessage('OTP must be exactly 6 digits'),

  handleValidationErrors
];

// ========== RESEND OTP ==========
export const validateResendOtp = [

  body('registration_id')
    .exists().withMessage('Registration ID is required')
    .notEmpty().withMessage('Registration ID cannot be empty')
    .trim()
    .customSanitizer(sanitizeString)
    .isUUID(4).withMessage('Invalid registration ID format')
    .custom((value) => {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(value)) {
        throw new Error('Invalid registration ID format');
      }
      return true;
    }),

  handleValidationErrors
];