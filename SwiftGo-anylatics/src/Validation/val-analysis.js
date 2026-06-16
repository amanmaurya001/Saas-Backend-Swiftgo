// validators/analyticsValidators.js - HARDENED SECURITY VERSION
import { body, validationResult } from 'express-validator';

// ========== TYPE ENFORCEMENT ==========
const enforceString = (value, fieldName) => {
  if (value === null || value === undefined) {
    throw new Error(`${fieldName} is required`);
  }
  if (typeof value === 'object' || Array.isArray(value)) {
    throw new Error(`${fieldName} must be a string`);
  }
  return String(value);
};

// ========== ENHANCED SANITIZATION HELPERS ==========

/**
 * Sanitize branchId - Blocks NoSQL injection + SQL injection
 */
const sanitizeBranchId = (branchId) => {
  if (!branchId) return null;
  
  // Force string type (blocks object injection)
  const str = enforceString(branchId, 'branchId');
  
  // Block MongoDB operators ($, {, })
  if (str.includes('$') || str.includes('{') || str.includes('}') || 
      str.includes('[') || str.includes(']')) {
    throw new Error('Invalid branchId format - contains forbidden characters');
  }
  
  // Block SQL/NoSQL patterns
  const forbidden = /(\$where|\$regex|\$ne|\$gt|\$lt|\$gte|\$lte|\$in|\$nin|javascript:|eval\(|function\()/gi;
  if (forbidden.test(str)) {
    throw new Error('Invalid branchId format - security violation');
  }
  
  // Strict sanitization - only allow alphanumeric, underscore, hyphen
  const sanitized = str
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .substring(0, 100);
    
  if (sanitized.length === 0) {
    throw new Error('branchId cannot be empty after sanitization');
  }
  
  return sanitized;
};

/**
 * Sanitize date - Blocks injection attempts
 */
const sanitizeDate = (date) => {
  if (!date) return null;
  
  // Force string type
  const str = enforceString(date, 'date');
  
  // Block MongoDB operators
  if (str.includes('$') || str.includes('{') || str.includes('}')) {
    throw new Error('Invalid date format - contains forbidden characters');
  }
  
  // Strict date format YYYY-MM-DD
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(str)) {
    throw new Error('Invalid date format - must be YYYY-MM-DD');
  }
  
  // Validate actual date
  const parsedDate = new Date(str);
  if (isNaN(parsedDate.getTime())) {
    throw new Error('Invalid date value');
  }
  
  // Check date range (prevent far future/past dates)
  const year = parsedDate.getFullYear();
  if (year < 2020 || year > 2100) {
    throw new Error('Date must be between 2020 and 2100');
  }
  
  return str;
};

/**
 * Sanitize filterType - Strict whitelist
 */
const sanitizeFilterType = (type) => {
  if (!type) return 'month';
  
  // Force string type
  const str = enforceString(type, 'filterType');
  
  // Strict whitelist
  const allowedTypes = ['today', 'week', 'month', 'custom'];
  const sanitized = str.toLowerCase().trim();
  
  if (!allowedTypes.includes(sanitized)) {
    throw new Error('Invalid filterType - must be today, week, month, or custom');
  }
  
  return sanitized;
};

/**
 * Enhanced SQL injection detection
 */
const checkSQLInjection = (value) => {
  const dangerous = /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|SCRIPT|JAVASCRIPT|ONERROR|ONLOAD|CAST|CONVERT|DECLARE|CHAR|NCHAR|VARCHAR|NVARCHAR|WAITFOR|DELAY|BENCHMARK)\b|--|;|\/\*|\*\/|xp_|sp_|0x[0-9a-f]+|@@|INFORMATION_SCHEMA)/gi;
  return dangerous.test(value);
};

/**
 * Enhanced NoSQL injection detection
 */
