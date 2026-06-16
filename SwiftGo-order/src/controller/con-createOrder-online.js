// ===================================
// IMPORTS
// ===================================
import Redis from "ioredis";
import { savedpendingorderQueue } from "../queue/pending-payment-queue.js";
import AdminCart from "../models/mod-admincart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import PendingOrder from "../models/mod-pending-orders.js";
import crypto from "crypto";
import { log } from "../utility/winston-log-order.js";
import redis from "../conf/redis-caching.js";
import { customAlphabet } from "nanoid";

// ===================================
// REDIS SETUP
// ===================================

const CART_LOCK_TTL = 240;

// ===================================
// ORDER ID GENERATOR
// ===================================
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const generateRandom16 = customAlphabet(ALPHABET, 16);

const generateOrderId = () => {
  const randomId = generateRandom16();

  let alphabetSum = 0;
  for (const ch of randomId) {
    if (ch >= "A" && ch <= "Z") {
      alphabetSum += ch.charCodeAt(0) - 64;
    }
  }

  const ms = new Date().getMilliseconds() + 1;
  const suffix = alphabetSum + ms;

  return `ORD-${randomId}-${suffix}`;
};

// ===================================
// HELPERS
// ===================================
const getUserCart = async (userId, userType) =>
  userType === "admin"
    ? await AdminCart.findOne({ adminId: userId })
    : userType === "employee"
      ? await StaffCart.findOne({ staffId: userId })
      : await GuestCart.findOne({ guestId: userId });

const unlockCart = async (userId, reason = "manual") => {
  await redis.del(`cart:lock:${userId}`);
  log.info("Cart unlocked", {
    event: 'cart_unlocked',
    userId,
    reason,
  });
};

