// centralised redis file
// con-initiate-Payment.js
// ===================================================================================================
// PAYMENT INITIATION CONTROLLER - PRODUCTION-READY WITH ZERO DATA LEAKAGE
// ===================================================================================================

import Razorpay from "razorpay";
import mongoose from "mongoose";
import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import Payment from "../models/mod-payment.js";
import { log } from "../utility/winston-log-payment.js";

// Lazy Razorpay initialization
let razorpay;
const getRazorpay = () => {
  if (!razorpay) {
    razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });
  }
  return razorpay;
};

// ===================================================================================================
// SECURITY VALIDATION HELPER
// ===================================================================================================
const validateSecureRequest = (req, orderId, amount, requestId) => {
  const receivedSecret = req.headers['x-internal-secret'];
  const receivedSignature = req.headers['x-signature'];
  const receivedTimestamp = req.headers['x-timestamp'];

  // 1. Check headers presence
  if (!receivedSecret || !receivedSignature || !receivedTimestamp) {
    log.security("SECURITY_MISSING_HEADERS", { 
      requestId,
      hasSecret: !!receivedSecret,
      hasSignature: !!receivedSignature,
      hasTimestamp: !!receivedTimestamp
    });
    return { valid: false, error: "Missing security headers" };
  }

  // 2. Verify secret
  if (receivedSecret !== process.env.INTERNAL_API_SECRET) {
    log.security("SECURITY_INVALID_SECRET", { 
      requestId,
      attemptedSecretPrefix: receivedSecret?.substring(0, 4)
    });
    return { valid: false, error: "Invalid secret" };
  }

  // 3. Verify timestamp (30 second window)
  const now = Date.now();
  const timestamp = parseInt(receivedTimestamp);
  const age = now - timestamp;

  if (isNaN(timestamp) || age > 30000 || age < -5000) {
    log.security("SECURITY_EXPIRED_TIMESTAMP", { 
      requestId,
      timestampAge: age,
      isExpired: age > 30000,
      isFuture: age < -5000
    });
    return { valid: false, error: "Request expired or invalid timestamp" };
  }

  // 4. Verify signature
  const dataToSign = `${receivedTimestamp}:${orderId}:${amount}`;
  const expectedSignature = crypto
    .createHmac('sha256', process.env.INTERNAL_API_SECRET)
    .update(dataToSign)
    .digest('hex');

  if (receivedSignature !== expectedSignature) {
    log.security("SECURITY_INVALID_SIGNATURE", { 
      requestId,
      signatureMatch: false
    });
    return { valid: false, error: "Invalid signature" };
  }

  // ✅ All checks passed
  log.debug("SECURITY_VALIDATED", { requestId });
  return { valid: true };
};

// ===================================================================================================
// RAZORPAY API HELPER WITH TIMEOUT & RETRY
// ===================================================================================================
const createRazorpayOrderWithRetry = async (orderData, orderId, requestId, maxRetries = 2, timeout = 8000) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const apiPromise = getRazorpay().orders.create(orderData);
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('RAZORPAY_TIMEOUT')), timeout)
      );

      const result = await Promise.race([apiPromise, timeoutPromise]);
      
      if (attempt > 1) {
        log.info("RAZORPAY_RETRY_SUCCESS", {
          requestId,
          attempt,
          totalAttempts: maxRetries
        });
      }
      
      return result;

    } catch (err) {
      const isLastAttempt = attempt === maxRetries;
      
      if (err.message === 'RAZORPAY_TIMEOUT') {
        log.error("RAZORPAY_TIMEOUT", {
          requestId,
          attempt,
          timeoutMs: timeout,
          willRetry: !isLastAttempt
        });
        
        if (isLastAttempt) {
          throw new Error('RAZORPAY_TIMEOUT');
        }
      }
      else if (!err.statusCode || err.statusCode >= 500) {
        log.warn("RAZORPAY_RETRY_ATTEMPT", {
          requestId,
          attempt,
          errorType: err.constructor.name,
          statusCode: err.statusCode || 'unknown',
          willRetry: !isLastAttempt
        });
        
        if (isLastAttempt) {
          throw err;
        }
      }
      else {
        log.error("RAZORPAY_CLIENT_ERROR", {
          requestId,
          errorType: err.constructor.name,
          statusCode: err.statusCode,
          canRetry: false
        });
        throw err;
      }

      if (!isLastAttempt) {
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 3000);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
};

