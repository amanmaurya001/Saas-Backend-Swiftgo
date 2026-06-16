// con-verify-webhook.js
// ===================================================================================================
// RAZORPAY WEBHOOK VERIFICATION CONTROLLER - PRODUCTION-READY WITH ZERO DATA LEAKAGE
// ===================================================================================================

import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import PendingOrder from "../models/mod-pending-orders.js";
import Payment from "../models/mod-payment.js";
import { addPendingToConfirmJob } from "../queue/pending-to-confirm-queue.js";
import { log } from "../utility/winston-log-payment.js";
import getRedisClient from "../config/redis.js";

const redis = getRedisClient();

// ===================================================================================================
// SIGNATURE VERIFICATION HELPER
// ===================================================================================================
function verifyRazorpaySignature(payload, signature, secret) {
  try {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(JSON.stringify(payload))
      .digest("hex");
    return expected === signature;
  } catch (err) {
    log.error("SIGNATURE_VERIFICATION_ERROR", {
      errorType: err.constructor.name
    });
    return false;
  }
}

// ===================================================================================================
// CART UNLOCK HELPER
// ===================================================================================================
async function unlockCart(userId, webhookId) {
  if (!userId) {
    log.warn("CART_UNLOCK_SKIPPED", { 
      webhookId,
      reason: "No userId provided" 
    });
    return false;
  }

  const cartLockKey = `cart:lock:${userId}`;
  
  try {
    const deleted = await redis.del(cartLockKey);
    
    if (deleted) {
      log.info("CART_UNLOCKED", { 
        webhookId,
        userId,
        unlocked: true 
      });
      return true;
    } else {
      log.warn("CART_UNLOCK_NOT_FOUND", { 
        webhookId,
        userId,
        lockExists: false 
      });
      return false;
    }
  } catch (err) {
    log.error("CART_UNLOCK_FAILED", {
      webhookId,
      userId,
      errorType: err.constructor.name
    });
    return false;
  }
}

