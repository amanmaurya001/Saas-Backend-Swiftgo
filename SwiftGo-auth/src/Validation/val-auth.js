// ===================================================================================================
// AUTHENTICATION VALIDATION MIDDLEWARE
// ===================================================================================================
// Comprehensive input validation and sanitization for authentication endpoints
// - Username/password validation with pattern matching
// - SQL injection prevention through sanitization
// - XSS attack prevention
// - Password strength validation
// - Field-level validation for all auth operations
// ===================================================================================================

import logger from "../utility/winston-log-auth.js";

// ===================================================================================================
// SANITIZATION UTILITIES
// ===================================================================================================

/**
 * Sanitize string input - removes dangerous characters and trims whitespace
 * Prevents XSS and SQL injection attempts
 */
export const sanitizeString = (input) => {
  if (typeof input !== 'string') return '';
  return input
    .trim()
    .replace(/[<>\"'`]/g, '') // Remove potential XSS characters
    .replace(/[\x00-\x1F\x7F]/g, '') // Remove control characters
    .replace(/[;()=]/g, ''); // Remove SQL injection characters
};

/**
 * Sanitize integer input
 */
export const sanitizeInteger = (input) => {
  const parsed = parseInt(input, 10);
  return isNaN(parsed) ? null : parsed;
};

/**
 * Deep sanitize object - recursively sanitize all string values
 */
export const sanitizeObject = (obj) => {
  if (typeof obj !== 'object' || obj === null) return obj;
  
  const sanitized = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      sanitized[key] = sanitizeString(value);
    } else if (typeof value === 'object') {
      sanitized[key] = sanitizeObject(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
};

// ===================================================================================================
// VALIDATION FUNCTIONS
// ===================================================================================================

/**
 * Validate username format
 * Rules: 3-50 characters, alphanumeric with ._- allowed
 */
export const validateUsername = (username) => {
  if (!username || typeof username !== 'string') {
    return { valid: false, error: 'Username is required' };
  }

  const sanitized = sanitizeString(username);
  
  if (sanitized.length < 3) {
    return { valid: false, error: 'Username must be at least 3 characters' };
  }
  
  if (sanitized.length > 50) {
    return { valid: false, error: 'Username must not exceed 50 characters' };
  }

  // Only allow alphanumeric, underscore, hyphen, dot
  const usernameRegex = /^[a-zA-Z0-9._-]+$/;
  if (!usernameRegex.test(sanitized)) {
    return { valid: false, error: 'Username contains invalid characters' };
  }

  return { valid: true, sanitized };
};

/**
 * Validate password strength (for new password creation)
 * Rules: 8-128 characters, must contain uppercase, lowercase, and number
 */
export const validatePasswordStrength = (password, fieldName = 'Password') => {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: `${fieldName} is required` };
  }

  if (password.length < 8) {
    return { valid: false, error: `${fieldName} must be at least 8 characters` };
  }

  if (password.length > 128) {
    return { valid: false, error: `${fieldName} must not exceed 128 characters` };
  }

  // Check for at least one uppercase, one lowercase, one number
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);

  if (!hasUpperCase) {
    return { valid: false, error: `${fieldName} must contain at least one uppercase letter` };
  }
  
  if (!hasLowerCase) {
    return { valid: false, error: `${fieldName} must contain at least one lowercase letter` };
  }
  
  if (!hasNumber) {
    return { valid: false, error: `${fieldName} must contain at least one number` };
  }

  // Optional: Enforce special character
  // if (!hasSpecial) {
  //   return { valid: false, error: `${fieldName} must contain at least one special character` };
  // }

  // Check for common weak passwords
  const weakPasswords = ['password', '12345678', 'qwerty123', 'admin123', 'password123'];
  if (weakPasswords.some(weak => password.toLowerCase().includes(weak))) {
    return { valid: false, error: `${fieldName} is too common or weak` };
  }

  return { valid: true };
};

/**
 * Validate password for login (less strict, just basic checks)
 */
export const validateLoginPassword = (password) => {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'Password is required' };
  }

  if (password.length < 1 || password.length > 128) {
    return { valid: false, error: 'Invalid password format' };
  }

  return { valid: true };
};

/**
 * Validate email format (optional, for future use)
 */