// ===================================================================================================
// MAIN CONTROLLER
// ===================================================================================================
export const initPayment = async (req, res) => {
  const startTime = Date.now();
  const requestId = req.requestId || uuidv4();

  try {
    const { userId, amount, currency = "INR", metadata } = req.body;
    const orderId = metadata?.orderId;
    const idempotencyKey = req.headers["idempotency-key"] || `${userId}-${orderId}`;

    log.debug("PAYMENT_REQUEST_RECEIVED", {
      requestId,
      hasUserId: !!userId,
      hasAmount: !!amount,
      hasOrderId: !!orderId,
      currency
    });

    // ============================
    // 🔒 SECURITY VALIDATION (FIRST PRIORITY)
    // ============================
    const securityCheck = validateSecureRequest(req, orderId, amount, requestId);
    if (!securityCheck.valid) {
      return res.status(403).json({ 
        success: false, 
        message: "Unauthorized request"
      });
    }

    // ============================
    // VALIDATION
    // ============================
    
    // Required fields
    if (!userId || !amount || !orderId) {
      log.warn("PAYMENT_VALIDATION_FAILED", {
        requestId,
        missingFields: [
          !userId && 'userId',
          !amount && 'amount',
          !orderId && 'orderId'
        ].filter(Boolean)
      });
      return res.status(400).json({ 
        success: false, 
        message: "Missing required fields"
      });
    }

    // Amount validation
    if (typeof amount !== 'number' || amount <= 0) {
      log.warn("PAYMENT_INVALID_AMOUNT", {
        requestId,
        amountType: typeof amount,
        isPositive: amount > 0
      });
      return res.status(400).json({
        success: false,
        message: "Invalid amount"
      });
    }

    if (amount > 50000) {
      log.warn("PAYMENT_AMOUNT_EXCEEDED", {
        requestId,
        requestedAmount: amount,
        maxLimit: 50000
      });
      return res.status(400).json({
        success: false,
        message: "Amount exceeds maximum limit"
      });
    }

    // Database connection check
    if (mongoose.connection.readyState !== 1) {
      log.error("DB_NOT_CONNECTED", { 
        requestId,
        readyState: mongoose.connection.readyState 
      });
      return res.status(503).json({ 
        success: false, 
        message: "Service temporarily unavailable"
      });
    }

    // ============================
    // IDEMPOTENCY CHECK
    // ============================
    const existing = await Payment.findOne({
      "metadata.orderId": orderId,
      status: { $in: ["created", "pending", "captured"] }
    });

    if (existing) {
      log.info("PAYMENT_IDEMPOTENT_HIT", {
        requestId,
        status: existing.status,
        existingPayment: true
      });
      return res.status(200).json({
        success: true,
        message: "Payment already initiated",
        gateway: "razorpay",
        razorpayOrderId: existing.razorpayOrderId,
        amount: existing.amount,
        currency: existing.currency,
        metadata: {
          orderId: existing.metadata?.orderId,
          label: existing.metadata?.label
        }
      });
    }

    // ============================
    // CREATE RAZORPAY ORDER (with timeout & retry)
    // ============================
    const razorpayOrderData = {
      amount: Math.round(amount * 100),
      currency,
      receipt: orderId,
      notes: {
        orderId,
        branchId: metadata?.branchId || "",
        branchName: metadata?.branchName || "",
        orderServeType: metadata?.orderServeType || "",
        userId: metadata?.userId || userId || "",
        userType: metadata?.userType || "",
        idempotencyKey
      }
    };

    log.debug("RAZORPAY_ORDER_CREATING", {
      requestId,
      amount: razorpayOrderData.amount,
      currency: razorpayOrderData.currency
    });

    const razorpayOrder = await createRazorpayOrderWithRetry(
      razorpayOrderData,
      orderId,
      requestId
    );

    // ============================
    // SAVE PAYMENT RECORD
    // ============================
    await Payment.create({
      userId,
      amount,
      currency,
      orderId,
      gateway: "razorpay",
      razorpayOrderId: razorpayOrder.id,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID,
      status: "created",
      metadata: {
        ...metadata,
        razorpayOrderId: razorpayOrder.id
      }
    });

    const processingTime = Date.now() - startTime;
    
    log.info("PAYMENT_ORDER_CREATED", {
      requestId,
      amount,
      currency,
      status: "created"
    });

    log.performance("PAYMENT_INITIATION", processingTime, { requestId });

    return res.status(200).json({
      success: true,
      gateway: "razorpay",
      razorpayOrderId: razorpayOrder.id,
      amount,
      currency,
      metadata: {
        orderId,
        label: metadata?.label || `Order ${orderId}`
      }
    });

  } catch (err) {
    const processingTime = Date.now() - startTime;

    // ============================
    // TIMEOUT ERROR
    // ============================
    if (err.message === 'RAZORPAY_TIMEOUT') {
      log.error("PAYMENT_TIMEOUT", {
        requestId,
        errorType: 'timeout',
        timeoutMs: 8000
      });
      
      log.performance("PAYMENT_INITIATION_TIMEOUT", processingTime, { requestId });

      return res.status(504).json({
        success: false,
        message: "Payment gateway timeout. Please try again."
      });
    }

    // ============================
    // DUPLICATE KEY ERROR (Race Condition)
    // ============================
    if (err.code === 11000) {
      const orderId = req.body?.metadata?.orderId;
      log.warn("PAYMENT_DUPLICATE_KEY_RACE", { 
        requestId,
        errorCode: err.code 
      });

      try {
        const existing = await Payment.findOne({ 
          "metadata.orderId": orderId 
        });

        if (existing) {
          log.info("PAYMENT_RACE_RESOLVED", { 
            requestId,
            resolved: true 
          });
          return res.status(200).json({
            success: true,
            message: "Payment already initiated",
            gateway: "razorpay",
            razorpayOrderId: existing.razorpayOrderId,
            amount: existing.amount,
            currency: existing.currency
          });
        }
      } catch (dupErr) {
        log.error("PAYMENT_RACE_RECOVERY_FAILED", {
          requestId,
          recoveryFailed: true
        });
      }
    }

    // ============================
    // GENERAL ERROR
    // ============================
    log.error("PAYMENT_INIT_FAILED", {
      requestId,
      errorType: err.constructor.name,
      errorCode: err.code || 'unknown',
      statusCode: err.statusCode || 'unknown',
      hasMessage: !!err.message
    });

    log.performance("PAYMENT_INITIATION_FAILED", processingTime, { 
      requestId,
      errorType: err.constructor.name 
    });

    return res.status(500).json({
      success: false,
      message: "Payment initiation failed. Please try again."
    });
  }
};