// ===================================
// CONTROLLER: PLACE ONLINE ORDER
// ===================================
export const placeOnlineOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  if (req.body?.body && req.body?.user) {
    req.user = req.body.user;
    req.body = req.body.body;
  }

  try {
    const {
      orderServeType,
      tableNumber,
      notificationMethod,
      customerPhone,
    } = req.body;
    const { userType, userId } = req.user;

    const idempotencyKey =
      req.headers["x-idempotency-key"] || req.body.idempotencyKey;

    log.request.started(reqId, req.method, req.path, { 
      userId, 
      userType, 
      orderServeType,
      hasIdempotencyKey: !!idempotencyKey 
    });

    // ============================
    // IDEMPOTENCY KEY VALIDATION
    // ============================
    if (idempotencyKey) {
      const uuidV4Regex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

      if (!uuidV4Regex.test(idempotencyKey)) {
        log.validation.failed('placeOnlineOrder', 'Invalid idempotency key format', {
          reqId,
          userId,
        });

        const duration = Date.now() - startTime;
        log.performance('placeOnlineOrder', duration, { reqId, result: 'invalid_idempotency_key' });
        log.request.completed(reqId, req.method, req.path, 400, duration);

        return res.status(400).json({
          success: false,
          message: "Invalid idempotency key format. Must be a valid UUID v4.",
        });
      }
    }

    // ============================
    // IDEMPOTENCY CHECK
    // ============================
    if (idempotencyKey) {
      const existingOrder = await PendingOrder.findOne({
        "billingDetails.idempotencyKey": idempotencyKey,
      });

      if (existingOrder && existingOrder.rawPaymentResponse) {
        const hasError = existingOrder.rawPaymentResponse.error;
        const hasValidPaymentData =
          existingOrder.rawPaymentResponse.razorpayOrderId;

        if (hasError && !hasValidPaymentData) {
          log.info("Idempotency: Previous attempt failed, allowing retry", {
            event: 'idempotency_retry_allowed',
            reqId,
            userId,
            idempotencyKey,
            orderId: existingOrder.orderId,
            previousError: existingOrder.rawPaymentResponse.error,
          });

          await PendingOrder.deleteOne({ orderId: existingOrder.orderId });
        } else if (hasValidPaymentData) {
          log.info("Idempotency: Returning cached response", {
            event: 'idempotency_cached_response',
            reqId,
            userId,
            idempotencyKey,
            orderId: existingOrder.orderId,
          });

          const duration = Date.now() - startTime;
          log.performance('placeOnlineOrder', duration, { reqId, result: 'idempotent_response' });
          log.request.completed(reqId, req.method, req.path, 200, duration, { 
            orderId: existingOrder.orderId,
            cached: true 
          });

          return res.status(200).json({
            success: true,
            orderId: existingOrder.orderId,
            paymentMethod: "online",
            openSDK: true
          });
        }
      }
    }

    // ============================
    // VALIDATION
    // ============================
    if (!orderServeType) {
      log.validation.failed('placeOnlineOrder', 'Missing orderServeType', {
        reqId,
        userId,
      });

      const duration = Date.now() - startTime;
      log.performance('placeOnlineOrder', duration, { reqId, result: 'validation_failed' });
      log.request.completed(reqId, req.method, req.path, 400, duration);

      return res.status(400).json({
        success: false,
        message: "orderServeType is required",
      });
    }

    if (notificationMethod === "whatsapp") {
      if (!customerPhone) {
        log.validation.failed('placeOnlineOrder', 'Phone number required for WhatsApp', {
          reqId,
          userId,
        });

        const duration = Date.now() - startTime;
        log.performance('placeOnlineOrder', duration, { reqId, result: 'validation_failed' });
        log.request.completed(reqId, req.method, req.path, 400, duration);

        return res.status(400).json({
          success: false,
          message: "Phone number required for WhatsApp notification",
        });
      }

      if (!/^\d{10}$/.test(customerPhone)) {
        log.validation.failed('placeOnlineOrder', 'Invalid phone number format', {
          reqId,
          userId,
        });

        const duration = Date.now() - startTime;
        log.performance('placeOnlineOrder', duration, { reqId, result: 'validation_failed' });
        log.request.completed(reqId, req.method, req.path, 400, duration);

        return res.status(400).json({
          success: false,
          message: "Phone number must be exactly 10 digits",
        });
      }
    }

    // ============================
    // GENERATE ORDER ID
    // ============================
    const orderId = `${generateOrderId()}`;

    log.info("Order ID generated", {
      event: 'order_id_generated',
      reqId,
      userId,
      orderId,
    });

    // ============================
    // ATOMIC CART LOCK
    // ============================
    const lockKey = `cart:lock:${userId}`;
    const lockAcquired = await redis.set(
      lockKey,
      orderId,
      "NX",
      "EX",
      CART_LOCK_TTL,
    );

    if (!lockAcquired) {
      log.warn("Cart lock acquisition failed", {
        event: 'cart_lock_failed',
        reqId,
        userId,
        userType,
      });

      const duration = Date.now() - startTime;
      log.performance('placeOnlineOrder', duration, { reqId, result: 'cart_locked' });
      log.request.completed(reqId, req.method, req.path, 409, duration);

      return res.status(409).json({
        success: false,
        message: "Another order is already in progress",
      });
    }

    log.info("Cart locked successfully", {
      event: 'cart_locked',
      userId,
      userType,
      orderId: orderId,
      ttl: CART_LOCK_TTL,
    });

    // ============================
    // FETCH CART
    // ============================
    const cart = await getUserCart(userId, userType);

    if (!cart || !cart.items || cart.items.length === 0) {
      await unlockCart(userId, "cart_empty");

      log.warn("Cart is empty", {
        event: 'cart_empty',
        reqId,
        userId,
      });

      const duration = Date.now() - startTime;
      log.performance('placeOnlineOrder', duration, { reqId, result: 'cart_empty' });
      log.request.completed(reqId, req.method, req.path, 400, duration);

      return res.status(400).json({
        success: false,
        message: "Cart is empty",
      });
    }

    const branchId = cart.branchId;

    // ============================
    // ONLINE ORDER - QUEUE JOB
    // ============================
    try {
      const jobData = {
        userId,
        userType,
        orderServeType,
        paymentMethod: "online",
        branchId,
        tableNumber: tableNumber || null,
        notificationMethod: notificationMethod || "paper",
        customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
        orderId: orderId,
        idempotencyKey: idempotencyKey || null,
        reqId,
        secretKey: process.env.PENDING_ONLINE_ORDER_Q,
      };

      await savedpendingorderQueue.add(jobData);

      log.info("Online order queued successfully", {
        event: 'online_order_queued',
        reqId,
        userId,
        orderId: orderId,
        orderType: "online",
        branchId,
        notificationMethod: jobData.notificationMethod,
      });

      const duration = Date.now() - startTime;
      log.performance('placeOnlineOrder', duration, { reqId, orderId });
      log.request.completed(reqId, req.method, req.path, 200, duration, { orderId });

      return res.status(200).json({
        success: true,
        message: "Payment processing started",
        orderId: orderId,
        paymentMethod: "online",
        openSDK: true,
      });
    } catch (queueError) {
      await unlockCart(userId, "queue_error");

      log.error("Failed to queue online order", {
        event: 'queue_order_failed',
        reqId,
        userId,
        orderId: orderId,
        error: queueError.message,
        stack: queueError.stack,
      });

      const duration = Date.now() - startTime;
      log.performance('placeOnlineOrder', duration, { reqId, result: 'queue_error' });
      log.request.completed(reqId, req.method, req.path, 500, duration, { 
        error: queueError.message 
      });

      return res.status(500).json({
        success: false,
        message: "Failed to queue order for processing",
        error: queueError.message,
      });
    }
  } catch (err) {
    // Unlock cart on any error
    try {
      if (req.user?.userId) {
        await unlockCart(req.user.userId, "exception_error");
      }
    } catch (unlockErr) {
      log.error("Failed to unlock cart after error", {
        event: 'unlock_cart_failed',
        error: unlockErr.message,
      });
    }

    log.error("Online order failed", {
      event: 'online_order_failed',
      reqId,
      error: err.message,
      stack: err.stack,
    });

    const duration = Date.now() - startTime;
    log.performance('placeOnlineOrder', duration, { reqId, result: 'exception' });
    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    return res.status(500).json({
      success: false,
      message: "Server error while processing online order",
      error: err.message,
    });
  }
};