const checkNoSQLInjection = (value) => {
  // Check for MongoDB operators
  const mongoOperators = /(\$where|\$regex|\$ne|\$gt|\$lt|\$gte|\$lte|\$in|\$nin|\$or|\$and|\$not|\$nor|\$exists|\$type|\$mod|\$text|\$search|\$expr|\$jsonSchema|\$all|\$elemMatch|\$size)/gi;
  
  // Check for JavaScript execution attempts
  const jsPatterns = /(javascript:|eval\(|function\(|this\.|constructor|prototype|\[\s*\]|__proto__|process\.)/gi;
  
  return mongoOperators.test(value) || jsPatterns.test(value);
};

/**
 * Comprehensive input validation
 */
const validateInput = (value, fieldName) => {
  if (checkSQLInjection(value)) {
    throw new Error(`${fieldName} contains SQL injection patterns`);
  }
  if (checkNoSQLInjection(value)) {
    throw new Error(`${fieldName} contains NoSQL injection patterns`);
  }
  return true;
};

// ========== GLOBAL TYPE CHECKER MIDDLEWARE ==========
const enforceRequestTypes = (req, res, next) => {
  // ✅ FIX: Add null check
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({
      success: false,
      error: 'Request body is required'
    });
  }

  const checkObject = (obj, path = 'body') => {
    for (const key in obj) {
      const value = obj[key];
      const fullPath = `${path}.${key}`;
      
      // Block nested objects (except for allowed primitives)
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return res.status(400).json({
          success: false,
          error: `Invalid input type at ${fullPath} - objects not allowed`
        });
      }
      
      // Block arrays
      if (Array.isArray(value)) {
        return res.status(400).json({
          success: false,
          error: `Invalid input type at ${fullPath} - arrays not allowed`
        });
      }
      
      // Block functions
      if (typeof value === 'function') {
        return res.status(400).json({
          success: false,
          error: `Invalid input type at ${fullPath} - functions not allowed`
        });
      }
    }
  };
  
  checkObject(req.body);
  next();
};

// ========== 1. VALIDATE & SANITIZE FOR getTodayStatsByCustomer ==========
export const validateTodayStats = [
  // Type enforcement first
  enforceRequestTypes,
  
  // Field whitelisting with null check
  (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body is required'
      });
    }
    
    const allowedFields = ['branchId'];
    Object.keys(req.body).forEach(key => {
      if (!allowedFields.includes(key)) delete req.body[key];
    });
    next();
  },

  // Sanitization with error handling
  (req, res, next) => {
    try {
      if (req.body.branchId) {
        req.body.branchId = sanitizeBranchId(req.body.branchId);
      }
      next();
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message
      });
    }
  },

  // Validation
  body('branchId')
    .trim()
    .notEmpty().withMessage('Branch ID is required')
    .isLength({ min: 1, max: 100 }).withMessage('Branch ID must be 1-100 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Branch ID contains invalid characters')
    .custom((value) => {
      validateInput(value, 'branchId');
      return true;
    }),

  // Error handling
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(e => e.msg)
      });
    }
    next();
  }
];

// ========== 2. VALIDATE & SANITIZE FOR getOrdersPerCategory ==========
export const validateOrdersPerCategory = [
  enforceRequestTypes,
  
  (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body is required'
      });
    }
    
    const allowedFields = ['branchId', 'filterType', 'startDate', 'endDate'];
    Object.keys(req.body).forEach(key => {
      if (!allowedFields.includes(key)) delete req.body[key];
    });
    next();
  },

  (req, res, next) => {
    try {
      if (req.body.branchId) req.body.branchId = sanitizeBranchId(req.body.branchId);
      if (req.body.filterType) req.body.filterType = sanitizeFilterType(req.body.filterType);
      if (req.body.startDate) req.body.startDate = sanitizeDate(req.body.startDate);
      if (req.body.endDate) req.body.endDate = sanitizeDate(req.body.endDate);
      next();
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message
      });
    }
  },

  body('branchId')
    .trim()
    .notEmpty().withMessage('Branch ID is required')
    .isLength({ min: 1, max: 100 }).withMessage('Branch ID must be 1-100 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Branch ID contains invalid characters')
    .custom((value) => {
      validateInput(value, 'branchId');
      return true;
    }),

  body('filterType')
    .optional()
    .isIn(['today', 'week', 'month', 'custom']).withMessage('Invalid filter type')
    .custom((value) => {
      validateInput(value, 'filterType');
      return true;
    }),

  body('startDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Start date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('Start date required for custom filter');
      }
      validateInput(value, 'startDate');
      return true;
    }),

  body('endDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('End date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('End date required for custom filter');
      }
      if (value && req.body.startDate) {
        const start = new Date(req.body.startDate);
        const end = new Date(value);
        if (end < start) {
          throw new Error('End date must be after start date');
        }
        const daysDiff = (end - start) / (1000 * 60 * 60 * 24);
        if (daysDiff > 365) {
          throw new Error('Date range cannot exceed 365 days');
        }
      }
      validateInput(value, 'endDate');
      return true;
    }),

  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(e => e.msg)
      });
    }
    next();
  }
];