// // con-initiate-Payment.js
// // ===================================================================================================
// // PAYMENT INITIATION CONTROLLER - PRODUCTION-READY WITH ZERO DATA LEAKAGE
// // ===================================================================================================

// import Razorpay from "razorpay";
// import mongoose from "mongoose";
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";
// import Payment from "../models/mod-payment.js";
// import { log } from "../utility/winston-log-payment.js";

// // Lazy Razorpay initialization
// let razorpay;
// const getRazorpay = () => {
//   if (!razorpay) {
//     razorpay = new Razorpay({
//       key_id: process.env.RAZORPAY_KEY_ID,
//       key_secret: process.env.RAZORPAY_KEY_SECRET
//     });
//   }
//   return razorpay;
// };

// // ===================================================================================================
// // SECURITY VALIDATION HELPER
// // ===================================================================================================
// const validateSecureRequest = (req, orderId, amount, requestId) => {
//   const receivedSecret = req.headers['x-internal-secret'];
//   const receivedSignature = req.headers['x-signature'];
//   const receivedTimestamp = req.headers['x-timestamp'];

//   // 1. Check headers presence
//   if (!receivedSecret || !receivedSignature || !receivedTimestamp) {
//     log.security("SECURITY_MISSING_HEADERS", { 
//       requestId,
//       hasSecret: !!receivedSecret,
//       hasSignature: !!receivedSignature,
//       hasTimestamp: !!receivedTimestamp
//     });
//     return { valid: false, error: "Missing security headers" };
//   }

//   // 2. Verify secret
//   if (receivedSecret !== process.env.INTERNAL_API_SECRET) {
//     log.security("SECURITY_INVALID_SECRET", { 
//       requestId,
//       attemptedSecretPrefix: receivedSecret?.substring(0, 4)
//     });
//     return { valid: false, error: "Invalid secret" };
//   }

//   // 3. Verify timestamp (30 second window)
//   const now = Date.now();
//   const timestamp = parseInt(receivedTimestamp);
//   const age = now - timestamp;

//   if (isNaN(timestamp) || age > 30000 || age < -5000) {
//     log.security("SECURITY_EXPIRED_TIMESTAMP", { 
//       requestId,
//       timestampAge: age,
//       isExpired: age > 30000,
//       isFuture: age < -5000
//     });
//     return { valid: false, error: "Request expired or invalid timestamp" };
//   }

