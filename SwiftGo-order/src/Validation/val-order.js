// ===================================================================================================
// INPUT VALIDATOR UTILITY - Production Ready
// ===================================================================================================

import Joi from "joi";
import validator from 'validator';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const window = new JSDOM('').window;
const DOMPurify = createDOMPurify(window);

// ===================================
// VALIDATION SCHEMAS
// ===================================

// Main Order Schema
// Main Order Schema
export const mainOrderSchema = Joi.object({
  orderId: Joi.string().required(),
  userId: Joi.string().required(),
  userType: Joi.string().required(),
  orderServeType: Joi.string().required(),
  paymentMethod: Joi.string().required(),
  branchId: Joi.string().required(),
  tableNumber: Joi.string().allow(null).optional(),
  notificationMethod: Joi.string().optional(),
  customerPhone: Joi.string().allow(null).optional(),
  reqId: Joi.string().required(),
  signature: Joi.string().required(), // ADD THIS
  metadata: Joi.object().optional(),
});

// Saved Pending Order Schema
export const savedpendingorderSchema = Joi.object({
  orderId: Joi.string().required(),
  userId: Joi.string().required(),
  amount: Joi.number().positive().required(),
  paymentMethod: Joi.string().required(),
  metadata: Joi.object().optional(),
});

/********************************************************************
 *                 SECURITY UTILITIES
 ********************************************************************/

// XSS Prevention - Sanitize HTML
const sanitizeInput = (input) => {
  if (typeof input !== 'string') return input;
  return DOMPurify.sanitize(input, { 
    ALLOWED_TAGS: [], 
    ALLOWED_ATTR: [] 
  }).trim();
};

// SQL Injection Prevention
const detectSQLInjection = (input) => {
  if (typeof input !== 'string') return false;
  const sqlPatterns = [
    /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|DECLARE)\b)/gi,
    /(--|;|\/\*|\*\/|xp_|sp_)/gi,
    /(\bOR\b|\bAND\b).*?=.*?/gi,
    /('|(\\')|(;)|(--)|(\/\*))/gi
  ];
  return sqlPatterns.some(pattern => pattern.test(input));
};

// NoSQL Injection Prevention
const detectNoSQLInjection = (input) => {
  if (typeof input === 'object') {
    const jsonStr = JSON.stringify(input);
    const noSqlPatterns = [
      /\$where/gi,
      /\$ne/gi,
      /\$gt/gi,
      /\$lt/gi,
      /\$regex/gi,
      /\$or/gi,
      /\$and/gi,
      /\$nin/gi,
      /\$in/gi
    ];
    return noSqlPatterns.some(pattern => pattern.test(jsonStr));
  }
  return false;
};

// Script Tag Detection
const detectScriptTags = (input) => {
  if (typeof input !== 'string') return false;
  const scriptPatterns = [
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
    /javascript:/gi,
    /on\w+\s*=/gi,
    /<iframe/gi,
    /<object/gi,
    /<embed/gi
  ];
  return scriptPatterns.some(pattern => pattern.test(input));
};