// ===================================================================================================
// WEBHOOK HANDLER
// ===================================================================================================
export const verifyWebhook = async (req, res) => {
  const startTime = Date.now();
  const webhookId = req.webhookId || uuidv4();
  const signature = req.headers["x-razorpay-signature"];
  const payload = req.body;

  try {
    log.debug("WEBHOOK_RECEIVED", {
      webhookId,
      hasSignature: !!signature,
      eventType: payload?.event
    });

    // ============================
    // 1️⃣ SIGNATURE VERIFICATION
    // ============================
    if (!signature) {
      log.security("WEBHOOK_MISSING_SIGNATURE", { webhookId });
      return res.status(400).json({ error: "Missing signature" });
    }

    if (!verifyRazorpaySignature(payload, signature, process.env.RAZORPAY_WEBHOOK_SECRET)) {
      log.security("WEBHOOK_SIGNATURE_FAILED", { 
        webhookId,
        signatureValid: false
      });
      return res.status(400).json({ error: "Invalid signature" });
    }

    log.debug("WEBHOOK_SIGNATURE_VERIFIED", { webhookId, verified: true });

    const event = payload.event;

    // ============================
    // 2️⃣ CHECK EVENT TYPE
    // ============================
    if (event !== "payment.captured") {
      log.info("WEBHOOK_EVENT_IGNORED", { 
        webhookId,
        event,
        reason: "Not a payment.captured event"
      });
      return res.json({ received: true });
    }

    const payment = payload.payload?.payment?.entity;

    if (!payment) {
      log.error("WEBHOOK_MISSING_PAYMENT_DATA", {
        webhookId,
        hasPayload: !!payload.payload,
        hasEntity: !!payload.payload?.payment
      });
      return res.json({ received: true });
    }

    const razorpayPaymentId = payment.id;
    const razorpayOrderId = payment.order_id;
    const orderId = payment.notes?.orderId;
    const userId = payment.notes?.userId;
    const paidAmount = payment.amount;

    if (!orderId || !razorpayPaymentId || !razorpayOrderId) {
      log.error("WEBHOOK_MISSING_REQUIRED_FIELDS", {
        webhookId,
        hasOrderId: !!orderId,
        hasPaymentId: !!razorpayPaymentId,
        hasRazorpayOrderId: !!razorpayOrderId
      });
      return res.json({ received: true });
    }

    // ============================
    // 3️⃣ REDIS LOCK (Prevent Duplicate Processing)
    // ============================
    const lockKey = `lock:webhook:${razorpayPaymentId}`;
    let locked;
    
    try {
      locked = await redis.set(lockKey, webhookId, "NX", "EX", 30);
    } catch (redisErr) {
      log.error("REDIS_LOCK_FAILED", {
        webhookId,
        errorType: redisErr.constructor.name,
        canRetry: true
      });
      return res.status(500).json({ error: "Temporary processing error" });
    }

    if (!locked) {
      log.warn("WEBHOOK_DUPLICATE", { 
        webhookId,
        duplicate: true,
        reason: "Lock already held"
      });
      return res.json({ received: true });
    }

    try {
      // ============================
      // 4️⃣ CHECK PAYMENT RECORD
      // ============================
      let paymentRecord = await Payment.findOne({ razorpayOrderId });

      if (!paymentRecord) {
        log.error("PAYMENT_RECORD_NOT_FOUND", {
          webhookId,
          recordExists: false
        });

        // CODE RED: Create payment record with error
        paymentRecord = new Payment({
          razorpayOrderId,
          razorpayPaymentId,
          userId,
          orderId,
          amount: paidAmount / 100,
          currency: payment.currency || "INR",
          gateway: "razorpay",
          status: "captured",
          webhookReceivedAt: new Date(),
          hasError: true,
          error: {
            code: "PAYMENT_RECORD_NOT_FOUND",
            message: "Webhook received but no payment record exists in database",
            timestamp: new Date(),
            reason: "Webhook received but no payment record exists in database"
          },
          "refund.required": true,
          "refund.reason": "PAYMENT_RECORD_NOT_FOUND",
          "refund.amount": paidAmount
        });

        await paymentRecord.save();
        await unlockCart(userId, webhookId);
        return res.json({ received: true });
      }

      if (paymentRecord.status === "captured") {
        log.info("ALREADY_CAPTURED", {
          webhookId,
          alreadyProcessed: true,
          currentStatus: paymentRecord.status
        });
        return res.json({ received: true });
      }

      // ============================
      // 5️⃣ MARK PAYMENT AS CAPTURED
      // ============================
      paymentRecord.status = "captured";
      paymentRecord.razorpayPaymentId = razorpayPaymentId;
      paymentRecord.webhookReceivedAt = new Date();
      await paymentRecord.save();

      log.info("PAYMENT_MARKED_CAPTURED", {
        webhookId,
        statusUpdated: true,
        newStatus: "captured",
        amountPaisa: paidAmount
      });

      // ============================
      // 6️⃣ FIND PENDING ORDER
      // ============================
      const pendingOrder = await PendingOrder.findOne({ orderId });

      if (!pendingOrder) {
        log.error("PENDING_ORDER_NOT_FOUND", {
          webhookId,
          pendingOrderExists: false,
          requiresRefund: true
        });

        await Payment.updateOne(
          { razorpayOrderId },
          {
            hasError: true,
            error: {
              code: "PENDING_ORDER_NOT_FOUND",
              message: "No pending order found for this payment",
              timestamp: new Date(),
              reason: "Orphan payment"
            },
            "refund.required": true,
            "refund.reason": "orphan_payment",
            "refund.amount": paidAmount
          }
        );

        await unlockCart(userId, webhookId);
        return res.json({ received: true });
      }

      // ============================
      // 7️⃣ DEADLINE CHECK (6 minutes)
      // ============================
      const orderCreatedAt = new Date(pendingOrder.createdAt);
      const webhookReceivedAt = new Date();
      const timeDiffMin = (webhookReceivedAt - orderCreatedAt) / (1000 * 60);

      if (timeDiffMin > 6) {
        log.warn("WEBHOOK_TIMEOUT", {
          webhookId,
          timeoutExceeded: true,
          timeDiffMinutes: parseFloat(timeDiffMin.toFixed(2)),
          maxAllowedMinutes: 6
        });

        await Payment.updateOne(
          { razorpayOrderId },
          {
            hasError: true,
            error: {
              code: "WEBHOOK_TIMEOUT",
              message: `Webhook received after deadline`,
              timestamp: new Date(),
              reason: "Late webhook arrival"
            },
            "refund.required": true,
            "refund.reason": "timeout",
            "refund.amount": paidAmount
          }
        );

        await unlockCart(userId, webhookId);
        return res.json({ received: true });
      }

      // ============================
      // 8️⃣ AMOUNT VALIDATION
      // ============================
      const expectedAmount = Math.round(pendingOrder.billingDetails.total * 100);

      if (paidAmount !== expectedAmount) {
        log.error("AMOUNT_MISMATCH", {
          webhookId,
          amountMatch: false,
          paidAmountPaisa: paidAmount,
          expectedAmountPaisa: expectedAmount,
          requiresRefund: true
        });

        await Payment.updateOne(
          { razorpayOrderId },
          {
            hasError: true,
            error: {
              code: "AMOUNT_MISMATCH",
              message: "Payment amount does not match order total",
              timestamp: new Date(),
              reason: "Payment amount mismatch"
            },
            "refund.required": true,
            "refund.reason": "amount_mismatch",
            "refund.amount": paidAmount
          }
        );

        await unlockCart(userId, webhookId);
        return res.json({ received: true });
      }

      // ============================
      // 9️⃣ ADD TO QUEUE
      // ============================
      try {
        await addPendingToConfirmJob(
          {
            pendingOrderId: orderId,
            transactionId: razorpayPaymentId,
            secretKey: process.env.CONFIRM_ONLINE_ORDER_Q
          },
          razorpayPaymentId
        );

        log.info("JOB_ADDED_TO_QUEUE", {
          webhookId,
          queueStatus: "added",
          jobType: "pending_to_confirm"
        });

        const processingTime = Date.now() - startTime;
        log.performance("WEBHOOK_PROCESSING", processingTime, { webhookId });

        return res.json({ received: true, success: true });

      } catch (queueError) {
        log.error("QUEUE_ADD_FAILED", {
          webhookId,
          queueStatus: "failed",
          errorType: queueError.constructor.name,
          requiresManualReview: true
        });

        await Payment.updateOne(
          { razorpayOrderId },
          {
            hasError: true,
            error: {
              code: "QUEUE_ADD_FAILED",
              message: "Failed to add job to processing queue",
              timestamp: new Date(),
              reason: "Queue operation failed"
            },
            requiresManualReview: true
          }
        );

        await unlockCart(userId, webhookId);

        return res.status(500).json({ 
          error: "Failed to process payment",
          received: true 
        });
      }

    } finally {
      // Release lock
      try {
        await redis.del(lockKey);
        log.debug("LOCK_RELEASED", { webhookId, lockReleased: true });
      } catch (redisErr) {
        log.warn("LOCK_RELEASE_FAILED", {
          webhookId,
          errorType: redisErr.constructor.name
        });
      }
    }

  } catch (err) {
    const processingTime = Date.now() - startTime;
    
    log.error("WEBHOOK_FATAL_ERROR", {
      webhookId,
      errorType: err.constructor.name,
      errorCode: err.code || 'unknown',
      fatal: true
    });

    log.performance("WEBHOOK_PROCESSING_FAILED", processingTime, { 
      webhookId,
      errorType: err.constructor.name 
    });

    return res.status(500).json({ 
      error: "Webhook processing failed"
    });
  }
};