//   // 4. Verify signature
//   const dataToSign = `${receivedTimestamp}:${orderId}:${amount}`;
//   const expectedSignature = crypto
//     .createHmac('sha256', process.env.INTERNAL_API_SECRET)
//     .update(dataToSign)
//     .digest('hex');

//   if (receivedSignature !== expectedSignature) {
//     log.security("SECURITY_INVALID_SIGNATURE", { 
//       requestId,
//       signatureMatch: false
//     });
//     return { valid: false, error: "Invalid signature" };
//   }

//   // ✅ All checks passed
//   log.debug("SECURITY_VALIDATED", { requestId });
//   return { valid: true };
// };

// // ===================================================================================================
// // RAZORPAY API HELPER WITH TIMEOUT & RETRY
// // ===================================================================================================
// const createRazorpayOrderWithRetry = async (orderData, orderId, requestId, maxRetries = 2, timeout = 8000) => {
//   for (let attempt = 1; attempt <= maxRetries; attempt++) {
//     try {
//       const apiPromise = getRazorpay().orders.create(orderData);
//       const timeoutPromise = new Promise((_, reject) => 
//         setTimeout(() => reject(new Error('RAZORPAY_TIMEOUT')), timeout)
//       );

//       const result = await Promise.race([apiPromise, timeoutPromise]);
      
//       if (attempt > 1) {
//         log.info("RAZORPAY_RETRY_SUCCESS", {
//           requestId,
//           attempt,
//           totalAttempts: maxRetries
//         });
//       }
      
//       return result;

//     } catch (err) {
//       const isLastAttempt = attempt === maxRetries;
      
//       if (err.message === 'RAZORPAY_TIMEOUT') {
//         log.error("RAZORPAY_TIMEOUT", {
//           requestId,
//           attempt,
//           timeoutMs: timeout,
//           willRetry: !isLastAttempt
//         });
        
//         if (isLastAttempt) {
//           throw new Error('RAZORPAY_TIMEOUT');
//         }
//       }
//       else if (!err.statusCode || err.statusCode >= 500) {
//         log.warn("RAZORPAY_RETRY_ATTEMPT", {
//           requestId,
//           attempt,
//           errorType: err.constructor.name,
//           statusCode: err.statusCode || 'unknown',
//           willRetry: !isLastAttempt
//         });
        
//         if (isLastAttempt) {
//           throw err;
//         }
//       }
//       else {
//         log.error("RAZORPAY_CLIENT_ERROR", {
//           requestId,
//           errorType: err.constructor.name,
//           statusCode: err.statusCode,
//           canRetry: false
//         });
//         throw err;
//       }

//       if (!isLastAttempt) {
//         const delay = Math.min(1000 * Math.pow(2, attempt - 1), 3000);
//         await new Promise(resolve => setTimeout(resolve, delay));
//       }
//     }
//   }
// };

// // ===================================================================================================
// // MAIN CONTROLLER
// // ===================================================================================================
// export const initPayment = async (req, res) => {
//   const startTime = Date.now();
//   const requestId = req.requestId || uuidv4();

//   try {
//     const { userId, amount, currency = "INR", metadata } = req.body;
//     const orderId = metadata?.orderId;
//     const idempotencyKey = req.headers["idempotency-key"] || `${userId}-${orderId}`;

//     log.debug("PAYMENT_REQUEST_RECEIVED", {
//       requestId,
//       hasUserId: !!userId,
//       hasAmount: !!amount,
//       hasOrderId: !!orderId,
//       currency
//     });

//     // ============================
//     // 🔒 SECURITY VALIDATION (FIRST PRIORITY)
//     // ============================
//     const securityCheck = validateSecureRequest(req, orderId, amount, requestId);
//     if (!securityCheck.valid) {
//       return res.status(403).json({ 
//         success: false, 
//         message: "Unauthorized request"
//       });
//     }

//     // ============================
//     // VALIDATION
//     // ============================
    
//     // Required fields
//     if (!userId || !amount || !orderId) {
//       log.warn("PAYMENT_VALIDATION_FAILED", {
//         requestId,
//         missingFields: [
//           !userId && 'userId',
//           !amount && 'amount',
//           !orderId && 'orderId'
//         ].filter(Boolean)
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Missing required fields"
//       });
//     }

//     // Amount validation
//     if (typeof amount !== 'number' || amount <= 0) {
//       log.warn("PAYMENT_INVALID_AMOUNT", {
//         requestId,
//         amountType: typeof amount,
//         isPositive: amount > 0
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Invalid amount"
//       });
//     }