// // ===================================
// // IMPORTS
// // ===================================
// import Redis from "ioredis";
// import { savedpendingorderQueue } from "../queue/pending-payment-queue.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import PendingOrder from "../models/mod-pending-orders.js";
// import crypto from "crypto";
// import logger from "../utility/winston-log-order.js";
// import redis from "../conf/redis-caching.js";
// import { customAlphabet } from "nanoid";

// // ===================================
// // REDIS SETUP
// // ===================================

// const CART_LOCK_TTL = 240;

// // ===================================
// // ORDER ID GENERATOR
// // ===================================
// // ===================================
// // ORDER ID GENERATOR
// // ===================================
// const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// const generateRandom16 = customAlphabet(ALPHABET, 16);

// const generateOrderId = () => {
//   // 1️⃣ 16-char random part
//   const randomId = generateRandom16();

//   // 2️⃣ Alphabet sum (A=1 … Z=26)
//   let alphabetSum = 0;
//   for (const ch of randomId) {
//     if (ch >= "A" && ch <= "Z") {
//       alphabetSum += ch.charCodeAt(0) - 64;
//     }
//   }

//   // 3️⃣ Millisecond (1–1000)
//   const ms = new Date().getMilliseconds() + 1;

//   // 4️⃣ Final suffix
//   const suffix = alphabetSum + ms;

//   // 5️⃣ Final Order ID
//   return `ORD-${randomId}-${suffix}`;
// };

// // ===================================
// // HELPERS
// // ===================================
// const getUserCart = async (userId, userType) =>
//   userType === "admin"
//     ? await AdminCart.findOne({ adminId: userId })
//     : userType === "employee"
//       ? await StaffCart.findOne({ staffId: userId })
//       : await GuestCart.findOne({ guestId: userId });

// const unlockCart = async (userId, reason = "manual") => {
//   await redis.del(`cart:lock:${userId}`);
//   logger.info({
//     message: "Cart unlocked",
//     userId,
//     reason,
//   });
// };

// // ===================================
// // CONTROLLER: PLACE ONLINE ORDER
// // ===================================
// export const placeOnlineOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   if (req.body?.body && req.body?.user) {
//     req.user = req.body.user;
//     req.body = req.body.body;
//   }

