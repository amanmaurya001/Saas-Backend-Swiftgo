// ===================================================================================================
// INPUT VALIDATOR UTILITY - Production Ready
// ===================================================================================================

import Joi from "joi";

// ===================================
// VALIDATION SCHEMAS
// ===================================

// Pending Payment Schema
export const pendingPaymentSchema = Joi.object({
  orderId: Joi.string().required(),
  userId: Joi.string().required(),
  amount: Joi.number().positive().required(),
  paymentMethod: Joi.string().required(),
  metadata: Joi.object().optional(),
});

// Pending to Confirm Schema - Simplified (only essential fields)
export const pendingToConfirmSchema = Joi.object({
  pendingOrderId: Joi.string().required(),
  transactionId: Joi.string().required(),
  // razorpayPaymentId: Joi.string().required(),
  // amount: Joi.number().positive().required(),
  secretKey: Joi.string().required(),  // ✅ Add this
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
  pendingPaymentSchema,
  pendingToConfirmSchema,
  validateJobData,
  checkJobDataSize,
  sanitizeJobData,
  generateJobId,
};