//     if (amount > 50000) {
//       log.warn("PAYMENT_AMOUNT_EXCEEDED", {
//         requestId,
//         requestedAmount: amount,
//         maxLimit: 50000
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Amount exceeds maximum limit"
//       });
//     }

//     // Database connection check
//     if (mongoose.connection.readyState !== 1) {
//       log.error("DB_NOT_CONNECTED", { 
//         requestId,
//         readyState: mongoose.connection.readyState 
//       });
//       return res.status(503).json({ 
//         success: false, 
//         message: "Service temporarily unavailable"
//       });
//     }

//     // ============================
//     // IDEMPOTENCY CHECK
//     // ============================
//     const existing = await Payment.findOne({
//       "metadata.orderId": orderId,
//       status: { $in: ["created", "pending", "captured"] }
//     });

//     if (existing) {
//       log.info("PAYMENT_IDEMPOTENT_HIT", {
//         requestId,
//         status: existing.status,
//         existingPayment: true
//       });
//       return res.status(200).json({
//         success: true,
//         message: "Payment already initiated",
//         gateway: "razorpay",
//         razorpayOrderId: existing.razorpayOrderId,
//         amount: existing.amount,
//         currency: existing.currency,
//         metadata: {
//           orderId: existing.metadata?.orderId,
//           label: existing.metadata?.label
//         }
//       });
//     }

//     // ============================
//     // CREATE RAZORPAY ORDER (with timeout & retry)
//     // ============================
//     const razorpayOrderData = {
//       amount: Math.round(amount * 100),
//       currency,
//       receipt: orderId,
//       notes: {
//         orderId,
//         branchId: metadata?.branchId || "",
//         branchName: metadata?.branchName || "",
//         orderServeType: metadata?.orderServeType || "",
//         userId: metadata?.userId || userId || "",
//         userType: metadata?.userType || "",
//         idempotencyKey
//       }
//     };

//     log.debug("RAZORPAY_ORDER_CREATING", {
//       requestId,
//       amount: razorpayOrderData.amount,
//       currency: razorpayOrderData.currency
//     });

//     const razorpayOrder = await createRazorpayOrderWithRetry(
//       razorpayOrderData,
//       orderId,
//       requestId
//     );

//     // ============================
//     // SAVE PAYMENT RECORD
//     // ============================
//     await Payment.create({
//       userId,
//       amount,
//       currency,
//       orderId,
//       gateway: "razorpay",
//       razorpayOrderId: razorpayOrder.id,
//       razorpayKeyId: process.env.RAZORPAY_KEY_ID,
//       status: "created",
//       metadata: {
//         ...metadata,
//         razorpayOrderId: razorpayOrder.id
//       }
//     });

//     const processingTime = Date.now() - startTime;
    
//     log.info("PAYMENT_ORDER_CREATED", {
//       requestId,
//       amount,
//       currency,
//       status: "created"
//     });

//     log.performance("PAYMENT_INITIATION", processingTime, { requestId });

//     return res.status(200).json({
//       success: true,
//       gateway: "razorpay",
//       razorpayOrderId: razorpayOrder.id,
//       amount,
//       currency,
//       metadata: {
//         orderId,
//         label: metadata?.label || `Order ${orderId}`
//       }
//     });

//   } catch (err) {
//     const processingTime = Date.now() - startTime;

//     // ============================
//     // TIMEOUT ERROR
//     // ============================
//     if (err.message === 'RAZORPAY_TIMEOUT') {
//       log.error("PAYMENT_TIMEOUT", {
//         requestId,
//         errorType: 'timeout',
//         timeoutMs: 8000
//       });
      
//       log.performance("PAYMENT_INITIATION_TIMEOUT", processingTime, { requestId });

//       return res.status(504).json({
//         success: false,
//         message: "Payment gateway timeout. Please try again."
//       });
//     }

//     // ============================
//     // DUPLICATE KEY ERROR (Race Condition)
//     // ============================
//     if (err.code === 11000) {
//       const orderId = req.body?.metadata?.orderId;
//       log.warn("PAYMENT_DUPLICATE_KEY_RACE", { 
//         requestId,
//         errorCode: err.code 
//       });

//       try {
//         const existing = await Payment.findOne({ 
//           "metadata.orderId": orderId 
//         });

