import { body, param, validationResult } from 'express-validator';
import validator from 'validator';
import logger from '../utility/winston-log-auth.js';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * COMPREHENSIVE INPUT VALIDATION & SANITIZATION MIDDLEWARE
 * Protects against: XSS, SQL Injection, NoSQL Injection, Script Injection
 * All-in-One: Sanitizes + Validates in single middleware chain
 * ═══════════════════════════════════════════════════════════════════════
 */

/**
 * SQL Injection patterns to detect and block
 */
const SQL_INJECTION_PATTERNS = [
  /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|DECLARE)\b)/gi,
  /(--|;|\/\*|\*\/|xp_|sp_)/g,
  /('|"|\bOR\b|\bAND\b).*?(=|<|>)/gi,
  /\b(0x[0-9A-F]+)/gi,
  /(WAITFOR|DELAY|BENCHMARK|SLEEP)\s*\(/gi,
  /(CHAR|CONCAT|SUBSTRING|ASCII)\s*\(/gi
];

/**
 * NoSQL Injection patterns (MongoDB, etc.)
 */
const NOSQL_INJECTION_PATTERNS = [
  /\$where/gi,
  /\$ne/gi,
  /\$gt/gi,
  /\$lt/gi,
  /\$regex/gi,
  /\$in/gi,
  /\$nin/gi,
  /\$or/gi,
  /\$and/gi,
  /(\{\s*\$)/g,
  /constructor/gi,
  /__proto__/gi
];

/**
 * XSS/Script Injection patterns
 */
const XSS_PATTERNS = [
  /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
  /<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi,
  /javascript:/gi,
  /on\w+\s*=/gi, // onclick, onerror, etc.
  /<embed/gi,
  /<object/gi,
  /vbscript:/gi,
  /data:text\/html/gi,
  /<svg.*?onload/gi
];

/**
 * ═══════════════════════════════════════════════════════════════════════
 * CORE SANITIZATION FUNCTION
 * ═══════════════════════════════════════════════════════════════════════
 */
const sanitizeInput = (input) => {
  if (typeof input !== 'string') return input;
  
  let sanitized = input;
  
  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, '');
  
  // Trim whitespace
  sanitized = sanitized.trim();
  
  // Escape HTML entities
  sanitized = validator.escape(sanitized);
  
  // Remove potential script tags
  sanitized = sanitized.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  
  // Remove dangerous event handlers
  sanitized = sanitized.replace(/on\w+\s*=/gi, '');
  
  return sanitized;
};

/**
 * ═══════════════════════════════════════════════════════════════════════
 * CHECK FOR MALICIOUS PATTERNS
 * ═══════════════════════════════════════════════════════════════════════
 */
const containsMaliciousPattern = (input) => {
  if (typeof input !== 'string') return false;
  
  // Check SQL Injection
  for (const pattern of SQL_INJECTION_PATTERNS) {
    if (pattern.test(input)) {
      logger.warn('SQL Injection attempt detected', { input });
      return true;
    }
  }
  
  // Check NoSQL Injection
  for (const pattern of NOSQL_INJECTION_PATTERNS) {
    if (pattern.test(input)) {
      logger.warn('NoSQL Injection attempt detected', { input });
      return true;
    }
  }
  
  // Check XSS
  for (const pattern of XSS_PATTERNS) {
    if (pattern.test(input)) {
      logger.warn('XSS attempt detected', { input });
      return true;
    }
  }
  
  return false;
};

/**
 * ═══════════════════════════════════════════════════════════════════════
 * DEEP SANITIZATION - Recursively sanitizes all request data
 * ═══════════════════════════════════════════════════════════════════════
 */
const deepSanitize = (obj) => {
  if (typeof obj === 'string') {
    // First check for malicious patterns
    if (containsMaliciousPattern(obj)) {
      throw new Error('MALICIOUS_INPUT_DETECTED');
    }
    return sanitizeInput(obj);
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => deepSanitize(item));
  }
  
  if (obj !== null && typeof obj === 'object') {
    const sanitized = {};
    for (const key in obj) {
      // Skip prototype pollution
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      sanitized[key] = deepSanitize(obj[key]);
    }
    return sanitized;
  }
  
  return obj;
};

/**
 * ═══════════════════════════════════════════════════════════════════════
 * VALIDATION ERROR HANDLER
 * ═══════════════════════════════════════════════════════════════════════
 */
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    logger.warn('Validation failed', {
      errors: errors.array(),
      ip: req.ip,
      path: req.path,
      userId: req.admin?.customer_id || req.staff?.staffId || 'anonymous'
    });
    
    return res.status(400).json({
      success: false,
      message: 'Invalid input data',
      errors: errors.array().map(err => ({
        field: err.path,
        message: err.msg
      }))
    });
  }
  
  next();
};