// Validate and Sanitize Field
const validateField = (value, fieldName, options = {}) => {
  const errors = [];

  // Check if required
  if (options.required && (!value || value.toString().trim() === '')) {
    errors.push(`${fieldName} is required`);
    return { isValid: false, errors, sanitized: null };
  }

  if (!value && value !== 0) return { isValid: true, errors: [], sanitized: value };

  let sanitized = value;

  // Type checking
  if (options.type === 'string') {
    sanitized = sanitizeInput(value);
    
    // Check attacks
    if (detectScriptTags(value)) {
      errors.push(`${fieldName} contains malicious script tags`);
    }
    if (detectSQLInjection(value)) {
      errors.push(`${fieldName} contains SQL injection attempt`);
    }
  }

  if (options.type === 'number') {
    if (isNaN(value)) {
      errors.push(`${fieldName} must be a number`);
    } else {
      sanitized = parseFloat(value);
    }
  }

  // Length validation
  if (options.minLength && sanitized.toString().length < options.minLength) {
    errors.push(`${fieldName} must be at least ${options.minLength} characters`);
  }
  if (options.maxLength && sanitized.toString().length > options.maxLength) {
    errors.push(`${fieldName} must not exceed ${options.maxLength} characters`);
  }

  // Min/Max value validation for numbers
  if (options.min !== undefined && sanitized < options.min) {
    errors.push(`${fieldName} must be at least ${options.min}`);
  }
  if (options.max !== undefined && sanitized > options.max) {
    errors.push(`${fieldName} must not exceed ${options.max}`);
  }

  // Pattern matching
  if (options.pattern && !options.pattern.test(sanitized)) {
    errors.push(`${fieldName} format is invalid`);
  }

  // Enum validation
  if (options.enum && !options.enum.includes(sanitized)) {
    errors.push(`${fieldName} must be one of: ${options.enum.join(', ')}`);
  }

  return {
    isValid: errors.length === 0,
    errors,
    sanitized
  };
};

// Helper debug log
const logValidationErrors = (functionName, errors, req) => {
  if (errors && errors.length > 0) {
    console.debug(`[VALIDATION FAIL][${functionName}]`, {
      errors,
      path: req?.path,
      body: req?.body,
      params: req?.params,
      headers: req?.headers,
      time: new Date().toISOString(),
    });
  }
};

/********************************************************************
 *                 ADD ITEM TO ADMIN CART VALIDATION
 ********************************************************************/