//         if (existing) {
//           log.info("PAYMENT_RACE_RESOLVED", { 
//             requestId,
//             resolved: true 
//           });
//           return res.status(200).json({
//             success: true,
//             message: "Payment already initiated",
//             gateway: "razorpay",
//             razorpayOrderId: existing.razorpayOrderId,
//             amount: existing.amount,
//             currency: existing.currency
//           });
//         }
//       } catch (dupErr) {
//         log.error("PAYMENT_RACE_RECOVERY_FAILED", {
//           requestId,
//           recoveryFailed: true
//         });
//       }
//     }

//     // ============================
//     // GENERAL ERROR
//     // ============================
//     log.error("PAYMENT_INIT_FAILED", {
//       requestId,
//       errorType: err.constructor.name,
//       errorCode: err.code || 'unknown',
//       statusCode: err.statusCode || 'unknown',
//       hasMessage: !!err.message
//     });

//     log.performance("PAYMENT_INITIATION_FAILED", processingTime, { 
//       requestId,
//       errorType: err.constructor.name 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Payment initiation failed. Please try again."
//     });
//   }
// };








// // ===================================================================================================
// // PAYMENT INITIATION CONTROLLER - PRODUCTION-READY WITH ZERO DATA LEAKAGE
// // ===================================================================================================

// import Razorpay from "razorpay";
// import mongoose from "mongoose";
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";
// import Payment from "../models/mod-payment.js";
// import { log } from "../utility/winston-log-payment.js";

// // Lazy Razorpay initialization
// let razorpay;
// const getRazorpay = () => {
//   if (!razorpay) {
//     razorpay = new Razorpay({
//       key_id: process.env.RAZORPAY_KEY_ID,
//       key_secret: process.env.RAZORPAY_KEY_SECRET
//     });
//   }
//   return razorpay;
// };

// // ===================================================================================================
// // SECURITY VALIDATION HELPER
// // ===================================================================================================
// const validateSecureRequest = (req, orderId, amount, requestId) => {
//   const receivedSecret = req.headers['x-internal-secret'];
//   const receivedSignature = req.headers['x-signature'];
//   const receivedTimestamp = req.headers['x-timestamp'];

//   // 1. Check headers presence
//   if (!receivedSecret || !receivedSignature || !receivedTimestamp) {
//     log.security("SECURITY_MISSING_HEADERS", { 
//       requestId,
//       hasSecret: !!receivedSecret,
//       hasSignature: !!receivedSignature,
//       hasTimestamp: !!receivedTimestamp
//     });
//     return { valid: false, error: "Missing security headers" };
//   }

//   // 2. Verify secret
//   if (receivedSecret !== process.env.INTERNAL_API_SECRET) {
//     log.security("SECURITY_INVALID_SECRET", { 
//       requestId,
//       attemptedSecretPrefix: receivedSecret?.substring(0, 4)
//     });
//     return { valid: false, error: "Invalid secret" };
//   }

//   // 3. Verify timestamp (30 second window)
//   const now = Date.now();
//   const timestamp = parseInt(receivedTimestamp);
//   const age = now - timestamp;

//   if (isNaN(timestamp) || age > 30000 || age < -5000) {
//     log.security("SECURITY_EXPIRED_TIMESTAMP", { 
//       requestId,
//       timestampAge: age,
//       isExpired: age > 30000,
//       isFuture: age < -5000
//     });
//     return { valid: false, error: "Request expired or invalid timestamp" };
//   }

//   // 4. Verify signature
//   const dataToSign = `${receivedTimestamp}:${orderId}:${amount}`;
//   const expectedSignature = crypto
//     .createHmac('sha256', process.env.INTERNAL_API_SECRET)
//     .update(dataToSign)
//     .digest('hex');

//   if (receivedSignature !== expectedSignature) {
//     log.security("SECURITY_INVALID_SIGNATURE", { 
//       requestId,
//       signatureMatch: false
//     });
//     return { valid: false, error: "Invalid signature" };
//   }

//   // ✅ All checks passed
//   log.debug("SECURITY_VALIDATED", { requestId });
//   return { valid: true };
// };

// // ===================================================================================================
// // RAZORPAY API HELPER WITH TIMEOUT & RETRY
// // ===================================================================================================
// const createRazorpayOrderWithRetry = async (orderData, orderId, requestId, maxRetries = 2, timeout = 8000) => {
//   for (let attempt = 1; attempt <= maxRetries; attempt++) {
//     try {
//       const apiPromise = getRazorpay().orders.create(orderData);
//       const timeoutPromise = new Promise((_, reject) => 
//         setTimeout(() => reject(new Error('RAZORPAY_TIMEOUT')), timeout)
//       );