// ========== 3. VALIDATE & SANITIZE FOR getAllAboutProducts ==========
export const validateAllAboutProducts = [
  enforceRequestTypes,
  
  (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body is required'
      });
    }
    
    const allowedFields = ['branchId', 'filterType', 'startDate', 'endDate'];
    Object.keys(req.body).forEach(key => {
      if (!allowedFields.includes(key)) delete req.body[key];
    });
    next();
  },

  (req, res, next) => {
    try {
      if (req.body.branchId) req.body.branchId = sanitizeBranchId(req.body.branchId);
      if (req.body.filterType) req.body.filterType = sanitizeFilterType(req.body.filterType);
      if (req.body.startDate) req.body.startDate = sanitizeDate(req.body.startDate);
      if (req.body.endDate) req.body.endDate = sanitizeDate(req.body.endDate);
      next();
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message
      });
    }
  },

  body('branchId')
    .trim()
    .notEmpty().withMessage('Branch ID is required')
    .isLength({ min: 1, max: 100 }).withMessage('Branch ID must be 1-100 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Branch ID contains invalid characters')
    .custom((value) => {
      validateInput(value, 'branchId');
      return true;
    }),

  body('filterType')
    .optional()
    .isIn(['today', 'week', 'month', 'custom']).withMessage('Invalid filter type')
    .custom((value) => {
      validateInput(value, 'filterType');
      return true;
    }),

  body('startDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Start date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('Start date required for custom filter');
      }
      validateInput(value, 'startDate');
      return true;
    }),

  body('endDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('End date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('End date required for custom filter');
      }
      if (value && req.body.startDate) {
        const start = new Date(req.body.startDate);
        const end = new Date(value);
        if (end < start) {
          throw new Error('End date must be after start date');
        }
        const daysDiff = (end - start) / (1000 * 60 * 60 * 24);
        if (daysDiff > 365) {
          throw new Error('Date range cannot exceed 365 days');
        }
      }
      validateInput(value, 'endDate');
      return true;
    }),

  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(e => e.msg)
      });
    }
    next();
  }
];

// ========== 4. VALIDATE & SANITIZE FOR getAllAboutVariants ==========
export const validateAllAboutVariants = [
  enforceRequestTypes,
  
  (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body is required'
      });
    }
    
    const allowedFields = ['branchId', 'filterType', 'startDate', 'endDate'];
    Object.keys(req.body).forEach(key => {
      if (!allowedFields.includes(key)) delete req.body[key];
    });
    next();
  },

  (req, res, next) => {
    try {
      if (req.body.branchId) req.body.branchId = sanitizeBranchId(req.body.branchId);
      if (req.body.filterType) req.body.filterType = sanitizeFilterType(req.body.filterType);
      if (req.body.startDate) req.body.startDate = sanitizeDate(req.body.startDate);
      if (req.body.endDate) req.body.endDate = sanitizeDate(req.body.endDate);
      next();
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message
      });
    }
  },

  body('branchId')
    .trim()
    .notEmpty().withMessage('Branch ID is required')
    .isLength({ min: 1, max: 100 }).withMessage('Branch ID must be 1-100 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Branch ID contains invalid characters')
    .custom((value) => {
      validateInput(value, 'branchId');
      return true;
    }),

  body('filterType')
    .optional()
    .isIn(['today', 'week', 'month', 'custom']).withMessage('Invalid filter type')
    .custom((value) => {
      validateInput(value, 'filterType');
      return true;
    }),

  body('startDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Start date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('Start date required for custom filter');
      }
      validateInput(value, 'startDate');
      return true;
    }),

  body('endDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('End date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('End date required for custom filter');
      }
      if (value && req.body.startDate) {
        const start = new Date(req.body.startDate);
        const end = new Date(value);
        if (end < start) {
          throw new Error('End date must be after start date');
        }
        const daysDiff = (end - start) / (1000 * 60 * 60 * 24);
        if (daysDiff > 365) {
          throw new Error('Date range cannot exceed 365 days');
        }
      }
      validateInput(value, 'endDate');
      return true;
    }),

  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(e => e.msg)
      });
    }
    next();
  }
];