/**
 * ═══════════════════════════════════════════════════════════════════════
 * AUTO SANITIZATION MIDDLEWARE
 * Automatically sanitizes ALL incoming data before validation
 * ═══════════════════════════════════════════════════════════════════════
 */
const autoSanitize = (req, res, next) => {
  try {
    // Sanitize body
    if (req.body && typeof req.body === 'object') {
      req.body = deepSanitize(req.body);
    }
    
    // Sanitize query params
    if (req.query && typeof req.query === 'object') {
      req.query = deepSanitize(req.query);
    }
    
    // Sanitize URL params
    if (req.params && typeof req.params === 'object') {
      req.params = deepSanitize(req.params);
    }
    
    next();
  } catch (error) {
    if (error.message === 'MALICIOUS_INPUT_DETECTED') {
      logger.error('Malicious input blocked', {
        ip: req.ip,
        path: req.path,
        method: req.method,
        body: req.body,
        query: req.query,
        params: req.params,
        userId: req.admin?.customer_id || req.staff?.staffId || 'anonymous',
        timestamp: new Date().toISOString()
      });
      
      return res.status(400).json({
        success: false,
        message: 'Invalid input detected. Request blocked for security reasons.'
      });
    }
    
    logger.error('Sanitization error', {
      error: error.message,
      stack: error.stack
    });
    
    return res.status(500).json({
      success: false,
      message: 'Error processing request'
    });
  }
};

/**
 * ═══════════════════════════════════════════════════════════════════════
 * ADMIN PERSONAL INFO UPDATE VALIDATORS
 * Auto-sanitizes first, then validates
 * ═══════════════════════════════════════════════════════════════════════
 */
