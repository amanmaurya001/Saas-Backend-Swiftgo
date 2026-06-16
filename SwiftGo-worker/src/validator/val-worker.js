// ===================================================================================================
// INPUT VALIDATOR UTILITY - Production Ready
// ===================================================================================================

import Joi from "joi";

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
  amountPaid: Joi.number().allow(null).optional(), // ADD THIS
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
   serveType: Joi.string().optional(),        // ✅ ADD
  branchName: Joi.string().optional(),  
  userId: Joi.string().optional(),
  billUrl: Joi.string().uri().optional(),
  email: Joi.string().email().optional(),
  phone: Joi.string().optional(),
  metadata: Joi.object().optional(),
});

// Order Completion Schema
export const orderCompletionSchema = Joi.object({
  orderId: Joi.string().required(),
  
  serveNo: Joi.string().optional(),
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
  mainOrderSchema,
  savedpendingorderSchema,
  pendingToConfirmSchema,
  billGenerationSchema,
  billNotificationSchema,
  orderCompletionSchema,
  validateJobData,
  checkJobDataSize,
  sanitizeJobData,
  generateJobId,
};




// // ===================================================================================================
// // INPUT VALIDATOR UTILITY - Production Ready
// // ===================================================================================================

// import Joi from "joi";

// // ===================================
// // VALIDATION SCHEMAS
// // ===================================

// // Main Order Schema
// // Main Order Schema
// export const mainOrderSchema = Joi.object({
//   orderId: Joi.string().required(),
//   userId: Joi.string().required(),
//   userType: Joi.string().required(),
//   orderServeType: Joi.string().required(),
//   paymentMethod: Joi.string().required(),
//   branchId: Joi.string().required(),
//   tableNumber: Joi.string().allow(null).optional(),
//   notificationMethod: Joi.string().optional(),
//   customerPhone: Joi.string().allow(null).optional(),
//   reqId: Joi.string().required(),
//   signature: Joi.string().required(), // ADD THIS
//   metadata: Joi.object().optional(),
// });

// // Saved Pending Order Schema
// export const savedpendingorderSchema = Joi.object({
//   orderId: Joi.string().required(),
//   userId: Joi.string().required(),
//   amount: Joi.number().positive().required(),
//   paymentMethod: Joi.string().required(),
//   metadata: Joi.object().optional(),
// });

// // Pending to Confirm Schema
// export const pendingToConfirmSchema = Joi.object({
//   pendingOrderId: Joi.string().required(),
//   transactionId: Joi.string().required(),
//   // razorpayPaymentId: Joi.string().required(),
//   // amount: Joi.number().positive().required(),
//   secretKey: Joi.string().required(),  // ✅ Add this
//   metadata: Joi.object().optional(),
// });

// // Bill Generation Schema
// export const billGenerationSchema = Joi.object({
//   orderId: Joi.string().required(),
//   userId: Joi.string().optional(),
//   metadata: Joi.object().optional(),
// });

// // Bill Notification Schema
// export const billNotificationSchema = Joi.object({
//   orderId: Joi.string().required(),
//   billId: Joi.string().required(),
//   customerPhone: Joi.string().required(),
//    serveType: Joi.string().optional(),        // ✅ ADD
//   branchName: Joi.string().optional(),  
//   userId: Joi.string().optional(),
//   billUrl: Joi.string().uri().optional(),
//   email: Joi.string().email().optional(),
//   phone: Joi.string().optional(),
//   metadata: Joi.object().optional(),
// });

// // ===================================
// // VALIDATOR FUNCTIONS
// // ===================================

// /**
//  * Validate job data against schema
//  * @param {Object} data - Data to validate
//  * @param {Joi.Schema} schema - Joi schema
//  * @returns {Object} - { isValid, error, value }
//  */
// export function validateJobData(data, schema) {
//   const { error, value } = schema.validate(data, {
//     abortEarly: false,
//     stripUnknown: true,
//   });

//   if (error) {
//     const errorMessages = error.details.map((detail) => detail.message);
//     return {
//       isValid: false,
//       error: errorMessages.join(", "),
//       value: null,
//     };
//   }

//   return {
//     isValid: true,
//     error: null,
//     value,
//   };
// }

// /**
//  * Check job data size
//  * @param {Object} data - Job data
//  * @param {Number} maxSizeKB - Maximum size in KB (default 100KB)
//  * @returns {Boolean}
//  */
// export function checkJobDataSize(data, maxSizeKB = 100) {
//   const dataSize = Buffer.byteLength(JSON.stringify(data), "utf8");
//   const maxSize = maxSizeKB * 1024;

//   if (dataSize > maxSize) {
//     throw new Error(
//       `Job data size (${(dataSize / 1024).toFixed(2)}KB) exceeds maximum allowed size (${maxSizeKB}KB)`
//     );
//   }

//   return true;
// }

// /**
//  * Sanitize job data
//  * @param {Object} data - Data to sanitize
//  * @returns {Object} - Sanitized data
//  */
// export function sanitizeJobData(data) {
//   // Remove sensitive fields if any
//   const sanitized = { ...data };
  
//   // Remove common sensitive fields
//   delete sanitized.password;
//   delete sanitized.token;
//   delete sanitized.apiKey;
//   delete sanitized.secret;

//   return sanitized;
// }

// /**
//  * Generate unique job ID
//  * @param {String} prefix - Prefix for job ID
//  * @returns {String}
//  */
// export function generateJobId(prefix = "job") {
//   return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
// }

// export default {
//   mainOrderSchema,
//   savedpendingorderSchema,
//   pendingToConfirmSchema,
//   billGenerationSchema,
//   billNotificationSchema,
//   validateJobData,
//   checkJobDataSize,
//   sanitizeJobData,
//   generateJobId,
// };



