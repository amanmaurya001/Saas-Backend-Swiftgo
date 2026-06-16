// ===================================================================================================
// INPUT VALIDATOR - Auth, Register, Profile
// ===================================================================================================

import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const window = new JSDOM('').window;
const DOMPurify = createDOMPurify(window);

// ===================================
// SECURITY UTILITIES
// ===================================

const sanitize = (input) => {
  if (typeof input !== 'string') return input;
  return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
};

const hasSQLInjection = (input) => {
  if (typeof input !== 'string') return false;
  return [
    /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|DECLARE)\b)/gi,
    /(--|;|\/\*|\*\/|xp_|sp_)/gi,
    /(\bOR\b|\bAND\b).*?=.*?/gi,
    /('|(\\')|(;)|(--)|(\/\*))/gi,
  ].some((p) => p.test(input));
};

const hasNoSQLInjection = (input) => {
  if (typeof input !== 'object' || input === null) return false;
  const str = JSON.stringify(input);
  return [/\$where/gi, /\$ne/gi, /\$gt/gi, /\$lt/gi, /\$regex/gi, /\$or/gi, /\$and/gi, /\$nin/gi, /\$in/gi]
    .some((p) => p.test(str));
};

const hasScriptTags = (input) => {
  if (typeof input !== 'string') return false;
  return [
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
    /javascript:/gi,
    /on\w+\s*=/gi,
    /<iframe/gi,
    /<object/gi,
    /<embed/gi,
  ].some((p) => p.test(input));
};

const logFail = (fn, errors, req) => {
  if (errors?.length > 0) {
    console.debug(`[VALIDATION FAIL][${fn}]`, {
      errors,
      path: req?.path,
      body: req?.body,
      time: new Date().toISOString(),
    });
  }
};

const fail = (res, errors, status = 400) =>
  res.status(status).json({ success: false, message: 'Validation failed', errors });

const securityFail = (res, fn, req) => {
  const msg = ['Security violation: NoSQL injection detected'];
  logFail(fn, msg, req);
  return res.status(400).json({ success: false, message: msg[0], errors: msg });
};

// ===================================
// PATTERNS
// ===================================
const PATTERNS = {
  phone:    /^[6-9]\d{9}$/,                    // Indian mobile
  email:    /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  pincode:  /^\d{6}$/,
  aadhar:   /^\d{12}$/,
  dob:      /^\d{4}-\d{2}-\d{2}$/,             // YYYY-MM-DD
  otp:      /^\d{4,8}$/,
  gender:   /^(male|female|other)$/i,
  username: /^[a-zA-Z0-9_]{3,30}$/,
  uuid:     /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
};

/********************************************************************
 *               REGISTER - NEW USER
 ********************************************************************/

export const validateRegisterNewUser = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateRegisterNewUser', req);

  const {
    name, dob, gender, username, password_hash,
    phone_no, email, adhar_no, business_type,
  } = req.body;

  // Required presence check
  const required = { name, dob, gender, username, password_hash, phone_no, email, adhar_no, business_type };
  for (const [field, val] of Object.entries(required)) {
    if (!val || String(val).trim() === '') errors.push(`${field} is required`);
  }
  if (errors.length > 0) {
    logFail('validateRegisterNewUser', errors, req);
    return fail(res, errors);
  }

  // Sanitize & deep validate
  if (hasScriptTags(name) || hasSQLInjection(name)) errors.push('name contains invalid content');
  else if (name.trim().length < 2 || name.trim().length > 100) errors.push('name must be 2–100 characters');
  else req.body.name = sanitize(name);

  if (!PATTERNS.dob.test(dob)) errors.push('dob must be YYYY-MM-DD format');

  if (!PATTERNS.gender.test(gender)) errors.push('gender must be male, female, or other');

  if (!PATTERNS.username.test(username)) errors.push('username must be 3–30 alphanumeric/underscore characters');
  else req.body.username = sanitize(username);

  if (password_hash.length < 8) errors.push('password must be at least 8 characters');
  if (password_hash.length > 128) errors.push('password is too long');

  if (!PATTERNS.phone.test(phone_no)) errors.push('phone_no must be a valid 10-digit Indian mobile number');

  if (!PATTERNS.email.test(email)) errors.push('email is invalid');
  else req.body.email = sanitize(email).toLowerCase();

  if (!PATTERNS.aadhar.test(adhar_no)) errors.push('adhar_no must be exactly 12 digits');

  if (hasScriptTags(business_type) || hasSQLInjection(business_type)) errors.push('business_type contains invalid content');
  else if (business_type.trim().length < 2 || business_type.trim().length > 100) errors.push('business_type must be 2–100 characters');
  else req.body.business_type = sanitize(business_type);

  if (errors.length > 0) {
    logFail('validateRegisterNewUser', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               REGISTER - VERIFY OTP
 ********************************************************************/

export const validateVerifyOtp = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateVerifyOtp', req);

  const { registration_id, otp } = req.body;

  if (!registration_id || String(registration_id).trim() === '') errors.push('registration_id is required');
  else if (!PATTERNS.uuid.test(registration_id)) errors.push('registration_id is invalid');

  if (!otp || String(otp).trim() === '') errors.push('otp is required');
  else if (!PATTERNS.otp.test(String(otp))) errors.push('otp must be 4–8 digits');

  if (errors.length > 0) {
    logFail('validateVerifyOtp', errors, req);
    return fail(res, errors);
  }

  req.body.registration_id = sanitize(registration_id);
  req.body.otp = sanitize(String(otp));
  next();
};

/********************************************************************
 *               REGISTER - RESEND OTP
 ********************************************************************/

export const validateResendOtp = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateResendOtp', req);

  const { registration_id } = req.body;

  if (!registration_id || String(registration_id).trim() === '') {
    errors.push('registration_id is required');
  } else if (!PATTERNS.uuid.test(registration_id)) {
    errors.push('registration_id is invalid');
  }

  if (errors.length > 0) {
    logFail('validateResendOtp', errors, req);
    return fail(res, errors);
  }

  req.body.registration_id = sanitize(registration_id);
  next();
};