// // ===================================================================================================
// // RAZORPAY WEBHOOK VERIFICATION CONTROLLER - PRODUCTION-READY WITH ZERO DATA LEAKAGE
// // ===================================================================================================

// import crypto from "crypto";
// import Redis from "ioredis";
// import { v4 as uuidv4 } from "uuid";
// import PendingOrder from "../models/mod-pending-orders.js";
// import Payment from "../models/mod-payment.js";
// import { addPendingToConfirmJob } from "../queue/pending-to-confirm-queue.js";
// import { log } from "../utility/winston-log-payment.js";

// // ===================================================================================================
// // REDIS CONNECTION WITH PROPER ERROR HANDLING
// // ===================================================================================================
// const redis = new Redis({
//   host: process.env.REDIS_HOST || "127.0.0.1",
//   port: process.env.REDIS_PORT || 6379,
//   maxRetriesPerRequest: 3,
//   retryStrategy: (times) => {
//     const delay = Math.min(times * 50, 2000);
//     return delay;
//   },
//   enableReadyCheck: true,
//   lazyConnect: false
// });

// redis.on("connect", () => {
//   log.info("REDIS_CONNECTED", { 
//     host: process.env.REDIS_HOST || "127.0.0.1",
//     port: process.env.REDIS_PORT || 6379
//   });
// });