//   try {
//     const {
//       orderServeType,
//       tableNumber,
//       notificationMethod,
//       customerPhone,
//     } = req.body;
//     const { userType, userId } = req.user;

//     const idempotencyKey =
//       req.headers["x-idempotency-key"] || req.body.idempotencyKey;

//     // ============================
//     // IDEMPOTENCY KEY VALIDATION
//     // ============================
//     if (idempotencyKey) {
//       const uuidV4Regex =
//         /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

//       if (!uuidV4Regex.test(idempotencyKey)) {
//         logger.warn({
//           message: "Invalid idempotency key format",
//           reqId,
//           userId,
//           idempotencyKey: idempotencyKey.substring(0, 10) + "...",
//         });
//         const duration = Date.now() - startTime;
//         console.log(
//           `[TIMING] placeOnlineOrder failed (invalid idempotency key) in ${duration} ms`,
//         );
//         return res.status(400).json({
//           success: false,
//           message: "Invalid idempotency key format. Must be a valid UUID v4.",
//         });
//       }
//     }

//     // ============================
//     // IDEMPOTENCY CHECK
//     // ============================
//     if (idempotencyKey) {
//       const existingOrder = await PendingOrder.findOne({
//         "billingDetails.idempotencyKey": idempotencyKey,
//       });

//       if (existingOrder && existingOrder.rawPaymentResponse) {
//         const hasError = existingOrder.rawPaymentResponse.error;
//         const hasValidPaymentData =
//           existingOrder.rawPaymentResponse.razorpayOrderId;

//         if (hasError && !hasValidPaymentData) {
//           logger.info({
//             message: "Idempotency: Previous attempt failed, allowing retry",
//             reqId,
//             userId,
//             idempotencyKey,
//             orderId: existingOrder.orderId,
//             previousError: existingOrder.rawPaymentResponse.error,
//           });

//           await PendingOrder.deleteOne({ orderId: existingOrder.orderId });
//         } else if (hasValidPaymentData) {
//           logger.info({
//             message: "Idempotency: Returning cached response",
//             reqId,
//             userId,
//             idempotencyKey,
//             orderId: existingOrder.orderId,
//           });

//           const duration = Date.now() - startTime;
//           console.log(
//             `[TIMING] placeOnlineOrder idempotent response in ${duration} ms`,
//           );

//           return res.status(200).json({
//             success: true,
//             orderId: existingOrder.orderId,
//             paymentMethod: "online",
//             openSDK: true
//           });
//         }
//       }
//     }

//     // ============================
//     // VALIDATION
//     // ============================
//     if (!orderServeType) {
//       logger.warn({
//         message: "Validation failed",
//         reqId,
//         userId,
//         detail: "Missing orderServeType",
//       });
//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOnlineOrder failed (validation) in ${duration} ms`,
//       );
//       return res.status(400).json({
//         success: false,
//         message: "orderServeType is required",
//       });
//     }

//     if (notificationMethod === "whatsapp") {
//       if (!customerPhone) {
//         logger.warn({
//           message: "Validation failed",
//           reqId,
//           userId,
//           detail: "Phone number required for WhatsApp notification",
//         });
//         const duration = Date.now() - startTime;
//         console.log(
//           `[TIMING] placeOnlineOrder failed (missing phone) in ${duration} ms`,
//         );
//         return res.status(400).json({
//           success: false,
//           message: "Phone number required for WhatsApp notification",
//         });
//       }
//       if (!/^\d{10}$/.test(customerPhone)) {
//         logger.warn({
//           message: "Validation failed",
//           reqId,
//           userId,
//           detail: "Phone number must be exactly 10 digits",
//         });
//         const duration = Date.now() - startTime;
//         console.log(
//           `[TIMING] placeOnlineOrder failed (invalid phone) in ${duration} ms`,
//         );
//         return res.status(400).json({
//           success: false,
//           message: "Phone number must be exactly 10 digits",
//         });
//       }
//     }

//     // ============================
//     // GENERATE ORDER ID
//     // ============================
//     const orderId = `${generateOrderId()}`;

//     logger.info({
//       message: "Order ID generated",
//       reqId,
//       userId,
//       orderId,
//     });

