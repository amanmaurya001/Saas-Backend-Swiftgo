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

  if (!value) return { isValid: true, errors: [], sanitized: value };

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

  if (options.type === 'email') {
    sanitized = sanitizeInput(value);
    if (!validator.isEmail(sanitized)) {
      errors.push(`${fieldName} must be a valid email`);
    }
  }

  if (options.type === 'phone') {
    sanitized = sanitizeInput(value);
    if (!validator.isMobilePhone(sanitized, 'any')) {
      errors.push(`${fieldName} must be a valid phone number`);
    }
  }

  if (options.type === 'url') {
    sanitized = sanitizeInput(value);
    if (!validator.isURL(sanitized, { require_protocol: false })) {
      errors.push(`${fieldName} must be a valid URL`);
    }
  }

  if (options.type === 'number') {
    if (isNaN(value)) {
      errors.push(`${fieldName} must be a number`);
    }
  }

  // Length validation
  if (options.minLength && sanitized.length < options.minLength) {
    errors.push(`${fieldName} must be at least ${options.minLength} characters`);
  }
  if (options.maxLength && sanitized.length > options.maxLength) {
    errors.push(`${fieldName} must not exceed ${options.maxLength} characters`);
  }

  // Pattern matching
  if (options.pattern && !options.pattern.test(sanitized)) {
    errors.push(`${fieldName} format is invalid`);
  }

  return {
    isValid: errors.length === 0,
    errors,
    sanitized
  };
};

/********************************************************************
 *                 FETCH BUSINESS VALIDATION
 ********************************************************************/

export const validateGetBranches = (req, res, next) => {
  const errors = [];
  const { businessId } = req.body;

  // Check NoSQL injection in body
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate businessId
  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });

  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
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
 *                 CREATE BUSINESS VALIDATION
 ********************************************************************/