// redis.on("ready", () => {
//   log.info("REDIS_READY", { status: "ready" });
// });

// redis.on("error", (err) => {
//   log.error("REDIS_ERROR", { 
//     errorType: err.constructor.name,
//     canRetry: true
//   });
// });

// redis.on("close", () => {
//   log.warn("REDIS_DISCONNECTED", { status: "closed" });
// });

// redis.on("reconnecting", () => {
//   log.info("REDIS_RECONNECTING", { status: "reconnecting" });
// });

// // ===================================================================================================
// // SIGNATURE VERIFICATION HELPER
// // ===================================================================================================
// function verifyRazorpaySignature(payload, signature, secret) {
//   try {
//     const expected = crypto
//       .createHmac("sha256", secret)
//       .update(JSON.stringify(payload))
//       .digest("hex");
//     return expected === signature;
//   } catch (err) {
//     log.error("SIGNATURE_VERIFICATION_ERROR", {
//       errorType: err.constructor.name
//     });
//     return false;
//   }
// }

// // ===================================================================================================
// // CART UNLOCK HELPER
// // ===================================================================================================
// async function unlockCart(userId, contextLog) {
//   if (!userId) {
//     contextLog.warn("CART_UNLOCK_SKIPPED", { 
//       reason: "No userId provided" 
//     });
//     return false;
//   }

//   const cartLockKey = `cart:lock:${userId}`;
  
//   try {
//     const deleted = await redis.del(cartLockKey);
    
//     if (deleted) {
//       contextLog.info("CART_UNLOCKED", { 
//         userId,
//         unlocked: true 
//       });
//       return true;
//     } else {
//       contextLog.warn("CART_UNLOCK_NOT_FOUND", { 
//         userId,
//         lockExists: false 
//       });
//       return false;
//     }
//   } catch (err) {
//     contextLog.error("CART_UNLOCK_FAILED", {
//       userId,
//       errorType: err.constructor.name
//     });
//     return false;
//   }
// }

// // ===================================================================================================
// // WEBHOOK HANDLER
// // ===================================================================================================
// export const verifyWebhook = async (req, res) => {
//   const startTime = Date.now();
//   const webhookId = uuidv4(); // Unique ID for this webhook
//   const signature = req.headers["x-razorpay-signature"];
//   const payload = req.body;

//   // Context logger for this webhook
//   const contextLog = {
//     info: (event, data) => log.info(event, { ...data, webhookId }),
//     warn: (event, data) => log.warn(event, { ...data, webhookId }),
//     error: (event, data) => log.error(event, { ...data, webhookId }),
//     debug: (event, data) => log.debug(event, { ...data, webhookId })
//   };

//   try {
//     contextLog.debug("WEBHOOK_RECEIVED", {
//       hasSignature: !!signature,
//       eventType: payload?.event
//     });