export const validateAdminPersonalInfoUpdate = [
  autoSanitize, // First sanitize everything
  
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Name must be between 2 and 100 characters')
    .matches(/^[a-zA-Z\s.'-]+$/)
    .withMessage('Name can only contain letters, spaces, dots, hyphens and apostrophes'),
  
  body('dob')
    .optional()
    .isISO8601()
    .withMessage('Invalid date format. Use YYYY-MM-DD')
    .custom((value) => {
      const date = new Date(value);
      const now = new Date();
      const age = now.getFullYear() - date.getFullYear();
      if (age < 13 || age > 120) {
        throw new Error('Age must be between 13 and 120 years');
      }
      return true;
    }),
  
  body('gender')
    .optional()
    .trim()
    .isIn(['male', 'female', 'other', 'prefer_not_to_say'])
    .withMessage('Gender must be: male, female, other, or prefer_not_to_say'),
  
  body('phone')
    .optional()
    .trim()
    .matches(/^[6-9]\d{9}$/)
    .withMessage('Phone number must be a valid 10-digit Indian number'),
  
  body('email')
    .optional()
    .trim()
    .isEmail()
    .withMessage('Invalid email address')
    .normalizeEmail()
    .isLength({ max: 100 })
    .withMessage('Email must not exceed 100 characters'),
  
  handleValidationErrors
];

/**
 * ═══════════════════════════════════════════════════════════════════════
 * ADDRESS VALIDATORS
 * Auto-sanitizes first, then validates
 * ═══════════════════════════════════════════════════════════════════════
 */
export const validateAddressCreate = [
  autoSanitize, // First sanitize everything
  
  body('address_type')
    .optional()
    .trim()
    .isIn(['home', 'work', 'other'])
    .withMessage('Address type must be: home, work, or other'),
  
  body('house_no')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('House number must not exceed 50 characters'),
  
  body('building_name')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Building name must not exceed 100 characters'),
  
  body('street_name')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Street name must not exceed 100 characters'),
  
  body('area')
    .trim()
    .notEmpty()
    .withMessage('Area is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Area must be between 2 and 100 characters'),
  
  body('landmark')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Landmark must not exceed 100 characters'),
  
  body('city')
    .trim()
    .notEmpty()
    .withMessage('City is required')
    .isLength({ min: 2, max: 50 })
    .withMessage('City must be between 2 and 50 characters')
    .matches(/^[a-zA-Z\s.-]+$/)
    .withMessage('City can only contain letters, spaces, dots and hyphens'),
  
  body('state')
    .trim()
    .notEmpty()
    .withMessage('State is required')
    .isLength({ min: 2, max: 50 })
    .withMessage('State must be between 2 and 50 characters')
    .matches(/^[a-zA-Z\s.-]+$/)
    .withMessage('State can only contain letters, spaces, dots and hyphens'),
  
  body('pincode')
    .trim()
    .notEmpty()
    .withMessage('Pincode is required')
    .matches(/^\d{6}$/)
    .withMessage('Pincode must be exactly 6 digits'),
  
  body('country')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Country must not exceed 50 characters')
    .matches(/^[a-zA-Z\s.-]+$/)
    .withMessage('Country can only contain letters, spaces, dots and hyphens'),
  
  body('is_default')
    .optional()
    .isBoolean()
    .withMessage('is_default must be a boolean value'),
  
  handleValidationErrors
];

export const validateAddressUpdate = validateAddressCreate;

/**
 * ═══════════════════════════════════════════════════════════════════════
 * STAFF USERNAME UPDATE VALIDATOR
 * Auto-sanitizes first, then validates
 * ═══════════════════════════════════════════════════════════════════════
 */
export const validateStaffUsernameUpdate = [
  autoSanitize, // First sanitize everything
  
  body('username')
    .trim()
    .notEmpty()
    .withMessage('Username is required')
    .isLength({ min: 3, max: 50 })
    .withMessage('Username must be between 3 and 50 characters')
    .matches(/^[a-zA-Z0-9_.-]+$/)
    .withMessage('Username can only contain letters, numbers, underscores, dots and hyphens')
    .custom((value) => {
      // Block reserved keywords
      const reserved = ['admin', 'root', 'system', 'null', 'undefined', 'test', 'demo'];
      if (reserved.includes(value.toLowerCase())) {
        throw new Error('This username is reserved');
      }
      return true;
    }),
  
  handleValidationErrors
];

/**
 * ═══════════════════════════════════════════════════════════════════════
 * PASSWORD CHANGE VALIDATOR
 * Auto-sanitizes first, then validates
 * ═══════════════════════════════════════════════════════════════════════
 */
export const validatePasswordChange = [
  autoSanitize, // First sanitize everything
  
  body('currentPassword')
    .trim()
    .notEmpty()
    .withMessage('Current password is required')
    .isLength({ min: 6, max: 128 })
    .withMessage('Password must be between 6 and 128 characters'),
  
  body('newPassword')
    .trim()
    .notEmpty()
    .withMessage('New password is required')
    .isLength({ min: 6, max: 128 })
    .withMessage('New password must be between 6 and 128 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, and one number')
    .custom((value) => {
      // Check for common weak passwords
      const weak = ['password', '123456', 'qwerty', 'abc123', 'letmein', 'welcome'];
      if (weak.some(w => value.toLowerCase().includes(w))) {
        throw new Error('Password is too weak. Please choose a stronger password.');
      }
      return true;
    })
    .custom((value, { req }) => {
      if (value === req.body.currentPassword) {
        throw new Error('New password must be different from current password');
      }
      return true;
    }),
  
  handleValidationErrors
];

/**
 * ═══════════════════════════════════════════════════════════════════════
 * ADDRESS ID PARAM VALIDATOR
 * Auto-sanitizes first, then validates
 * ═══════════════════════════════════════════════════════════════════════
 */
export const validateAddressIdParam = [
  autoSanitize, // First sanitize everything
  
  param('address_id')
    .trim()
    .notEmpty()
    .withMessage('Address ID is required')
    .matches(/^[a-zA-Z0-9-]+$/)
    .withMessage('Invalid address ID format')
    .isLength({ max: 100 })
    .withMessage('Address ID too long'),
  
  handleValidationErrors
];

/**
 * ═══════════════════════════════════════════════════════════════════════
 * EXPORT ALL VALIDATORS
 * ═══════════════════════════════════════════════════════════════════════
 */
export default {
  validateAdminPersonalInfoUpdate,
  validateAddressCreate,
  validateAddressUpdate,
  validateStaffUsernameUpdate,
  validatePasswordChange,
  validateAddressIdParam,
  handleValidationErrors
};