export const validateCreateBusiness = (req, res, next) => {
  const errors = [];
  const {
    businessName,
    businessUsername,
    businessDescription,
    email,
    phoneNo,
    website
  } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate businessName
  const nameCheck = validateField(businessName, 'businessName', {
    required: true,
    type: 'string',
    minLength: 2,
    maxLength: 100
  });
  if (!nameCheck.isValid) {
    errors.push(...nameCheck.errors);
  } else {
    req.body.businessName = nameCheck.sanitized;
  }

  // Validate businessUsername
  const usernameCheck = validateField(businessUsername, 'businessUsername', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 50,
    pattern: /^[a-zA-Z0-9_-]+$/
  });
  if (!usernameCheck.isValid) {
    errors.push(...usernameCheck.errors);
  } else {
    req.body.businessUsername = usernameCheck.sanitized;
  }

  // Validate email
  const emailCheck = validateField(email, 'email', {
    required: true,
    type: 'email'
  });
  if (!emailCheck.isValid) {
    errors.push(...emailCheck.errors);
  } else {
    req.body.email = emailCheck.sanitized;
  }

  // Validate phoneNo
  const phoneCheck = validateField(phoneNo, 'phoneNo', {
    required: true,
    type: 'phone'
  });
  if (!phoneCheck.isValid) {
    errors.push(...phoneCheck.errors);
  } else {
    req.body.phoneNo = phoneCheck.sanitized;
  }

  // Validate businessDescription (optional)
  if (businessDescription) {
    const descCheck = validateField(businessDescription, 'businessDescription', {
      type: 'string',
      maxLength: 500
    });
    if (!descCheck.isValid) {
      errors.push(...descCheck.errors);
    } else {
      req.body.businessDescription = descCheck.sanitized;
    }
  }

  // Validate website (optional)
  if (website) {
    const websiteCheck = validateField(website, 'website', {
      type: 'url'
    });
    if (!websiteCheck.isValid) {
      errors.push(...websiteCheck.errors);
    } else {
      req.body.website = websiteCheck.sanitized;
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
 *                 CREATE BRANCH VALIDATION
 ********************************************************************/

export const validateCreateBranch = (req, res, next) => {
  const errors = [];
  const {
    business_id,
    branch_name,
    address,
    city,
    state,
    pincode,
    phone_no,
    email,
    opening_time,
    closing_time
  } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate business_id
  const businessIdCheck = validateField(business_id, 'business_id', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.business_id = businessIdCheck.sanitized;
  }

  // Validate branch_name
  const branchNameCheck = validateField(branch_name, 'branch_name', {
    required: true,
    type: 'string',
    minLength: 2,
    maxLength: 100
  });
  if (!branchNameCheck.isValid) {
    errors.push(...branchNameCheck.errors);
  } else {
    req.body.branch_name = branchNameCheck.sanitized;
  }

  // Validate address
  const addressCheck = validateField(address, 'address', {
    required: true,
    type: 'string',
    minLength: 5,
    maxLength: 300
  });
  if (!addressCheck.isValid) {
    errors.push(...addressCheck.errors);
  } else {
    req.body.address = addressCheck.sanitized;
  }

  // Validate city (optional)
  if (city) {
    const cityCheck = validateField(city, 'city', {
      type: 'string',
      maxLength: 100
    });
    if (!cityCheck.isValid) {
      errors.push(...cityCheck.errors);
    } else {
      req.body.city = cityCheck.sanitized;
    }
  }

  // Validate state (optional)
  if (state) {
    const stateCheck = validateField(state, 'state', {
      type: 'string',
      maxLength: 100
    });
    if (!stateCheck.isValid) {
      errors.push(...stateCheck.errors);
    } else {
      req.body.state = stateCheck.sanitized;
    }
  }

  // Validate pincode (optional)
  if (pincode) {
    const pincodeCheck = validateField(pincode, 'pincode', {
      type: 'string',
      pattern: /^[0-9]{6}$/
    });
    if (!pincodeCheck.isValid) {
      errors.push('pincode must be a valid 6-digit code');
    } else {
      req.body.pincode = pincodeCheck.sanitized;
    }
  }

  // Validate phone_no (optional)
  if (phone_no) {
    const phoneCheck = validateField(phone_no, 'phone_no', {
      type: 'phone'
    });
    if (!phoneCheck.isValid) {
      errors.push(...phoneCheck.errors);
    } else {
      req.body.phone_no = phoneCheck.sanitized;
    }
  }

  // Validate email (optional)
  if (email) {
    const emailCheck = validateField(email, 'email', {
      type: 'email'
    });
    if (!emailCheck.isValid) {
      errors.push(...emailCheck.errors);
    } else {
      req.body.email = emailCheck.sanitized;
    }
  }

  // Validate opening_time (optional)
  if (opening_time) {
    const openingCheck = validateField(opening_time, 'opening_time', {
      type: 'string',
      pattern: /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/
    });
    if (!openingCheck.isValid) {
      errors.push('opening_time must be in HH:MM format');
    } else {
      req.body.opening_time = openingCheck.sanitized;
    }
  }

  // Validate closing_time (optional)
  if (closing_time) {
    const closingCheck = validateField(closing_time, 'closing_time', {
      type: 'string',
      pattern: /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/
    });
    if (!closingCheck.isValid) {
      errors.push('closing_time must be in HH:MM format');
    } else {
      req.body.closing_time = closingCheck.sanitized;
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
 *                 DELETE BUSINESS VALIDATION
 ********************************************************************/

export const validateDeleteBusiness = (req, res, next) => {
  const errors = [];
  const { businessId } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate businessId
  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });

  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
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
 *                 DELETE BRANCH VALIDATION
 ********************************************************************/

export const validateDeleteBranch = (req, res, next) => {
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

/********************************************************************
 *                 EDIT FETCH BUSINESS VALIDATION
 ********************************************************************/

export const validateEditFetchBusiness = (req, res, next) => {
  const errors = [];
  const { businessId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });

  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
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
 *                 EDIT FETCH BRANCH VALIDATION
 ********************************************************************/

export const validateEditFetchBranch = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

/********************************************************************
 *                 NAVBAR - SET CURRENT BRANCH VALIDATION
 ********************************************************************/

export const validateSetCurrentBranch = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

/********************************************************************
 *                 NAVBAR - UPDATE STATUS VALIDATION
 ********************************************************************/

export const validateUpdateStatus = (req, res, next) => {
  const errors = [];
  const { status, branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  const statusCheck = validateField(status, 'status', {
    required: true,
    type: 'string'
  });

  if (!statusCheck.isValid) {
    errors.push(...statusCheck.errors);
  } else if (!['live', 'break', 'close'].includes(statusCheck.sanitized)) {
    errors.push("status must be 'live', 'break', or 'close'");
  } else {
    req.body.status = statusCheck.sanitized;
  }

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

/********************************************************************
 *                 STAFF - CREATE VALIDATION
 ********************************************************************/

export const validateCreateStaff = (req, res, next) => {
  const errors = [];
  const { branchId, staffName, username, password, role } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

  const staffNameCheck = validateField(staffName, 'staffName', {
    required: true,
    type: 'string',
    minLength: 2,
    maxLength: 100
  });

  if (!staffNameCheck.isValid) {
    errors.push(...staffNameCheck.errors);
  } else {
    req.body.staffName = staffNameCheck.sanitized;
  }

  const usernameCheck = validateField(username, 'username', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 50,
    pattern: /^[a-zA-Z0-9_-]+$/
  });

  if (!usernameCheck.isValid) {
    errors.push(...usernameCheck.errors);
  } else {
    req.body.username = usernameCheck.sanitized;
  }

  const passwordCheck = validateField(password, 'password', {
    required: true,
    type: 'string',
    minLength: 6,
    maxLength: 100
  });

  if (!passwordCheck.isValid) {
    errors.push(...passwordCheck.errors);
  } else {
    req.body.password = passwordCheck.sanitized;
  }

  const roleCheck = validateField(role, 'role', {
    required: true,
    type: 'string'
  });

  if (!roleCheck.isValid) {
    errors.push(...roleCheck.errors);
  } else if (!['manager', 'kitchen', 'cashier'].includes(roleCheck.sanitized)) {
    errors.push("role must be 'manager', 'staff', or 'admin'");
  } else {
    req.body.role = roleCheck.sanitized;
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
 *                 QR CODE - CREATE PICKUP VALIDATION
 ********************************************************************/

export const validateCreatePickupQr = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

/********************************************************************
 *                 QR CODE - FETCH PICKUP VALIDATION
 ********************************************************************/

export const validateFetchPickupQr = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

/********************************************************************
 *                 QR CODE - DELETE PICKUP VALIDATION
 ********************************************************************/

export const validateDeletePickupQr = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

/********************************************************************
 *                 QR CODE - CREATE TABLE VALIDATION
 ********************************************************************/

export const validateCreateTableQr = (req, res, next) => {
  const errors = [];
  const { branchId, tableNo } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

  const tableNoCheck = validateField(tableNo, 'tableNo', {
    required: true,
    type: 'string',
    minLength: 1,
    maxLength: 20
  });

  if (!tableNoCheck.isValid) {
    errors.push(...tableNoCheck.errors);
  } else {
    req.body.tableNo = tableNoCheck.sanitized;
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
 *                 QR CODE - FETCH TABLE VALIDATION
 ********************************************************************/

export const validateFetchTableQr = (req, res, next) => {
  const errors = [];
  const { branchId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

/********************************************************************
 *                 QR CODE - DELETE TABLE VALIDATION
 ********************************************************************/

export const validateDeleteTableQr = (req, res, next) => {
  const errors = [];
  const { branchId, tableNo } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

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

  const tableNoCheck = validateField(tableNo, 'tableNo', {
    required: true,
    type: 'string',
    minLength: 1,
    maxLength: 20
  });

  if (!tableNoCheck.isValid) {
    errors.push(...tableNoCheck.errors);
  } else {
    req.body.tableNo = tableNoCheck.sanitized;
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
 *                 QR CODE - CREATE FOOD COURT TABLE VALIDATION
 ********************************************************************/

export const validateCreateFoodCourtTableQr = (req, res, next) => {
  const errors = [];
  const { businessId, tableNo } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });

  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
  }

  const tableNoCheck = validateField(tableNo, 'tableNo', {
    required: true,
    type: 'string',
    minLength: 1,
    maxLength: 20
  });

  if (!tableNoCheck.isValid) {
    errors.push(...tableNoCheck.errors);
  } else {
    req.body.tableNo = tableNoCheck.sanitized;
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
 *                 QR CODE - FETCH BUSINESS QR VALIDATION
 ********************************************************************/

export const validateFetchBusinessQr = (req, res, next) => {
  const errors = [];
  const { businessId } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });

  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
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
 *                 QR CODE - DELETE FOOD COURT TABLE VALIDATION
 ********************************************************************/

export const validateDeleteFoodCourtTableQr = (req, res, next) => {
  const errors = [];
  const { businessId, tableNo } = req.body;

  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });

  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
  }

  const tableNoCheck = validateField(tableNo, 'tableNo', {
    required: true,
    type: 'string',
    minLength: 1,
    maxLength: 20
  });

  if (!tableNoCheck.isValid) {
    errors.push(...tableNoCheck.errors);
  } else {
    req.body.tableNo = tableNoCheck.sanitized;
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
 *                 UPDATE BUSINESS VALIDATION
 ********************************************************************/

export const validateUpdateBusiness = (req, res, next) => {
  const errors = [];
  const {
    businessId,
    business_name,
    business_username,
    business_description,
    email,
    phone_no,
    website,
  } = req.body;

  // Check NoSQL injection
  if (detectNoSQLInjection(req.body)) {
    return res.status(400).json({
      message: 'Security violation: NoSQL injection detected',
      errors: ['Request contains malicious NoSQL operators']
    });
  }

  // Validate businessId
  const businessIdCheck = validateField(businessId, 'businessId', {
    required: true,
    type: 'string',
    minLength: 3,
    maxLength: 100
  });
  if (!businessIdCheck.isValid) {
    errors.push(...businessIdCheck.errors);
  } else {
    req.body.businessId = businessIdCheck.sanitized;
  }

  // Validate business_name (optional for update)
  if (business_name !== undefined) {
    const nameCheck = validateField(business_name, 'business_name', {
      type: 'string',
      minLength: 2,
      maxLength: 100
    });
    if (!nameCheck.isValid) {
      errors.push(...nameCheck.errors);
    } else {
      req.body.business_name = nameCheck.sanitized;
    }
  }

  // Validate business_username (optional for update)
  if (business_username !== undefined) {
    const usernameCheck = validateField(business_username, 'business_username', {
      type: 'string',
      minLength: 3,
      maxLength: 50,
      pattern: /^[a-zA-Z0-9_-]+$/
    });
    if (!usernameCheck.isValid) {
      errors.push(...usernameCheck.errors);
    } else {
      req.body.business_username = usernameCheck.sanitized;
    }
  }

  // Validate email (optional for update)
  if (email !== undefined) {
    const emailCheck = validateField(email, 'email', {
      type: 'email'
    });
    if (!emailCheck.isValid) {
      errors.push(...emailCheck.errors);
    } else {
      req.body.email = emailCheck.sanitized;
    }
  }

  // Validate phone_no (optional for update)
  if (phone_no !== undefined) {
    const phoneCheck = validateField(phone_no, 'phone_no', {
      type: 'phone'
    });
    if (!phoneCheck.isValid) {
      errors.push(...phoneCheck.errors);
    } else {
      req.body.phone_no = phoneCheck.sanitized;
    }
  }

  // Validate business_description (optional)
  if (business_description !== undefined) {
    const descCheck = validateField(business_description, 'business_description', {
      type: 'string',
      maxLength: 500
    });
    if (!descCheck.isValid) {
      errors.push(...descCheck.errors);
    } else {
      req.body.business_description = descCheck.sanitized;
    }
  }

  // Validate website (optional)
  if (website !== undefined) {
    const websiteCheck = validateField(website, 'website', {
      type: 'url'
    });
    if (!websiteCheck.isValid) {
      errors.push(...websiteCheck.errors);
    } else {
      req.body.website = websiteCheck.sanitized;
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
 *                 UPDATE BRANCH VALIDATION
 ********************************************************************/

export const validateUpdateBranch = (req, res, next) => {
  const errors = [];
  const {
    branchId,
    branch_name,
    address,
    city,
    state,
    pincode,
    phone_no,
    email,
    opening_hours
  } = req.body;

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

  // Validate branch_name (optional for update)
  if (branch_name !== undefined) {
    const nameCheck = validateField(branch_name, 'branch_name', {
      type: 'string',
      minLength: 2,
      maxLength: 100
    });
    if (!nameCheck.isValid) {
      errors.push(...nameCheck.errors);
    } else {
      req.body.branch_name = nameCheck.sanitized;
    }
  }

  // Validate address (optional)
  if (address !== undefined) {
    const addressCheck = validateField(address, 'address', {
      type: 'string',
      minLength: 5,
      maxLength: 200
    });
    if (!addressCheck.isValid) {
      errors.push(...addressCheck.errors);
    } else {
      req.body.address = addressCheck.sanitized;
    }
  }

  // Validate city (optional)
  if (city !== undefined) {
    const cityCheck = validateField(city, 'city', {
      type: 'string',
      minLength: 2,
      maxLength: 50
    });
    if (!cityCheck.isValid) {
      errors.push(...cityCheck.errors);
    } else {
      req.body.city = cityCheck.sanitized;
    }
  }

  // Validate state (optional)
  if (state !== undefined) {
    const stateCheck = validateField(state, 'state', {
      type: 'string',
      minLength: 2,
      maxLength: 50
    });
    if (!stateCheck.isValid) {
      errors.push(...stateCheck.errors);
    } else {
      req.body.state = stateCheck.sanitized;
    }
  }

  // Validate pincode (optional)
  if (pincode !== undefined) {
    const pincodeCheck = validateField(pincode, 'pincode', {
      type: 'string',
      minLength: 4,
      maxLength: 10,
      pattern: /^[0-9]+$/
    });
    if (!pincodeCheck.isValid) {
      errors.push(...pincodeCheck.errors);
    } else {
      req.body.pincode = pincodeCheck.sanitized;
    }
  }

  // Validate phone_no (optional)
  if (phone_no !== undefined) {
    const phoneCheck = validateField(phone_no, 'phone_no', {
      type: 'phone'
    });
    if (!phoneCheck.isValid) {
      errors.push(...phoneCheck.errors);
    } else {
      req.body.phone_no = phoneCheck.sanitized;
    }
  }

  // Validate email (optional)
  if (email !== undefined) {
    const emailCheck = validateField(email, 'email', {
      type: 'email'
    });
    if (!emailCheck.isValid) {
      errors.push(...emailCheck.errors);
    } else {
      req.body.email = emailCheck.sanitized;
    }
  }

  // Validate opening_hours (optional)
  if (opening_hours !== undefined) {
    const hoursCheck = validateField(opening_hours, 'opening_hours', {
      type: 'string',
      maxLength: 100
    });
    if (!hoursCheck.isValid) {
      errors.push(...hoursCheck.errors);
    } else {
      req.body.opening_hours = hoursCheck.sanitized;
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