//     // ============================
//     // 1️⃣ SIGNATURE VERIFICATION
//     // ============================
//     if (!signature) {
//       log.security("WEBHOOK_MISSING_SIGNATURE", { webhookId });
//       return res.status(400).json({ error: "Missing signature" });
//     }

//     if (!verifyRazorpaySignature(payload, signature, process.env.RAZORPAY_WEBHOOK_SECRET)) {
//       log.security("WEBHOOK_SIGNATURE_FAILED", { 
//         webhookId,
//         signatureValid: false
//       });
//       return res.status(400).json({ error: "Invalid signature" });
//     }

//     contextLog.debug("WEBHOOK_SIGNATURE_VERIFIED", { verified: true });

//     const event = payload.event;

//     // ============================
//     // 2️⃣ CHECK EVENT TYPE
//     // ============================
//     if (event !== "payment.captured") {
//       contextLog.info("WEBHOOK_EVENT_IGNORED", { 
//         event,
//         reason: "Not a payment.captured event"
//       });
//       return res.json({ received: true });
//     }

//     const payment = payload.payload?.payment?.entity;

//     if (!payment) {
//       contextLog.error("WEBHOOK_MISSING_PAYMENT_DATA", {
//         hasPayload: !!payload.payload,
//         hasEntity: !!payload.payload?.payment
//       });
//       return res.json({ received: true });
//     }

//     const razorpayPaymentId = payment.id;
//     const razorpayOrderId = payment.order_id;
//     const orderId = payment.notes?.orderId;
//     const userId = payment.notes?.userId; // Extract userId for cart unlock
//     const paidAmount = payment.amount;

//     if (!orderId || !razorpayPaymentId || !razorpayOrderId) {
//       contextLog.error("WEBHOOK_MISSING_REQUIRED_FIELDS", {
//         hasOrderId: !!orderId,
//         hasPaymentId: !!razorpayPaymentId,
//         hasRazorpayOrderId: !!razorpayOrderId
//       });
//       return res.json({ received: true });
//     }

//     // ============================
//     // 3️⃣ REDIS LOCK (Prevent Duplicate Processing)
//     // ============================
//     const lockKey = `lock:webhook:${razorpayPaymentId}`;
//     let locked;
    
//     try {
//       locked = await redis.set(lockKey, webhookId, "NX", "EX", 30);
//     } catch (redisErr) {
//       contextLog.error("REDIS_LOCK_FAILED", {
//         errorType: redisErr.constructor.name,
//         canRetry: true
//       });
//       // Fail gracefully - return 500 so Razorpay retries
//       return res.status(500).json({ error: "Temporary processing error" });
//     }

//     if (!locked) {
//       contextLog.warn("WEBHOOK_DUPLICATE", { 
//         duplicate: true,
//         reason: "Lock already held"
//       });
//       return res.json({ received: true });
//     }

//     try {
//       // ============================
//       // 4️⃣ CHECK PAYMENT RECORD
//       // ============================
//       let paymentRecord = await Payment.findOne({ razorpayOrderId });

//       if (!paymentRecord) {
//         contextLog.error("PAYMENT_RECORD_NOT_FOUND", {
//           recordExists: false
//         });

//         // CODE RED: Create payment record with error
//         paymentRecord = new Payment({
//           razorpayOrderId,
//           razorpayPaymentId,
//           userId,
//           orderId,
//           amount: paidAmount / 100,
//           currency: payment.currency || "INR",
//           gateway: "razorpay",
//           status: "captured",
//           webhookReceivedAt: new Date(),
//           hasError: true,
//           error: {
//             code: "PAYMENT_RECORD_NOT_FOUND",
//             message: "Webhook received but no payment record exists in database",
//             timestamp: new Date(),
//             reason: "Webhook received but no payment record exists in database"
//           },
//           "refund.required": true,
//           "refund.reason": "PAYMENT_RECORD_NOT_FOUND",
//           "refund.amount": paidAmount
//         });

//         await paymentRecord.save();

//         contextLog.error("PAYMENT_RECORD_CREATED_WITH_ERROR", {
//           codeRed: true,
//           refundRequired: true
//         });