// ========== 5. VALIDATE & SANITIZE FOR getOverviewAnalytics ==========
export const validateOverviewAnalytics = [
  enforceRequestTypes,
  
  (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body is required'
      });
    }
    
    const allowedFields = ['branchId', 'filterType', 'startDate', 'endDate'];
    Object.keys(req.body).forEach(key => {
      if (!allowedFields.includes(key)) delete req.body[key];
    });
    next();
  },

  (req, res, next) => {
    try {
      if (req.body.branchId) req.body.branchId = sanitizeBranchId(req.body.branchId);
      if (req.body.filterType) req.body.filterType = sanitizeFilterType(req.body.filterType);
      if (req.body.startDate) req.body.startDate = sanitizeDate(req.body.startDate);
      if (req.body.endDate) req.body.endDate = sanitizeDate(req.body.endDate);
      next();
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message
      });
    }
  },

  body('branchId')
    .trim()
    .notEmpty().withMessage('Branch ID is required')
    .isLength({ min: 1, max: 100 }).withMessage('Branch ID must be 1-100 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Branch ID contains invalid characters')
    .custom((value) => {
      validateInput(value, 'branchId');
      return true;
    }),

  body('filterType')
    .optional()
    .isIn(['today', 'week', 'month', 'custom']).withMessage('Invalid filter type')
    .custom((value) => {
      validateInput(value, 'filterType');
      return true;
    }),

  body('startDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Start date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('Start date required for custom filter');
      }
      validateInput(value, 'startDate');
      return true;
    }),

  body('endDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('End date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('End date required for custom filter');
      }
      if (value && req.body.startDate) {
        const start = new Date(req.body.startDate);
        const end = new Date(value);
        if (end < start) {
          throw new Error('End date must be after start date');
        }
        const daysDiff = (end - start) / (1000 * 60 * 60 * 24);
        if (daysDiff > 365) {
          throw new Error('Date range cannot exceed 365 days');
        }
      }
      validateInput(value, 'endDate');
      return true;
    }),

  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(e => e.msg)
      });
    }
    next();
  }
];

// ========== 6. VALIDATE & SANITIZE FOR getTop20Combos ==========
export const validateTop20Combos = [
  enforceRequestTypes,
  
  (req, res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Request body is required'
      });
    }
    
    const allowedFields = ['branchId', 'filterType', 'startDate', 'endDate'];
    Object.keys(req.body).forEach(key => {
      if (!allowedFields.includes(key)) delete req.body[key];
    });
    next();
  },

  (req, res, next) => {
    try {
      if (req.body.branchId) req.body.branchId = sanitizeBranchId(req.body.branchId);
      if (req.body.filterType) req.body.filterType = sanitizeFilterType(req.body.filterType);
      if (req.body.startDate) req.body.startDate = sanitizeDate(req.body.startDate);
      if (req.body.endDate) req.body.endDate = sanitizeDate(req.body.endDate);
      next();
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message
      });
    }
  },

  body('branchId')
    .trim()
    .notEmpty().withMessage('Branch ID is required')
    .isLength({ min: 1, max: 100 }).withMessage('Branch ID must be 1-100 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Branch ID contains invalid characters')
    .custom((value) => {
      validateInput(value, 'branchId');
      return true;
    }),

  body('filterType')
    .optional()
    .isIn(['today', 'week', 'month', 'custom']).withMessage('Invalid filter type')
    .custom((value) => {
      validateInput(value, 'filterType');
      return true;
    }),

  body('startDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Start date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('Start date required for custom filter');
      }
      validateInput(value, 'startDate');
      return true;
    }),

  body('endDate')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('End date must be YYYY-MM-DD format')
    .custom((value, { req }) => {
      if (req.body.filterType === 'custom' && !value) {
        throw new Error('End date required for custom filter');
      }
      if (value && req.body.startDate) {
        const start = new Date(req.body.startDate);
        const end = new Date(value);
        if (end < start) {
          throw new Error('End date must be after start date');
        }
        const daysDiff = (end - start) / (1000 * 60 * 60 * 24);
        if (daysDiff > 365) {
          throw new Error('Date range cannot exceed 365 days');
        }
      }
      validateInput(value, 'endDate');
      return true;
    }),

  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map(e => e.msg)
      });
    }
    next();
  }
];