export const validateAddItemToAdminCart = (req, res, next) => {
  const errors = [];
  const { variantId, qty, note } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validateAddItemToAdminCart', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate variantId
  const variantIdCheck = validateField(variantId, 'variantId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!variantIdCheck.isValid) {
    errors.push(...variantIdCheck.errors);
  } else {
    req.body.variantId = variantIdCheck.sanitized;
  }

  // Validate qty
  const qtyCheck = validateField(qty, 'qty', {
    required: true,
    type: 'number',
    min: 1,
    max: 1000
  });
  if (!qtyCheck.isValid) {
    errors.push(...qtyCheck.errors);
  } else {
    req.body.qty = qtyCheck.sanitized;
  }

  // Validate note (optional)
  if (note) {
    const noteCheck = validateField(note, 'note', {
      type: 'string',
      maxLength: 500
    });
    if (!noteCheck.isValid) {
      errors.push(...noteCheck.errors);
    } else {
      req.body.note = noteCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateAddItemToAdminCart', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 ADD ITEM TO EMPLOYEE CART VALIDATION
 ********************************************************************/

export const validateAddItemToEmployeeCart = (req, res, next) => {
  const errors = [];
  const { variantId, qty, note } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validateAddItemToEmployeeCart', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate variantId
  const variantIdCheck = validateField(variantId, 'variantId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!variantIdCheck.isValid) {
    errors.push(...variantIdCheck.errors);
  } else {
    req.body.variantId = variantIdCheck.sanitized;
  }

  // Validate qty
  const qtyCheck = validateField(qty, 'qty', {
    required: true,
    type: 'number',
    min: 1,
    max: 1000
  });
  if (!qtyCheck.isValid) {
    errors.push(...qtyCheck.errors);
  } else {
    req.body.qty = qtyCheck.sanitized;
  }

  // Validate note (optional)
  if (note) {
    const noteCheck = validateField(note, 'note', {
      type: 'string',
      maxLength: 500
    });
    if (!noteCheck.isValid) {
      errors.push(...noteCheck.errors);
    } else {
      req.body.note = noteCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateAddItemToEmployeeCart', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 ADD ITEM TO GUEST CART VALIDATION
 ********************************************************************/

export const validateAddItemToGuestCart = (req, res, next) => {
  const errors = [];
  const { variantId, qty, note, branchId, qrCode } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validateAddItemToGuestCart', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branchId = branchIdCheck.sanitized;
  }

  // Validate qrCode
  const qrCodeCheck = validateField(qrCode, 'qrCode', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 200
  });
  if (!qrCodeCheck.isValid) {
    errors.push(...qrCodeCheck.errors);
  } else {
    req.body.qrCode = qrCodeCheck.sanitized;
  }

  // Validate variantId
  const variantIdCheck = validateField(variantId, 'variantId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!variantIdCheck.isValid) {
    errors.push(...variantIdCheck.errors);
  } else {
    req.body.variantId = variantIdCheck.sanitized;
  }

  // Validate qty
  const qtyCheck = validateField(qty, 'qty', {
    required: true,
    type: 'number',
    min: 1,
    max: 1000
  });
  if (!qtyCheck.isValid) {
    errors.push(...qtyCheck.errors);
  } else {
    req.body.qty = qtyCheck.sanitized;
  }

  // Validate note (optional)
  if (note) {
    const noteCheck = validateField(note, 'note', {
      type: 'string',
      maxLength: 500
    });
    if (!noteCheck.isValid) {
      errors.push(...noteCheck.errors);
    } else {
      req.body.note = noteCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateAddItemToGuestCart', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 PLACE CASH ORDER VALIDATION
 ********************************************************************/

export const validatePlaceCashOrder = (req, res, next) => {
  const errors = [];
  const { orderServeType, tableNumber, notificationMethod, customerPhone } = req.body;

    const VALID_SERVE_TYPES = ['takeaway', 'dinein', 'table'];
  const VALID_NOTIFICATION_METHODS = ['paper', 'whatsapp'];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validatePlaceCashOrder', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate orderServeType
  const serveTypeCheck = validateField(orderServeType, 'orderServeType', {
    required: true,
    type: 'string',
    enum: VALID_SERVE_TYPES
  });
  if (!serveTypeCheck.isValid) {
    errors.push(...serveTypeCheck.errors);
  } else {
    req.body.orderServeType = serveTypeCheck.sanitized;
  }

  // Validate tableNumber (optional, but required for dine-in)
  if (tableNumber) {
    const tableCheck = validateField(tableNumber, 'tableNumber', {
      type: 'string',
      minLength: 1,
      maxLength: 50
    });
    if (!tableCheck.isValid) {
      errors.push(...tableCheck.errors);
    } else {
      req.body.tableNumber = tableCheck.sanitized;
    }
  }

  // Validate notificationMethod (optional)
  if (notificationMethod) {
    const notificationCheck = validateField(notificationMethod, 'notificationMethod', {
      type: 'string',
      enum: VALID_NOTIFICATION_METHODS
    });
    if (!notificationCheck.isValid) {
      errors.push(...notificationCheck.errors);
    } else {
      req.body.notificationMethod = notificationCheck.sanitized;
    }

    // If WhatsApp is selected, validate phone
    if (notificationMethod === 'whatsapp') {
      const phoneCheck = validateField(customerPhone, 'customerPhone', {
        required: true,
        type: 'string',
        pattern: /^\d{10}$/
      });
      if (!phoneCheck.isValid) {
        errors.push('Phone number must be exactly 10 digits for WhatsApp notification');
      } else {
        req.body.customerPhone = phoneCheck.sanitized;
      }
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validatePlaceCashOrder', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 PLACE ONLINE ORDER VALIDATION
 ********************************************************************/

export const validatePlaceOnlineOrder = (req, res, next) => {
  const errors = [];
  const { orderServeType, tableNumber, notificationMethod, customerPhone, idempotencyKey } = req.body;

  const VALID_SERVE_TYPES = ['takeaway', 'dinein', 'table'];
  const VALID_NOTIFICATION_METHODS = ['paper', 'whatsapp'];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validatePlaceOnlineOrder', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate idempotencyKey (optional, but must be UUID v4 if provided)
  const idempotencyFromHeader = req.headers['x-idempotency-key'];
  const finalIdempotencyKey = idempotencyFromHeader || idempotencyKey;

  if (finalIdempotencyKey) {
    const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidV4Regex.test(finalIdempotencyKey)) {
      errors.push('Idempotency key must be a valid UUID v4 format');
    } else {
      req.body.idempotencyKey = finalIdempotencyKey;
    }
  }

  // Validate orderServeType
  const serveTypeCheck = validateField(orderServeType, 'orderServeType', {
    required: true,
    type: 'string',
    enum: VALID_SERVE_TYPES
  });
  if (!serveTypeCheck.isValid) {
    errors.push(...serveTypeCheck.errors);
  } else {
    req.body.orderServeType = serveTypeCheck.sanitized;
  }

  // Validate tableNumber (optional, but required for dine-in)
  if (tableNumber) {
    const tableCheck = validateField(tableNumber, 'tableNumber', {
      type: 'string',
      minLength: 1,
      maxLength: 50
    });
    if (!tableCheck.isValid) {
      errors.push(...tableCheck.errors);
    } else {
      req.body.tableNumber = tableCheck.sanitized;
    }
  }

  // Validate notificationMethod (optional)
  if (notificationMethod) {
    const notificationCheck = validateField(notificationMethod, 'notificationMethod', {
      type: 'string',
      enum: VALID_NOTIFICATION_METHODS
    });
    if (!notificationCheck.isValid) {
      errors.push(...notificationCheck.errors);
    } else {
      req.body.notificationMethod = notificationCheck.sanitized;
    }

    // If WhatsApp is selected, validate phone
    if (notificationMethod === 'whatsapp') {
      const phoneCheck = validateField(customerPhone, 'customerPhone', {
        required: true,
        type: 'string',
        pattern: /^\d{10}$/
      });
      if (!phoneCheck.isValid) {
        errors.push('Phone number must be exactly 10 digits for WhatsApp notification');
      } else {
        req.body.customerPhone = phoneCheck.sanitized;
      }
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validatePlaceOnlineOrder', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 DOWNLOAD BILL VALIDATION
 ********************************************************************/

export const validateDownloadBill = (req, res, next) => {
  const errors = [];
  const { id } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateDownloadBill', errMsg, req);
    return res.status(400).json({
      error: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate bill ID
  const idCheck = validateField(id, 'id', {
    required: true,
    type: 'string',
    minLength: 1,
    maxLength: 100
  });
  if (!idCheck.isValid) {
    errors.push(...idCheck.errors);
  } else {
    req.params.id = idCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateDownloadBill', errors, req);
    return res.status(400).json({
      error: 'Validation failed',
      details: errors
    });
  }

  next();
};

/********************************************************************
 *                 REMOVE PRODUCT FROM ADMIN CART VALIDATION
 ********************************************************************/

export const validateRemoveProductFromAdminCart = (req, res, next) => {
  const errors = [];
  const { productId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validateRemoveProductFromAdminCart', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateRemoveProductFromAdminCart', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 REMOVE PRODUCT FROM EMPLOYEE CART VALIDATION
 ********************************************************************/

export const validateRemoveProductFromEmployeeCart = (req, res, next) => {
  const errors = [];
  const { productId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Request contains malicious NoSQL operators'];
    logValidationErrors('validateRemoveProductFromEmployeeCart', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected',
      errors: errMsg
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateRemoveProductFromEmployeeCart', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET ORDER HISTORY VALIDATION
 ********************************************************************/

export const validateGetOrderHistory = (req, res, next) => {
  const errors = [];
  const { branchId, page, limit } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetOrderHistory', errMsg, req);
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branchId = branchIdCheck.sanitized;
  }

  // Validate page (optional, default = 1)
  if (page !== undefined) {
    const pageCheck = validateField(page, 'page', {
      type: 'number',
      min: 1,
      max: 10000
    });
    if (!pageCheck.isValid) {
      errors.push(...pageCheck.errors);
    } else {
      req.body.page = pageCheck.sanitized;
    }
  }

  // Validate limit (optional, default = 20)
  if (limit !== undefined) {
    const limitCheck = validateField(limit, 'limit', {
      type: 'number',
      min: 1,
      max: 100
    });
    if (!limitCheck.isValid) {
      errors.push(...limitCheck.errors);
    } else {
      req.body.limit = limitCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetOrderHistory', errors, req);
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET ORDER BY ID VALIDATION
 ********************************************************************/

export const validateGetOrderById = (req, res, next) => {
  const errors = [];
  const { orderId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetOrderById', errMsg, req);
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate orderId
  const orderIdCheck = validateField(orderId, 'orderId', {
    required: true,
    type: 'string',
    minLength: 10,
    maxLength: 100
  });
  if (!orderIdCheck.isValid) {
    errors.push(...orderIdCheck.errors);
  } else {
    req.params.orderId = orderIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetOrderById', errors, req);
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET CATEGORIES FOR ADMIN VALIDATION
 ********************************************************************/

export const validateGetCategoriesForAdmin = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetCategoriesForAdmin', errMsg, req);
    return res.status(400).json({
      error: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branchId = branchIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetCategoriesForAdmin', errors, req);
    return res.status(400).json({
      error: 'Validation failed',
      details: errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PRODUCTS FOR ADMIN VALIDATION
 ********************************************************************/

export const validateGetProductsForAdmin = (req, res, next) => {
  const errors = [];
  const { categoryId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetProductsForAdmin', errMsg, req);
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.params.categoryId = categoryIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetProductsForAdmin', errors, req);
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PRODUCT VARIANTS FOR ADMIN VALIDATION
 ********************************************************************/

export const validateGetProductVariantsForAdmin = (req, res, next) => {
  const errors = [];
  const { productId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetProductVariantsForAdmin', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.params.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetProductVariantsForAdmin', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET CATEGORIES FOR BRANCH (STAFF) VALIDATION
 ********************************************************************/

export const validateGetCategoriesForBranch = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetCategoriesForBranch', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branchId = branchIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetCategoriesForBranch', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PRODUCTS FOR BRANCH (STAFF) VALIDATION
 ********************************************************************/

export const validateGetProductsForBranch = (req, res, next) => {
  const errors = [];
  const { categoryId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetProductsForBranch', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.params.categoryId = categoryIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetProductsForBranch', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PRODUCT VARIANTS FOR BRANCH (STAFF) VALIDATION
 ********************************************************************/

export const validateGetProductVariantsForBranch = (req, res, next) => {
  const errors = [];
  const { productId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetProductVariantsForBranch', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.params.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetProductVariantsForBranch', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET CATEGORIES FOR GUEST VALIDATION
 ********************************************************************/

export const validateGetCategoriesForGuest = (req, res, next) => {
  const errors = [];
  const { branchId, qrCode } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetCategoriesForGuest', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branchId = branchIdCheck.sanitized;
  }

  // Validate qrCode
  const qrCodeCheck = validateField(qrCode, 'qrCode', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 200
  });
  if (!qrCodeCheck.isValid) {
    errors.push(...qrCodeCheck.errors);
  } else {
    req.body.qrCode = qrCodeCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetCategoriesForGuest', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PRODUCTS FOR GUEST VALIDATION
 ********************************************************************/

export const validateGetProductsForGuest = (req, res, next) => {
  const errors = [];
  const { categoryId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetProductsForGuest', errMsg, req);
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.params.categoryId = categoryIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetProductsForGuest', errors, req);
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GUEST PICKUP PLACE ORDER VALIDATION
 ********************************************************************/

export const validateGuestPickupPlaceOrder = (req, res, next) => {
  const errors = [];
  const { qrCode, customerPhone } = req.body;
  const idempotencyKey = req.headers['x-idempotency-key'];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGuestPickupPlaceOrder', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate qrCode
  const qrCodeCheck = validateField(qrCode, 'qrCode', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 200
  });
  if (!qrCodeCheck.isValid) {
    errors.push(...qrCodeCheck.errors);
  } else {
    req.body.qrCode = qrCodeCheck.sanitized;
  }

  // Validate customerPhone
  const phoneCheck = validateField(customerPhone, 'customerPhone', {
    required: true,
    type: 'string',
    pattern: /^\d{10}$/
  });
  if (!phoneCheck.isValid) {
    errors.push('Phone number must be exactly 10 digits');
  } else {
    req.body.customerPhone = phoneCheck.sanitized;
  }

  // Validate idempotencyKey (optional, but must be UUID v4 if provided)
  if (idempotencyKey) {
    const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidV4Regex.test(idempotencyKey)) {
      errors.push('Idempotency key must be a valid UUID v4 format');
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateGuestPickupPlaceOrder', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET DATA BY QR CODE VALIDATION
 ********************************************************************/

export const validateGetDataByQrCode = (req, res, next) => {
  const errors = [];
  const { code } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetDataByQrCode', errMsg, req);
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate code
  const codeCheck = validateField(code, 'code', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 200
  });
  if (!codeCheck.isValid) {
    errors.push(...codeCheck.errors);
  } else {
    req.body.code = codeCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetDataByQrCode', errors, req);
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PENDING ORDERS VALIDATION
 ********************************************************************/

export const validateGetPendingOrders = (req, res, next) => {
  const errors = [];
  const { branchId } = req.params;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.params)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetPendingOrders', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.params.branchId = branchIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetPendingOrders', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 ORDER ITEM COMPLETE VALIDATION
 ********************************************************************/

export const validateOrderItemComplete = (req, res, next) => {
  const errors = [];
  const { orderId, itemIndex } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateOrderItemComplete', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate orderId
  const orderIdCheck = validateField(orderId, 'orderId', {
    required: true,
    type: 'string',
    minLength: 10,
    maxLength: 100
  });
  if (!orderIdCheck.isValid) {
    errors.push(...orderIdCheck.errors);
  } else {
    req.body.orderId = orderIdCheck.sanitized;
  }

  // Validate itemIndex - handle 0 explicitly since it's a valid index
  if (itemIndex === null || itemIndex === undefined) {
    errors.push('itemIndex is required');
  } else {
    const itemIndexCheck = validateField(itemIndex, 'itemIndex', {
      type: 'number',
      min: 0,
      max: 1000
    });
    if (!itemIndexCheck.isValid) {
      errors.push(...itemIndexCheck.errors);
    } else {
      req.body.itemIndex = itemIndexCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateOrderItemComplete', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 UPDATE ADMIN CART QUANTITY VALIDATION
 ********************************************************************/

export const validateUpdateAdminCartQuantity = (req, res, next) => {
  const errors = [];
  const { productId, action } = req.body;

  const VALID_ACTIONS = ['increment', 'decrement'];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateUpdateAdminCartQuantity', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  // Validate action
  const actionCheck = validateField(action, 'action', {
    required: true,
    type: 'string',
    enum: VALID_ACTIONS
  });
  if (!actionCheck.isValid) {
    errors.push(...actionCheck.errors);
  } else {
    req.body.action = actionCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateUpdateAdminCartQuantity', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 UPDATE EMPLOYEE CART QUANTITY VALIDATION
 ********************************************************************/

export const validateUpdateEmployeeCartQuantity = (req, res, next) => {
  const errors = [];
  const { productId, action } = req.body;

  const VALID_ACTIONS = ['increment', 'decrement'];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateUpdateEmployeeCartQuantity', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  // Validate action
  const actionCheck = validateField(action, 'action', {
    required: true,
    type: 'string',
    enum: VALID_ACTIONS
  });
  if (!actionCheck.isValid) {
    errors.push(...actionCheck.errors);
  } else {
    req.body.action = actionCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateUpdateEmployeeCartQuantity', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 UPDATE GUEST CART QUANTITY VALIDATION
 ********************************************************************/

export const validateUpdateGuestCartQuantity = (req, res, next) => {
  const errors = [];
  const { productId, action } = req.body;

  const VALID_ACTIONS = ['increment', 'decrement'];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateUpdateGuestCartQuantity', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 150
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  // Validate action
  const actionCheck = validateField(action, 'action', {
    required: true,
    type: 'string',
    enum: VALID_ACTIONS
  });
  if (!actionCheck.isValid) {
    errors.push(...actionCheck.errors);
  } else {
    req.body.action = actionCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateUpdateGuestCartQuantity', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 CANCEL PAYMENT VALIDATION
 ********************************************************************/

export const validateCancelPayment = (req, res, next) => {
  const errors = [];
  const { orderId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateCancelPayment', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  const orderIdCheck = validateField(orderId, 'orderId', {
    required: true,
    type: 'string',
    minLength: 10,
    maxLength: 150
  });
  if (!orderIdCheck.isValid) {
    errors.push(...orderIdCheck.errors);
  } else {
    req.body.orderId = orderIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateCancelPayment', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET CASH ORDER STATUS VALIDATION
 ********************************************************************/

export const validateGetCashOrderStatus = (req, res, next) => {
  const errors = [];
  const { orderId } = req.params;

  const orderIdCheck = validateField(orderId, 'orderId', {
    required: true,
    type: 'string',
    minLength: 10,
    maxLength: 150
  });
  if (!orderIdCheck.isValid) {
    errors.push(...orderIdCheck.errors);
  } else {
    req.params.orderId = orderIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetCashOrderStatus', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 CHECK RAZORPAY PAYMENT STATUS VALIDATION
 ********************************************************************/

export const validateCheckPaymentStatus = (req, res, next) => {
  const errors = [];
  const { orderId, razorpayOrderId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateCheckPaymentStatus', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  if (!orderId && !razorpayOrderId) {
    const errMsg = ['Either orderId or razorpayOrderId is required'];
    logValidationErrors('validateCheckPaymentStatus', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Either orderId or razorpayOrderId is required'
    });
  }

  if (orderId) {
    const orderIdCheck = validateField(orderId, 'orderId', {
      type: 'string',
      minLength: 10,
      maxLength: 150
    });
    if (!orderIdCheck.isValid) {
      errors.push(...orderIdCheck.errors);
    } else {
      req.body.orderId = orderIdCheck.sanitized;
    }
  }

  if (razorpayOrderId) {
    const razorpayOrderIdCheck = validateField(razorpayOrderId, 'razorpayOrderId', {
      type: 'string',
      minLength: 10,
      maxLength: 150
    });
    if (!razorpayOrderIdCheck.isValid) {
      errors.push(...razorpayOrderIdCheck.errors);
    } else {
      req.body.razorpayOrderId = razorpayOrderIdCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    logValidationErrors('validateCheckPaymentStatus', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET PRINTING BILL DATA VALIDATION
 ********************************************************************/

export const validateGetPrintingData = (req, res, next) => {
  const errors = [];
  const { orderId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetPrintingData', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  const orderIdCheck = validateField(orderId, 'orderId', {
    required: true,
    type: 'string',
    minLength: 10,
    maxLength: 150
  });
  if (!orderIdCheck.isValid) {
    errors.push(...orderIdCheck.errors);
  } else {
    req.body.orderId = orderIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetPrintingData', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 GET RAZORPAY SDK DATA VALIDATION
 ********************************************************************/

export const validateGetPaymentSDKData = (req, res, next) => {
  const errors = [];
  const { orderId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    const errMsg = ['Security violation: NoSQL injection detected'];
    logValidationErrors('validateGetPaymentSDKData', errMsg, req);
    return res.status(400).json({
      success: false,
      message: 'Security violation: NoSQL injection detected'
    });
  }

  const orderIdCheck = validateField(orderId, 'orderId', {
    required: true,
    type: 'string',
    minLength: 10,
    maxLength: 150
  });
  if (!orderIdCheck.isValid) {
    errors.push(...orderIdCheck.errors);
  } else {
    req.body.orderId = orderIdCheck.sanitized;
  }

  if (errors.length > 0) {
    logValidationErrors('validateGetPaymentSDKData', errors, req);
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

// Pending to Confirm Schema
export const pendingToConfirmSchema = Joi.object({
  pendingOrderId: Joi.string().required(),
  transactionId: Joi.string().required(),
  // razorpayPaymentId: Joi.string().required(),
  // amount: Joi.number().positive().required(),
  secretKey: Joi.string().required(),  // ✅ Add this
  metadata: Joi.object().optional(),
});

// Bill Generation Schema
export const billGenerationSchema = Joi.object({
  orderId: Joi.string().required(),
  userId: Joi.string().optional(),
  metadata: Joi.object().optional(),
});

// Bill Notification Schema
export const billNotificationSchema = Joi.object({
  orderId: Joi.string().required(),
  billId: Joi.string().required(),
  customerPhone: Joi.string().required(),
  userId: Joi.string().optional(),
  billUrl: Joi.string().uri().optional(),
  email: Joi.string().email().optional(),
  phone: Joi.string().optional(),
  metadata: Joi.object().optional(),
});

// ===================================
// VALIDATOR FUNCTIONS
// ===================================

/**
 * Validate job data against schema
 * @param {Object} data - Data to validate
 * @param {Joi.Schema} schema - Joi schema
 * @returns {Object} - { isValid, error, value }
 */
export function validateJobData(data, schema) {
  const { error, value } = schema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    const errorMessages = error.details.map((detail) => detail.message);
    // Debug print for Joi validation error
    if (process && typeof process.env !== "undefined" && process.env.DEBUG_VALIDATION === "true") {
      // If you want to control debug by ENV, else always console.debug:
      // (uncomment as needed)
      // console.debug('[JOI VALIDATION FAIL][validateJobData]', errorMessages);
    }
    console.debug('[JOI VALIDATION FAIL][validateJobData]', {
      error: errorMessages,
      data
    });
    return {
      isValid: false,
      error: errorMessages.join(", "),
      value: null,
    };
  }

  return {
    isValid: true,
    error: null,
    value,
  };
}

/**
 * Check job data size
 * @param {Object} data - Job data
 * @param {Number} maxSizeKB - Maximum size in KB (default 100KB)
 * @returns {Boolean}
 */
export function checkJobDataSize(data, maxSizeKB = 100) {
  const dataSize = Buffer.byteLength(JSON.stringify(data), "utf8");
  const maxSize = maxSizeKB * 1024;

  if (dataSize > maxSize) {
    throw new Error(
      `Job data size (${(dataSize / 1024).toFixed(2)}KB) exceeds maximum allowed size (${maxSizeKB}KB)`
    );
  }

  return true;
}

/**
 * Sanitize job data
 * @param {Object} data - Data to sanitize
 * @returns {Object} - Sanitized data
 */
export function sanitizeJobData(data) {
  // Remove sensitive fields if any
  const sanitized = { ...data };
  
  // Remove common sensitive fields
  delete sanitized.password;
  delete sanitized.token;
  delete sanitized.apiKey;
  delete sanitized.secret;

  return sanitized;
}

/**
 * Generate unique job ID
 * @param {String} prefix - Prefix for job ID
 * @returns {String}
 */
export function generateJobId(prefix = "job") {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export default {
  mainOrderSchema,
  savedpendingorderSchema,
  pendingToConfirmSchema,
  billGenerationSchema,
  billNotificationSchema,
  validateJobData,
  checkJobDataSize,
  sanitizeJobData,
  generateJobId,
};