//         // Unlock cart so user can retry
//         await unlockCart(userId, contextLog);

//         return res.json({ received: true });
//       }

//       if (paymentRecord.status === "captured") {
//         contextLog.info("ALREADY_CAPTURED", {
//           alreadyProcessed: true,
//           currentStatus: paymentRecord.status
//         });
//         return res.json({ received: true });
//       }

//       // ============================
//       // 5️⃣ MARK PAYMENT AS CAPTURED
//       // ============================
//       try {
//         paymentRecord.status = "captured";
//         paymentRecord.razorpayPaymentId = razorpayPaymentId;
//         paymentRecord.webhookReceivedAt = new Date();
//         await paymentRecord.save();

//         contextLog.info("PAYMENT_MARKED_CAPTURED", {
//           statusUpdated: true,
//           newStatus: "captured",
//           amountPaisa: paidAmount
//         });
//       } catch (saveError) {
//         contextLog.error("PAYMENT_UPDATE_FAILED", {
//           errorType: saveError.constructor.name
//         });

//         // CODE RED: Failed to update payment
//         await Payment.updateOne(
//           { razorpayOrderId },
//           {
//             hasError: true,
//             error: {
//               code: "PAYMENT_UPDATE_FAILED",
//               message: "Failed to update payment status to captured",
//               timestamp: new Date(),
//               reason: "Failed to update payment status to captured"
//             },
//             "refund.required": true,
//             "refund.reason": "PAYMENT_UPDATE_FAILED",
//             "refund.amount": paidAmount
//           }
//         );

//         // Unlock cart so user can retry
//         await unlockCart(userId, contextLog);

//         return res.json({ received: true });
//       }

//       // ============================
//       // 6️⃣ FIND PENDING ORDER
//       // ============================
//       const pendingOrder = await PendingOrder.findOne({ orderId });

//       if (!pendingOrder) {
//         contextLog.error("PENDING_ORDER_NOT_FOUND", {
//           pendingOrderExists: false,
//           requiresRefund: true
//         });

//         await Payment.updateOne(
//           { razorpayOrderId },
//           {
//             hasError: true,
//             error: {
//               code: "PENDING_ORDER_NOT_FOUND",
//               message: "Payment captured but no pending order found - orphan payment",
//               timestamp: new Date(),
//               reason: "Payment captured but no pending order found - orphan payment"
//             },
//             "refund.required": true,
//             "refund.reason": "PENDING_ORDER_NOT_FOUND",
//             "refund.amount": paidAmount
//           }
//         );

//         // Unlock cart so user can retry
//         await unlockCart(userId, contextLog);

//         return res.json({ received: true });
//       }

//       // ============================
//       // 7️⃣ DEADLINE CHECK (6 minutes)
//       // ============================
//       const orderCreatedAt = new Date(pendingOrder.createdAt);
//       const webhookReceivedAt = new Date();
//       const timeDiffMin = (webhookReceivedAt - orderCreatedAt) / (1000 * 60);

//       if (timeDiffMin > 6) {
//         contextLog.warn("WEBHOOK_TIMEOUT", {
//           timeoutExceeded: true,
//           timeDiffMinutes: parseFloat(timeDiffMin.toFixed(2)),
//           maxAllowedMinutes: 6
//         });

//         await Payment.updateOne(
//           { razorpayOrderId },
//           {
//             hasError: true,
//             error: {
//               code: "WEBHOOK_TIMEOUT",
//               message: "Webhook received after 6 minute deadline",
//               timestamp: new Date(),
//               reason: "Webhook received after 6 minute deadline"
//             },
//             "refund.required": true,
//             "refund.reason": "WEBHOOK_TIMEOUT",
//             "refund.amount": paidAmount
//           }
//         );

//         // Unlock cart so user can retry
//         await unlockCart(userId, contextLog);

//         return res.json({ received: true });
//       }

//       // ============================
//       // 8️⃣ AMOUNT VALIDATION
//       // ============================
//       const expectedAmount = Math.round(pendingOrder.billingDetails.total * 100);