export const validateEmail = (email) => {
  if (!email || typeof email !== 'string') {
    return { valid: false, error: 'Email is required' };
  }

  const sanitized = sanitizeString(email).toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  
  if (!emailRegex.test(sanitized)) {
    return { valid: false, error: 'Invalid email format' };
  }

  if (sanitized.length > 100) {
    return { valid: false, error: 'Email must not exceed 100 characters' };
  }

  return { valid: true, sanitized };
};

// ===================================================================================================
// MIDDLEWARE VALIDATORS
// ===================================================================================================

/**
 * Validate admin/staff login request
 */
export const validateLoginRequest = (req, res, next) => {
  const { username, password } = req.body;

  try {
    // Validate username
    const usernameValidation = validateUsername(username);
    if (!usernameValidation.valid) {
      logger.warn("Login validation failed - invalid username", {
        error: usernameValidation.error,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: usernameValidation.error });
    }

    // Validate password
    const passwordValidation = validateLoginPassword(password);
    if (!passwordValidation.valid) {
      logger.warn("Login validation failed - invalid password", {
        error: passwordValidation.error,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: passwordValidation.error });
    }

    // Attach sanitized values to request
    req.validatedData = {
      username: usernameValidation.sanitized,
      password: password // Password not sanitized to preserve original
    };

    next();
  } catch (err) {
    logger.error("Login validation error", {
      errorMessage: err.message,
      errorStack: err.stack,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    return res.status(500).json({ error: "Validation failed" });
  }
};

/**
 * Validate password change request
 */
export const validatePasswordChange = (req, res, next) => {
  const { currentPassword, newPassword, confirmNewPassword } = req.body;

  try {
    // Check if all fields are present
    if (!currentPassword || !newPassword || !confirmNewPassword) {
      logger.warn("Password change validation failed - missing fields", {
        hasCurrentPassword: !!currentPassword,
        hasNewPassword: !!newPassword,
        hasConfirmPassword: !!confirmNewPassword,
        customerId: req.admin?.customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "All password fields are required" });
    }

    // Validate current password format
    const currentPasswordValidation = validateLoginPassword(currentPassword);
    if (!currentPasswordValidation.valid) {
      logger.warn("Password change validation failed - invalid current password format", {
        error: currentPasswordValidation.error,
        customerId: req.admin?.customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "Invalid current password format" });
    }

    // Validate new password strength
    const newPasswordValidation = validatePasswordStrength(newPassword, "New password");
    if (!newPasswordValidation.valid) {
      logger.warn("Password change validation failed - weak new password", {
        error: newPasswordValidation.error,
        customerId: req.admin?.customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: newPasswordValidation.error });
    }

    // Check if passwords match
    if (newPassword !== confirmNewPassword) {
      logger.warn("Password change validation failed - passwords do not match", {
        customerId: req.admin?.customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "New password and confirmation do not match" });
    }

    // Check if new password is same as current
    if (currentPassword === newPassword) {
      logger.warn("Password change validation failed - new password same as current", {
        customerId: req.admin?.customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "New password must be different from current password" });
    }

    // Attach validated data
    req.validatedData = {
      currentPassword,
      newPassword
    };

    next();
  } catch (err) {
    logger.error("Password change validation error", {
      errorMessage: err.message,
      errorStack: err.stack,
      customerId: req.admin?.customer_id,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    return res.status(500).json({ error: "Validation failed" });
  }
};

/**
 * General request sanitizer - sanitizes all string inputs in req.body
 */
export const sanitizeRequestBody = (req, res, next) => {
  try {
    if (req.body && typeof req.body === 'object') {
      // Don't sanitize password fields to preserve original input
      const passwordFields = ['password', 'currentPassword', 'newPassword', 'confirmNewPassword'];
      
      for (const [key, value] of Object.entries(req.body)) {
        if (typeof value === 'string' && !passwordFields.includes(key)) {
          req.body[key] = sanitizeString(value);
        }
      }
    }
    next();
  } catch (err) {
    logger.error("Request sanitization error", {
      errorMessage: err.message,
      errorStack: err.stack,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    next(); // Continue even if sanitization fails
  }
};

/**
 * Validate request size to prevent DOS attacks
 */
export const validateRequestSize = (req, res, next) => {
  const contentLength = req.headers['content-length'];
  const MAX_SIZE = 1024 * 100; // 100KB

  if (contentLength && parseInt(contentLength) > MAX_SIZE) {
    logger.warn("Request rejected - payload too large", {
      contentLength,
      maxSize: MAX_SIZE,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    return res.status(413).json({ error: "Request payload too large" });
  }

  next();
};