//     // ============================
//     // ATOMIC CART LOCK
//     // ============================
//     const lockKey = `cart:lock:${userId}`;
//     const lockAcquired = await redis.set(
//       lockKey,
//       orderId,
//       "NX",
//       "EX",
//       CART_LOCK_TTL,
//     );

//     if (!lockAcquired) {
//       logger.warn({
//         message: "Cart lock acquisition failed",
//         reqId,
//         userId,
//         userType,
//         detail: "Another order already in progress",
//       });
//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOnlineOrder failed (cart locked) in ${duration} ms`,
//       );
//       return res.status(409).json({
//         success: false,
//         message: "Another order is already in progress",
//       });
//     }

//     logger.info({
//       message: "Cart locked",
//       userId,
//       userType,
//       orderId: orderId,
//       ttl: CART_LOCK_TTL,
//     });

//     // ============================
//     // FETCH CART
//     // ============================
//     const cart = await getUserCart(userId, userType);

//     if (!cart || !cart.items || cart.items.length === 0) {
//       await unlockCart(userId, "cart_empty");

//       logger.warn({
//         message: "Validation failed",
//         reqId,
//         userId,
//         detail: "Cart is empty",
//       });
//       const duration = Date.now() - startTime;
//       console.log(`[TIMING] placeOnlineOrder failed (cart empty) in ${duration} ms`);
//       return res.status(400).json({
//         success: false,
//         message: "Cart is empty",
//       });
//     }

//     const branchId = cart.branchId;

//     // ============================
//     // CART SNAPSHOT
//     // ============================
//     // const cartSnapshot = cart.items.map((i) => ({
//     //   productId: i.productId,
//     //   name: i.name,
//     //   variantName: i.variantName,
//     //   qty: i.qty,
//     //   price: i.price,
//     //   note: i.note || "",
//     //   image: i.image || "",
//     // }));

//     // ============================
//     // ONLINE ORDER - QUEUE JOB
//     // ============================
//     try {
//       const jobData = {
//         userId,
//         userType,
//         orderServeType,
//         paymentMethod: "online",
//         // cartItems: cartSnapshot,
//         branchId,
//         tableNumber: tableNumber || null,
//         notificationMethod: notificationMethod || "paper",
//         customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//         orderId: orderId,
//         idempotencyKey: idempotencyKey || null,
//         reqId,
//          secretKey: process.env.PENDING_ONLINE_ORDER_Q,
//       };

//       await savedpendingorderQueue.add(jobData);
      
//       console.log(`✅ ONLINE ORDER ADDED TO QUEUE - Order ID: ${orderId}`);

//       logger.info({
//         message: "Online order queued successfully",
//         reqId,
//         userId,
//         orderId: orderId,
//         orderType: "online",
//         branchId,
//         notificationMethod: jobData.notificationMethod,
//       });

//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOnlineOrder success (order queued) in ${duration} ms`,
//       );

//       return res.status(200).json({
//         success: true,
//         message: "Payment processing started",
//         orderId: orderId,
//         paymentMethod: "online",
//         openSDK: true,
//       });
//     } catch (queueError) {
//       await unlockCart(userId, "queue_error");

//       logger.error({
//         message: "Failed to queue online order",
//         reqId,
//         userId,
//         orderId: orderId,
//         error: queueError.message,
//         stack: queueError.stack,
//       });

//       const duration = Date.now() - startTime;
//       console.log(`[TIMING] placeOnlineOrder queue error in ${duration} ms`);

//       return res.status(500).json({
//         success: false,
//         message: "Failed to queue order for processing",
//         error: queueError.message,
//       });
//     }
//   } catch (err) {
//     // Unlock cart on any error
//     try {
//       if (req.user?.userId) {
//         await unlockCart(req.user.userId, "exception_error");
//       }
//     } catch (unlockErr) {
//       logger.error({
//         message: "Failed to unlock cart after error",
//         error: unlockErr.message,
//       });
//     }

//     logger.error({
//       message: "Online order failed",
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });
//     const duration = Date.now() - startTime;
//     console.log(`[TIMING] placeOnlineOrder error (exception) in ${duration} ms`);
//     return res.status(500).json({
//       success: false,
//       message: "Server error while processing online order",
//       error: err.message,
//     });
//   }
// };