//       if (paidAmount !== expectedAmount) {
//         contextLog.error("AMOUNT_MISMATCH", {
//           amountMatch: false,
//           paidAmountPaisa: paidAmount,
//           expectedAmountPaisa: expectedAmount,
//           requiresRefund: true
//         });

//         await Payment.updateOne(
//           { razorpayOrderId },
//           {
//             hasError: true,
//             error: {
//               code: "AMOUNT_MISMATCH",
//               message: "Paid amount does not match order total",
//               timestamp: new Date(),
//               reason: "Paid amount does not match order total"
//             },
//             "refund.required": true,
//             "refund.reason": "AMOUNT_MISMATCH",
//             "refund.amount": paidAmount
//           }
//         );

//         // Unlock cart so user can retry
//         await unlockCart(userId, contextLog);

//         return res.json({ received: true });
//       }

//       // ============================
//       // 9️⃣ ADD TO QUEUE
//       // ============================
      
//       try {
//         await addPendingToConfirmJob(
//           {
//             pendingOrderId: orderId,
//             transactionId: razorpayPaymentId,
//              secretKey: process.env.CONFIRM_ONLINE_ORDER_Q
//           },
//           razorpayPaymentId
//         );

//         contextLog.info("JOB_ADDED_TO_QUEUE", {
//           queueStatus: "added",
//           jobType: "pending_to_confirm"
//         });

//         const processingTime = Date.now() - startTime;
//         log.performance("WEBHOOK_PROCESSING", processingTime, { webhookId });

//         return res.json({ received: true, success: true });

//       } catch (queueError) {
//         contextLog.error("QUEUE_ADD_FAILED", {
//           queueStatus: "failed",
//           errorType: queueError.constructor.name,
//           requiresManualReview: true
//         });

//         await Payment.updateOne(
//           { razorpayOrderId },
//           {
//             hasError: true,
//             error: {
//               code: "QUEUE_ADD_FAILED",
//               message: "Failed to add order confirmation job to processing queue",
//               timestamp: new Date(),
//               reason: "Failed to add order confirmation job to processing queue"
//             },
//             "refund.required": true,
//             "refund.reason": "QUEUE_ADD_FAILED",
//             "refund.amount": paidAmount,
//             requiresManualReview: true
//           }
//         );

//         // Unlock cart so user can retry
//         await unlockCart(userId, contextLog);

//         // Return 500 so Razorpay retries
//         return res.status(500).json({ 
//           error: "Failed to process payment",
//           received: true 
//         });
//       }

//     } finally {
//       // Release lock
//       try {
//         await redis.del(lockKey);
//         contextLog.debug("LOCK_RELEASED", { lockReleased: true });
//       } catch (redisErr) {
//         contextLog.warn("LOCK_RELEASE_FAILED", {
//           errorType: redisErr.constructor.name,
//           lockKey: lockKey.substring(0, 20) + '***'
//         });
//       }
//     }

//   } catch (err) {
//     const processingTime = Date.now() - startTime;
    
//     contextLog.error("WEBHOOK_FATAL_ERROR", {
//       errorType: err.constructor.name,
//       errorCode: err.code || 'unknown',
//       fatal: true
//     });

//     log.performance("WEBHOOK_PROCESSING_FAILED", processingTime, { 
//       webhookId,
//       errorType: err.constructor.name 
//     });

//     // Return 500 so Razorpay retries
//     return res.status(500).json({ 
//       error: "Webhook processing failed"
//     });
//   }
// };

// // Graceful shutdown
// process.on('SIGTERM', async () => {
//   log.info("REDIS_CLOSING", { reason: "SIGTERM" });
//   await redis.quit();
//   log.info("REDIS_CLOSED", { status: "closed" });
// });

// process.on('SIGINT', async () => {
//   log.info("REDIS_CLOSING", { reason: "SIGINT" });
//   await redis.quit();
//   log.info("REDIS_CLOSED", { status: "closed" });
// });