//       const result = await Promise.race([apiPromise, timeoutPromise]);
      
//       if (attempt > 1) {
//         log.info("RAZORPAY_RETRY_SUCCESS", {
//           requestId,
//           attempt,
//           totalAttempts: maxRetries
//         });
//       }
      
//       return result;

//     } catch (err) {
//       const isLastAttempt = attempt === maxRetries;
      
//       if (err.message === 'RAZORPAY_TIMEOUT') {
//         log.error("RAZORPAY_TIMEOUT", {
//           requestId,
//           attempt,
//           timeoutMs: timeout,
//           willRetry: !isLastAttempt
//         });
        
//         if (isLastAttempt) {
//           throw new Error('RAZORPAY_TIMEOUT');
//         }
//       }
//       else if (!err.statusCode || err.statusCode >= 500) {
//         log.warn("RAZORPAY_RETRY_ATTEMPT", {
//           requestId,
//           attempt,
//           errorType: err.constructor.name,
//           statusCode: err.statusCode || 'unknown',
//           willRetry: !isLastAttempt
//         });
        
//         if (isLastAttempt) {
//           throw err;
//         }
//       }
//       else {
//         log.error("RAZORPAY_CLIENT_ERROR", {
//           requestId,
//           errorType: err.constructor.name,
//           statusCode: err.statusCode,
//           canRetry: false
//         });
//         throw err;
//       }

//       if (!isLastAttempt) {
//         const delay = Math.min(1000 * Math.pow(2, attempt - 1), 3000);
//         await new Promise(resolve => setTimeout(resolve, delay));
//       }
//     }
//   }
// };

// // ===================================================================================================
// // MAIN CONTROLLER
// // ===================================================================================================
// export const initPayment = async (req, res) => {
//   const startTime = Date.now();
//   const requestId = req.headers['x-request-id'] || uuidv4(); // Track request across services
  
//   // Add requestId to all logs in this request
//   const contextLog = {
//     info: (event, data) => log.info(event, { ...data, requestId }),
//     warn: (event, data) => log.warn(event, { ...data, requestId }),
//     error: (event, data) => log.error(event, { ...data, requestId }),
//     debug: (event, data) => log.debug(event, { ...data, requestId })
//   };

//   try {
//     const { userId, amount, currency = "INR", metadata } = req.body;
//     const orderId = metadata?.orderId;
//     const idempotencyKey = req.headers["idempotency-key"] || `${userId}-${orderId}`;

//     contextLog.debug("PAYMENT_REQUEST_RECEIVED", {
//       hasUserId: !!userId,
//       hasAmount: !!amount,
//       hasOrderId: !!orderId,
//       currency
//     });

//     // ============================
//     // 🔒 SECURITY VALIDATION (FIRST PRIORITY)
//     // ============================
//     const securityCheck = validateSecureRequest(req, orderId, amount, requestId);
//     if (!securityCheck.valid) {
//       return res.status(403).json({ 
//         success: false, 
//         message: "Unauthorized request"  // Generic message, details in logs only
//       });
//     }

//     // ============================
//     // VALIDATION
//     // ============================
    
//     // Required fields
//     if (!userId || !amount || !orderId) {
//       contextLog.warn("PAYMENT_VALIDATION_FAILED", {
//         missingFields: [
//           !userId && 'userId',
//           !amount && 'amount',
//           !orderId && 'orderId'
//         ].filter(Boolean)
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Missing required fields"
//       });
//     }

//     // Amount validation
//     if (typeof amount !== 'number' || amount <= 0) {
//       contextLog.warn("PAYMENT_INVALID_AMOUNT", {
//         amountType: typeof amount,
//         isPositive: amount > 0
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Invalid amount"
//       });
//     }

//     if (amount > 50000) {
//       contextLog.warn("PAYMENT_AMOUNT_EXCEEDED", {
//         requestedAmount: amount,
//         maxLimit: 50000
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Amount exceeds maximum limit"
//       });
//     }

//     // Database connection check
//     if (mongoose.connection.readyState !== 1) {
//       contextLog.error("DB_NOT_CONNECTED", { 
//         readyState: mongoose.connection.readyState 
//       });
//       return res.status(503).json({ 
//         success: false, 
//         message: "Service temporarily unavailable"
//       });
//     }

//     // ============================
//     // IDEMPOTENCY CHECK
//     // ============================
//     const existing = await Payment.findOne({
//       "metadata.orderId": orderId,
//       status: { $in: ["created", "pending", "captured"] }
//     });