/********************************************************************
 *               AUTH - ADMIN LOGIN
 ********************************************************************/

export const validateLoginAdmin = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateLoginAdmin', req);

  const { username, password } = req.body;

  if (!username || String(username).trim() === '') errors.push('username is required');
  else if (hasSQLInjection(username) || hasScriptTags(username)) errors.push('username contains invalid content');
  else if (!PATTERNS.username.test(username)) errors.push('username format is invalid');
  else req.body.username = sanitize(username);

  if (!password || String(password).trim() === '') errors.push('password is required');
  else if (password.length < 8) errors.push('password must be at least 8 characters');
  else if (password.length > 128) errors.push('password is too long');

  if (errors.length > 0) {
    logFail('validateLoginAdmin', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               AUTH - STAFF LOGIN
 ********************************************************************/

export const validateStaffLogin = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateStaffLogin', req);

  const { username, password } = req.body;

  if (!username || String(username).trim() === '') errors.push('username is required');
  else if (hasSQLInjection(username) || hasScriptTags(username)) errors.push('username contains invalid content');
  else if (!PATTERNS.username.test(username)) errors.push('username format is invalid');
  else req.body.username = sanitize(username);

  if (!password || String(password).trim() === '') errors.push('password is required');
  else if (password.length < 6) errors.push('password must be at least 6 characters');
  else if (password.length > 128) errors.push('password is too long');

  if (errors.length > 0) {
    logFail('validateStaffLogin', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               AUTH - CHANGE PASSWORD (ADMIN)
 ********************************************************************/

export const validateChangePassword = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateChangePassword', req);

  const { currentPassword, newPassword, confirmNewPassword } = req.body;

  if (!currentPassword) errors.push('currentPassword is required');
  if (!newPassword) errors.push('newPassword is required');
  if (!confirmNewPassword) errors.push('confirmNewPassword is required');

  if (errors.length > 0) {
    logFail('validateChangePassword', errors, req);
    return fail(res, errors);
  }

  if (newPassword.length < 8) errors.push('newPassword must be at least 8 characters');
  if (newPassword.length > 128) errors.push('newPassword is too long');
  if (newPassword !== confirmNewPassword) errors.push('newPassword and confirmNewPassword do not match');
  if (currentPassword === newPassword) errors.push('newPassword must differ from currentPassword');

  if (errors.length > 0) {
    logFail('validateChangePassword', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               AUTH - CHANGE PASSWORD (STAFF)
 ********************************************************************/

export const validateChangeStaffPassword = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateChangeStaffPassword', req);

  const { currentPassword, newPassword } = req.body;

  if (!currentPassword) errors.push('currentPassword is required');
  if (!newPassword) errors.push('newPassword is required');

  if (errors.length > 0) {
    logFail('validateChangeStaffPassword', errors, req);
    return fail(res, errors);
  }

  if (newPassword.length < 6) errors.push('newPassword must be at least 6 characters');
  if (newPassword.length > 128) errors.push('newPassword is too long');
  if (currentPassword === newPassword) errors.push('newPassword must differ from currentPassword');

  if (errors.length > 0) {
    logFail('validateChangeStaffPassword', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               PROFILE - UPDATE PERSONAL INFO
 ********************************************************************/

export const validateUpdatePersonalInfo = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateUpdatePersonalInfo', req);

  const { name, dob, gender, phone, email } = req.body;

  if (!name && !dob && !gender && !phone && !email) {
    return fail(res, ['At least one field is required: name, dob, gender, phone, email']);
  }

  if (name !== undefined) {
    if (hasScriptTags(name) || hasSQLInjection(name)) errors.push('name contains invalid content');
    else if (name.trim().length < 2 || name.trim().length > 100) errors.push('name must be 2–100 characters');
    else req.body.name = sanitize(name);
  }

  if (dob !== undefined) {
    if (!PATTERNS.dob.test(dob)) errors.push('dob must be YYYY-MM-DD format');
  }

  if (gender !== undefined) {
    if (!PATTERNS.gender.test(gender)) errors.push('gender must be male, female, or other');
  }

  if (phone !== undefined) {
    if (!PATTERNS.phone.test(phone)) errors.push('phone must be a valid 10-digit Indian mobile number');
  }

  if (email !== undefined) {
    if (!PATTERNS.email.test(email)) errors.push('email is invalid');
    else req.body.email = sanitize(email).toLowerCase();
  }

  if (errors.length > 0) {
    logFail('validateUpdatePersonalInfo', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               PROFILE - CREATE ADDRESS
 ********************************************************************/

export const validateCreateAddress = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateCreateAddress', req);

  const {
    address_type, house_no, building_name, street_name,
    area, landmark, city, state, pincode, country, is_default,
  } = req.body;

  if (!area || area.trim() === '') errors.push('area is required');
  if (!city || city.trim() === '') errors.push('city is required');
  if (!state || state.trim() === '') errors.push('state is required');
  if (!pincode) errors.push('pincode is required');

  if (errors.length > 0) {
    logFail('validateCreateAddress', errors, req);
    return fail(res, errors);
  }

  if (!PATTERNS.pincode.test(String(pincode))) errors.push('pincode must be exactly 6 digits');

  const stringFields = { address_type, house_no, building_name, street_name, area, landmark, city, state, country };
  for (const [field, val] of Object.entries(stringFields)) {
    if (val !== undefined && val !== null) {
      if (hasScriptTags(String(val)) || hasSQLInjection(String(val))) {
        errors.push(`${field} contains invalid content`);
      } else if (String(val).length > 200) {
        errors.push(`${field} must not exceed 200 characters`);
      } else {
        req.body[field] = sanitize(String(val));
      }
    }
  }

  if (is_default !== undefined && typeof is_default !== 'boolean') {
    errors.push('is_default must be a boolean');
  }

  if (errors.length > 0) {
    logFail('validateCreateAddress', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               PROFILE - UPDATE ADDRESS
 ********************************************************************/

export const validateUpdateAddress = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateUpdateAddress', req);

  const {
    address_type, house_no, building_name, street_name,
    area, landmark, city, state, pincode, country, is_default,
  } = req.body;

  if (pincode !== undefined && !PATTERNS.pincode.test(String(pincode))) {
    errors.push('pincode must be exactly 6 digits');
  }

  const stringFields = { address_type, house_no, building_name, street_name, area, landmark, city, state, country };
  for (const [field, val] of Object.entries(stringFields)) {
    if (val !== undefined && val !== null) {
      if (hasScriptTags(String(val)) || hasSQLInjection(String(val))) {
        errors.push(`${field} contains invalid content`);
      } else if (String(val).length > 200) {
        errors.push(`${field} must not exceed 200 characters`);
      } else {
        req.body[field] = sanitize(String(val));
      }
    }
  }

  if (is_default !== undefined && typeof is_default !== 'boolean') {
    errors.push('is_default must be a boolean');
  }

  if (errors.length > 0) {
    logFail('validateUpdateAddress', errors, req);
    return fail(res, errors);
  }

  next();
};

/********************************************************************
 *               PROFILE - CREATE STAFF ADDRESS
 ********************************************************************/

export const validateCreateStaffAddress = (req, res, next) => {
  // Same rules as admin address — reuse
  return validateCreateAddress(req, res, next);
};

/********************************************************************
 *               PROFILE - UPDATE STAFF ADDRESS
 ********************************************************************/

export const validateUpdateStaffAddress = (req, res, next) => {
  const errors = [];

  if (hasNoSQLInjection(req.body)) return securityFail(res, 'validateUpdateStaffAddress', req);

  const { area, city, state, pincode } = req.body;

  if (!area || area.trim() === '') errors.push('area is required');
  if (!city || city.trim() === '') errors.push('city is required');
  if (!state || state.trim() === '') errors.push('state is required');
  if (!pincode) errors.push('pincode is required');
  else if (!PATTERNS.pincode.test(String(pincode))) errors.push('pincode must be exactly 6 digits');

  if (errors.length > 0) {
    logFail('validateUpdateStaffAddress', errors, req);
    return fail(res, errors);
  }

  // Sanitize all string fields
  const fields = ['house_no', 'building_name', 'street_name', 'area', 'landmark', 'city', 'state', 'country'];
  for (const field of fields) {
    if (req.body[field]) req.body[field] = sanitize(String(req.body[field]));
  }

  next();
};

export default {
  // Register
  validateRegisterNewUser,
  validateVerifyOtp,
  validateResendOtp,
  // Auth
  validateLoginAdmin,
  validateStaffLogin,
  validateChangePassword,
  validateChangeStaffPassword,
  // Profile
  validateUpdatePersonalInfo,
  validateCreateAddress,
  validateUpdateAddress,
  validateCreateStaffAddress,
  validateUpdateStaffAddress,
};