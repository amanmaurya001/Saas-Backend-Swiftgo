import validator from 'validator';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const window = new JSDOM('').window;
const DOMPurify = createDOMPurify(window);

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

/********************************************************************
 *                 CREATE CATEGORY VALIDATION
 ********************************************************************/

export const validateCreateCategory = (req, res, next) => {
  const errors = [];
  const { branch_id, category_name, description } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate branch_id
  const branchIdCheck = validateField(branch_id, 'branch_id', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branch_id = branchIdCheck.sanitized;
  }

  // Validate category_name
  const nameCheck = validateField(category_name, 'category_name', {
    required: true,
    type: 'string',
    minLength: 2,
    maxLength: 100
  });
  if (!nameCheck.isValid) {
    errors.push(...nameCheck.errors);
  } else {
    req.body.category_name = nameCheck.sanitized;
  }

  // Validate description (optional)
  if (description) {
    const descCheck = validateField(description, 'description', {
      type: 'string',
      maxLength: 500
    });
    if (!descCheck.isValid) {
      errors.push(...descCheck.errors);
    } else {
      req.body.description = descCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 CREATE PRODUCT VALIDATION
 ********************************************************************/

export const validateCreateProduct = (req, res, next) => {
  const errors = [];
  const { product_name, description, category_id } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate category_id
  const categoryIdCheck = validateField(category_id, 'category_id', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.body.category_id = categoryIdCheck.sanitized;
  }

  // Validate product_name
  const nameCheck = validateField(product_name, 'product_name', {
    required: true,
    type: 'string',
    minLength: 2,
    maxLength: 100
  });
  if (!nameCheck.isValid) {
    errors.push(...nameCheck.errors);
  } else {
    req.body.product_name = nameCheck.sanitized;
  }

  // Validate description (optional)
  if (description) {
    const descCheck = validateField(description, 'description', {
      type: 'string',
      maxLength: 1000
    });
    if (!descCheck.isValid) {
      errors.push(...descCheck.errors);
    } else {
      req.body.description = descCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 CREATE PRODUCT VARIANT VALIDATION
 ********************************************************************/

export const validateCreateProductVariant = (req, res, next) => {
  const errors = [];
  const { product_id, variant_name, price } = req.body;

  const VALID_VARIANTS = ["half", "full", "small", "medium", "large", "only"];

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate product_id
  const productIdCheck = validateField(product_id, 'product_id', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.product_id = productIdCheck.sanitized;
  }

  // Validate variant_name
  const variantNameCheck = validateField(variant_name, 'variant_name', {
    required: true,
    type: 'string',
    enum: VALID_VARIANTS
  });
  if (!variantNameCheck.isValid) {
    errors.push(...variantNameCheck.errors);
  } else {
    req.body.variant_name = variantNameCheck.sanitized;
  }

  // Validate price
  const priceCheck = validateField(price, 'price', {
    required: true,
    type: 'number',
    min: 0.01,
    max: 999999.99
  });
  if (!priceCheck.isValid) {
    errors.push(...priceCheck.errors);
  } else {
    req.body.price = priceCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 UPDATE CATEGORY VALIDATION
 ********************************************************************/

export const validateUpdateCategory = (req, res, next) => {
  const errors = [];
  const { categoryId, category_name, description } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.body.categoryId = categoryIdCheck.sanitized;
  }

  // Validate category_name (optional for update)
  if (category_name !== undefined) {
    const nameCheck = validateField(category_name, 'category_name', {
      type: 'string',
      minLength: 2,
      maxLength: 100
    });
    if (!nameCheck.isValid) {
      errors.push(...nameCheck.errors);
    } else {
      req.body.category_name = nameCheck.sanitized;
    }
  }

  // Validate description (optional)
  if (description !== undefined) {
    const descCheck = validateField(description, 'description', {
      type: 'string',
      maxLength: 500
    });
    if (!descCheck.isValid) {
      errors.push(...descCheck.errors);
    } else {
      req.body.description = descCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 UPDATE PRODUCT VALIDATION
 ********************************************************************/

export const validateUpdateProduct = (req, res, next) => {
  const errors = [];
  const { productId, product_name, description } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  // Validate product_name (optional for update)
  if (product_name !== undefined) {
    const nameCheck = validateField(product_name, 'product_name', {
      type: 'string',
      minLength: 2,
      maxLength: 100
    });
    if (!nameCheck.isValid) {
      errors.push(...nameCheck.errors);
    } else {
      req.body.product_name = nameCheck.sanitized;
    }
  }

  // Validate description (optional)
  if (description !== undefined) {
    const descCheck = validateField(description, 'description', {
      type: 'string',
      maxLength: 1000
    });
    if (!descCheck.isValid) {
      errors.push(...descCheck.errors);
    } else {
      req.body.description = descCheck.sanitized;
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 DELETE CATEGORY VALIDATION
 ********************************************************************/

export const validateDeleteCategory = (req, res, next) => {
  const errors = [];
  const { categoryId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.body.categoryId = categoryIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 DELETE PRODUCT VALIDATION
 ********************************************************************/

export const validateDeleteProduct = (req, res, next) => {
  const errors = [];
  const { productId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 DELETE PRODUCT VARIANT VALIDATION
 ********************************************************************/

export const validateDeleteProductVariant = (req, res, next) => {
  const errors = [];
  const { variantId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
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

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

/********************************************************************
 *                 FETCH VALIDATIONS
 ********************************************************************/

export const validateGetCategoriesByBranch = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate branchId
  const branchIdCheck = validateField(branchId, 'branchId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!branchIdCheck.isValid) {
    errors.push(...branchIdCheck.errors);
  } else {
    req.body.branchId = branchIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

export const validateGetProductsByCategory = (req, res, next) => {
  const errors = [];
  const { categoryId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.body.categoryId = categoryIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

export const validateGetProductVariants = (req, res, next) => {
  const errors = [];
  const { productId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

export const validateEditFetchCategory = (req, res, next) => {
  const errors = [];
  const { categoryId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate categoryId
  const categoryIdCheck = validateField(categoryId, 'categoryId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!categoryIdCheck.isValid) {
    errors.push(...categoryIdCheck.errors);
  } else {
    req.body.categoryId = categoryIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

export const validateEditFetchProduct = (req, res, next) => {
  const errors = [];
  const { productId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};

export const validateVariantCreateDisableApi = (req, res, next) => {
  const errors = [];
  const { productId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate productId
  const productIdCheck = validateField(productId, 'productId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!productIdCheck.isValid) {
    errors.push(...productIdCheck.errors);
  } else {
    req.body.productId = productIdCheck.sanitized;
  }

  if (errors.length > 0) {
    return res.status(400).json({
      message: 'Validation failed',
      errors
    });
  }

  next();
};