//     if (existing) {
//       contextLog.info("PAYMENT_IDEMPOTENT_HIT", {
//         status: existing.status,
//         existingPayment: true
//       });
//       return res.status(200).json({
//         success: true,
//         message: "Payment already initiated",
//         gateway: "razorpay",
//         razorpayOrderId: existing.razorpayOrderId,
//         amount: existing.amount,
//         currency: existing.currency,
//         metadata: {
//           orderId: existing.metadata?.orderId,
//           label: existing.metadata?.label
//         }
//       });
//     }

//     // ============================
//     // CREATE RAZORPAY ORDER (with timeout & retry)
//     // ============================
//     const razorpayOrderData = {
//       amount: Math.round(amount * 100),
//       currency,
//       receipt: orderId,
//       notes: {
//         orderId,
//         branchId: metadata?.branchId || "",
//         branchName: metadata?.branchName || "",
//         orderServeType: metadata?.orderServeType || "",
//         userId: metadata?.userId || userId || "",
//         userType: metadata?.userType || "",
//         idempotencyKey
//       }
//     };

//     contextLog.debug("RAZORPAY_ORDER_CREATING", {
//       amount: razorpayOrderData.amount,
//       currency: razorpayOrderData.currency
//     });

//     const razorpayOrder = await createRazorpayOrderWithRetry(
//       razorpayOrderData,
//       orderId,
//       requestId
//     );

//     // ============================
//     // SAVE PAYMENT RECORD
//     // ============================
//     await Payment.create({
//       userId,
//       amount,
//       currency,
//       orderId,
//       gateway: "razorpay",
//       razorpayOrderId: razorpayOrder.id,
//       razorpayKeyId: process.env.RAZORPAY_KEY_ID,
//       status: "created",
//       metadata: {
//         ...metadata,
//         razorpayOrderId: razorpayOrder.id
//       }
//     });

//     const processingTime = Date.now() - startTime;
    
//     contextLog.info("PAYMENT_ORDER_CREATED", {
//       amount,
//       currency,
//       status: "created"
//     });

//     log.performance("PAYMENT_INITIATION", processingTime, { requestId });

//     return res.status(200).json({
//       success: true,
//       gateway: "razorpay",
//       razorpayOrderId: razorpayOrder.id,
//       amount,
//       currency,
//       metadata: {
//         orderId,
//         label: metadata?.label || `Order ${orderId}`
//       }
//     });

//   } catch (err) {
//     const processingTime = Date.now() - startTime;

//     // ============================
//     // TIMEOUT ERROR
//     // ============================
//     if (err.message === 'RAZORPAY_TIMEOUT') {
//       contextLog.error("PAYMENT_TIMEOUT", {
//         errorType: 'timeout',
//         timeoutMs: 8000
//       });
      
//       log.performance("PAYMENT_INITIATION_TIMEOUT", processingTime, { requestId });

//       return res.status(504).json({
//         success: false,
//         message: "Payment gateway timeout. Please try again."
//       });
//     }

//     // ============================
//     // DUPLICATE KEY ERROR (Race Condition)
//     // ============================
//     if (err.code === 11000) {
//       const orderId = req.body?.metadata?.orderId;
//       contextLog.warn("PAYMENT_DUPLICATE_KEY_RACE", { 
//         errorCode: err.code 
//       });

//       try {
//         const existing = await Payment.findOne({ 
//           "metadata.orderId": orderId 
//         });

//         if (existing) {
//           contextLog.info("PAYMENT_RACE_RESOLVED", { 
//             resolved: true 
//           });
//           return res.status(200).json({
//             success: true,
//             message: "Payment already initiated",
//             gateway: "razorpay",
//             razorpayOrderId: existing.razorpayOrderId,
//             amount: existing.amount,
//             currency: existing.currency
//           });
//         }
//       } catch (dupErr) {
//         contextLog.error("PAYMENT_RACE_RECOVERY_FAILED", {
//           recoveryFailed: true
//         });
//       }
//     }

//     // ============================
//     // GENERAL ERROR
//     // ============================
//     contextLog.error("PAYMENT_INIT_FAILED", {
//       errorType: err.constructor.name,
//       errorCode: err.code || 'unknown',
//       statusCode: err.statusCode || 'unknown',
//       hasMessage: !!err.message
//     });

//     log.performance("PAYMENT_INITIATION_FAILED", processingTime, { 
//       requestId,
//       errorType: err.constructor.name 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Payment initiation failed. Please try again."
//     });
//   }
// };
