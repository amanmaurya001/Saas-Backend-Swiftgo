
// ===================================
// IMPORTS
// ===================================
import Redis from "ioredis";
import { mainOrderQueue } from "../queue/order-queue.js";
import AdminCart from "../models/mod-admincart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import TableCart from "../models/mod-tablecart.js";
import crypto from "crypto";
import { log } from "../utility/winston-log-order.js";
import redis from "../conf/redis-caching.js";
import { customAlphabet } from "nanoid";

// ===================================
// REDIS SETUP
// ===================================
const CART_LOCK_TTL = 240;
const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET || crypto.randomBytes(32).toString('hex');

// ===================================
// ORDER ID GENERATOR
// ===================================
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const generateRandom16 = customAlphabet(ALPHABET, 16);

const generateOrderId = () => {
  const randomId = generateRandom16();
  let alphabetSum = 0;
  for (const ch of randomId) {
    if (ch >= "A" && ch <= "Z") alphabetSum += ch.charCodeAt(0) - 64;
  }
  const ms = new Date().getMilliseconds() + 1;
  return `ORD-${randomId}-${alphabetSum + ms}`;
};

// ===================================
// HELPERS
// ===================================
const getUserCart = async (userId, userType, tableId) =>
  tableId && userType === "admin"
    ? await TableCart.findOne({ tableId })
    : !tableId && userType === "admin"
      ? await AdminCart.findOne({ adminId: userId })
      : tableId && userType === "employee"
        ? await TableCart.findOne({ tableId })
        : !tableId && userType === "employee"
          ? await StaffCart.findOne({ staffId: userId })
          : await GuestCart.findOne({ guestId: userId });

const unlockCart = async (userId, reason = "manual") => {
  await redis.del(`cart:lock:${userId}`);
  log.info("Cart unlocked", { event: 'cart_unlocked', userId, reason });
};

// ===================================
// CONTROLLER: PLACE CASH ORDER
// ===================================
export const placeCashOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  // ── Guest wrapper unwrap (same as placeOnlineOrder) ──
  if (req.body?.body && req.body?.user) {
    req.user = req.body.user;
    req.body = req.body.body;
  }

  try {
    const {
      orderServeType,
      tableNumber,
      tableId,
      notificationMethod,
      customerPhone,
      amountPaid,
      paymentMethod: reqPaymentMethod,
      // DELIVERY FIELDS
      customerName,
      deliveryAddress,
      landmark,
    } = req.body;

    const { userType, userId } = req.user;

    log.request.started(reqId, req.method, req.path, { userId, userType, orderServeType });

    log.info("Cash order initiated", {
      event: 'cash_order_initiated',
      reqId, userId, userType, orderServeType, notificationMethod,
    });

    // ============================
    // VALIDATION: orderServeType
    // ============================
    if (!orderServeType) {
      log.validation.failed('placeCashOrder', 'Missing orderServeType', { reqId, userId });
      const duration = Date.now() - startTime;
      log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "orderServeType is required" });
    }

    // ============================
    // VALIDATION: WhatsApp
    // ============================
    if (notificationMethod === "whatsapp") {
      if (!customerPhone) {
        log.validation.failed('placeCashOrder', 'Phone number required for WhatsApp', { reqId, userId });
        const duration = Date.now() - startTime;
        log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
        log.request.completed(reqId, req.method, req.path, 400, duration);
        return res.status(400).json({ success: false, message: "Phone number required for WhatsApp notification" });
      }

      if (!/^\d{10}$/.test(customerPhone)) {
        log.validation.failed('placeCashOrder', 'Invalid phone number format', { reqId, userId });
        const duration = Date.now() - startTime;
        log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
        log.request.completed(reqId, req.method, req.path, 400, duration);
        return res.status(400).json({ success: false, message: "Phone number must be exactly 10 digits" });
      }
    }

    // ============================
    // VALIDATION: Delivery fields
    // ============================
    if (orderServeType === "delivery") {
      if (!customerName?.trim()) {
        log.validation.failed('placeCashOrder', 'Customer name missing for delivery', { reqId, userId });
        return res.status(400).json({ success: false, message: "Customer name is required for delivery" });
      }
      if (!deliveryAddress?.trim()) {
        log.validation.failed('placeCashOrder', 'Delivery address missing', { reqId, userId });
        return res.status(400).json({ success: false, message: "Delivery address is required" });
      }
      if (!landmark?.trim()) {
        log.validation.failed('placeCashOrder', 'Landmark missing', { reqId, userId });
        return res.status(400).json({ success: false, message: "Landmark is required for delivery" });
      }
    }

    // ============================
    // GENERATE ORDER ID
    // ============================
    const orderId = generateOrderId();
    log.info("Order ID generated", { event: 'order_id_generated', reqId, userId, orderId });

    // ============================
    // ATOMIC CART LOCK
    // ============================
    const lockKey = `cart:lock:${userId}`;
    const lockAcquired = await redis.set(lockKey, orderId, "NX", "EX", CART_LOCK_TTL);

    if (!lockAcquired) {
      log.warn("Cart lock acquisition failed", { event: 'cart_lock_failed', reqId, userId, userType });
      const duration = Date.now() - startTime;
      log.performance('placeCashOrder', duration, { reqId, result: 'cart_locked' });
      log.request.completed(reqId, req.method, req.path, 409, duration);
      return res.status(409).json({ success: false, message: "Another order is already in progress" });
    }

    log.info("Cart locked successfully", { event: 'cart_locked', userId, userType, orderId, ttl: CART_LOCK_TTL });

    // ============================
    // FETCH CART
    // ============================
    const cart = await getUserCart(userId, userType, tableId);

    if (!cart || !cart.items || cart.items.length === 0) {
      await unlockCart(userId, "cart_empty");
      log.warn("Cart is empty", { event: 'cart_empty', reqId, userId });
      const duration = Date.now() - startTime;
      log.performance('placeCashOrder', duration, { reqId, result: 'cart_empty' });
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "Cart is empty" });
    }

    const branchId = cart.branchId;

    // ============================
    // PREPARE JOB DATA
    // ============================
    const jobData = {
      userId,
      userType,
      orderServeType,
      paymentMethod: reqPaymentMethod === "upi" ? "upi" : "cash",
      amountPaid: amountPaid || null,
      branchId,
      tableNumber: tableNumber || null,
      tableId: tableId || null,
      notificationMethod: notificationMethod || "paper",
      customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
      orderId,
      reqId,
      // DELIVERY FIELDS
      ...(orderServeType === "delivery" ? { customerName, deliveryAddress, landmark } : {}),
      signature: crypto
        .createHmac('sha256', CASH_ORDER_Q_SECRET)
        .update(JSON.stringify({ orderId, userId, reqId }))
        .digest('hex'),
    };

    // ============================
    // ADD TO QUEUE
    // ============================
    try {
      await mainOrderQueue.add(jobData);

      log.info("Cash order queued successfully", {
        event: 'cash_order_queued',
        reqId, userId, orderId,
        orderType: "cash",
        branchId,
        notificationMethod: jobData.notificationMethod,
      });

      const duration = Date.now() - startTime;
      log.performance('placeCashOrder', duration, { reqId, orderId });
      log.request.completed(reqId, req.method, req.path, 200, duration, { orderId });

      return res.status(200).json({
        success: true,
        message: "Cash order queued successfully",
        orderId,
        paymentMethod: jobData.paymentMethod,
      });
    } catch (queueError) {
      await unlockCart(userId, "queue_error");
      log.error("Failed to queue cash order", {
        event: 'queue_order_failed',
        reqId, userId, orderId,
        error: queueError.message,
        stack: queueError.stack,
      });
      const duration = Date.now() - startTime;
      log.performance('placeCashOrder', duration, { reqId, result: 'queue_error' });
      log.request.completed(reqId, req.method, req.path, 500, duration, { error: queueError.message });
      return res.status(500).json({ success: false, message: "Failed to queue order for processing", error: queueError.message });
    }

  } catch (err) {
    try {
      if (req.user?.userId) await unlockCart(req.user.userId, "exception_error");
    } catch (unlockErr) {
      log.error("Failed to unlock cart after error", { event: 'unlock_cart_failed', error: unlockErr.message });
    }

    log.error("Cash order failed", { event: 'cash_order_failed', reqId, error: err.message, stack: err.stack });
    const duration = Date.now() - startTime;
    log.performance('placeCashOrder', duration, { reqId, result: 'exception' });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: err.message });

    return res.status(500).json({ success: false, message: "Server error while processing cash order", error: err.message });
  }
};
// // ===================================
// // IMPORTS
// // ===================================
// import Redis from "ioredis";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import TableCart from "../models/mod-tablecart.js";
// import crypto from "crypto";
// import { log } from "../utility/winston-log-order.js";
// import redis from "../conf/redis-caching.js";
// import { customAlphabet } from "nanoid";
 
// // ===================================
// // REDIS SETUP
// // ===================================
 
// const CART_LOCK_TTL = 240;
// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET || crypto.randomBytes(32).toString('hex');
 
// // ===================================
// // ORDER ID GENERATOR
// // ===================================
// const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// const generateRandom16 = customAlphabet(ALPHABET, 16);
 
// const generateOrderId = () => {
//   const randomId = generateRandom16();
 
//   let alphabetSum = 0;
//   for (const ch of randomId) {
//     if (ch >= "A" && ch <= "Z") {
//       alphabetSum += ch.charCodeAt(0) - 64;
//     }
//   }
 
//   const ms = new Date().getMilliseconds() + 1;
//   const suffix = alphabetSum + ms;
 
//   return `ORD-${randomId}-${suffix}`;
// };
 
// // ===================================
// // HELPERS
// // ===================================
// const getUserCart = async (userId, userType, tableId) =>
//   tableId && userType === "admin"
//     ? await TableCart.findOne({ tableId })
//     : !tableId && userType === "admin"
//       ? await AdminCart.findOne({ adminId: userId })
//       : tableId && userType === "employee"
//         ? await TableCart.findOne({ tableId })
//         : !tableId && userType === "employee"
//           ? await StaffCart.findOne({ staffId: userId })
//           : await GuestCart.findOne({ guestId: userId });
// // const getUserCart = async (userId, userType) =>
// //   userType === "admin"
// //     ? await AdminCart.findOne({ adminId: userId })
// //     : userType === "employee"
// //       ? await StaffCart.findOne({ staffId: userId })
// //       : await GuestCart.findOne({ guestId: userId });
 
// const unlockCart = async (userId, reason = "manual") => {
//   await redis.del(`cart:lock:${userId}`);
//   log.info("Cart unlocked", {
//     event: 'cart_unlocked',
//     userId,
//     reason,
//   });
// };
 
// // ===================================
// // CONTROLLER: PLACE CASH ORDER
// // ===================================
// export const placeCashOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");
 
//   try {
//     const {
//       orderServeType,
//       tableNumber,
//       tableId, 
//       notificationMethod,
//       customerPhone,
//       amountPaid,
//       paymentMethod: reqPaymentMethod,
//     } = req.body;
 
//     const { userType, userId } = req.user;
 
//     log.request.started(reqId, req.method, req.path, { 
//       userId, 
//       userType, 
//       orderServeType 
//     });
 
//     log.info("Cash order initiated", {
//       event: 'cash_order_initiated',
//       reqId,
//       userId,
//       userType,
//       orderServeType,
//       notificationMethod,
//     });
 
//     // ============================
//     // VALIDATION: orderServeType
//     // ============================
//     if (!orderServeType) {
//       log.validation.failed('placeCashOrder', 'Missing orderServeType', {
//         reqId,
//         userId,
//       });
 
//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
//       log.request.completed(reqId, req.method, req.path, 400, duration);
 
//       return res.status(400).json({
//         success: false,
//         message: "orderServeType is required",
//       });
//     }
 
//     // ============================
//     // VALIDATION: WhatsApp Notification
//     // ============================
//     if (notificationMethod === "whatsapp") {
//       if (!customerPhone) {
//         log.validation.failed('placeCashOrder', 'Phone number required for WhatsApp', {
//           reqId,
//           userId,
//         });
 
//         const duration = Date.now() - startTime;
//         log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
//         log.request.completed(reqId, req.method, req.path, 400, duration);
 
//         return res.status(400).json({
//           success: false,
//           message: "Phone number required for WhatsApp notification",
//         });
//       }
 
//       if (!/^\d{10}$/.test(customerPhone)) {
//         log.validation.failed('placeCashOrder', 'Invalid phone number format', {
//           reqId,
//           userId,
//         });
 
//         const duration = Date.now() - startTime;
//         log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
//         log.request.completed(reqId, req.method, req.path, 400, duration);
 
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
 
//     log.info("Order ID generated", {
//       event: 'order_id_generated',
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
//       log.warn("Cart lock acquisition failed", {
//         event: 'cart_lock_failed',
//         reqId,
//         userId,
//         userType,
//       });
 
//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'cart_locked' });
//       log.request.completed(reqId, req.method, req.path, 409, duration);
 
//       return res.status(409).json({
//         success: false,
//         message: "Another order is already in progress",
//       });
//     }
 
//     log.info("Cart locked successfully", {
//       event: 'cart_locked',
//       userId,
//       userType,
//       orderId,
//       ttl: CART_LOCK_TTL,
//     });
 
//     // ============================
//     // FETCH CART
//     // ============================
//     // const cart = await getUserCart(userId, userType);
//     const cart = await getUserCart(userId, userType, tableId);
 
//     if (!cart || !cart.items || cart.items.length === 0) {
//       await unlockCart(userId, "cart_empty");
 
//       log.warn("Cart is empty", {
//         event: 'cart_empty',
//         reqId,
//         userId,
//       });
 
//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'cart_empty' });
//       log.request.completed(reqId, req.method, req.path, 400, duration);
 
//       return res.status(400).json({
//         success: false,
//         message: "Cart is empty",
//       });
//     }
 
//     const branchId = cart.branchId;
 
//     // ============================
//     // PREPARE JOB DATA
//     // ============================
//     const jobData = {
//       userId,
//       userType,
//       orderServeType,
//       paymentMethod: reqPaymentMethod === "upi" ? "upi" : "cash",
//       amountPaid: amountPaid || null,
//       branchId,
//       tableNumber: tableNumber || null,
//       notificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//       orderId,
//       tableId: tableId || null, 
//       reqId,
//       signature: crypto
//         .createHmac('sha256', CASH_ORDER_Q_SECRET)
//         .update(JSON.stringify({ orderId, userId, reqId }))
//         .digest('hex')
//     };
 
//     // ============================
//     // ADD TO QUEUE
//     // ============================
//     try {
//       await mainOrderQueue.add(jobData);
 
//       log.info("Cash order queued successfully", {
//         event: 'cash_order_queued',
//         reqId,
//         userId,
//         orderId,
//         orderType: "cash",
//         branchId,
//         notificationMethod: jobData.notificationMethod,
//       });
 
//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, orderId });
//       log.request.completed(reqId, req.method, req.path, 200, duration, { orderId });
 
//       return res.status(200).json({
//         success: true,
//         message: "Cash order queued successfully",
//         orderId: orderId,
//         paymentMethod: "cash",
//       });
//     } catch (queueError) {
//       await unlockCart(userId, "queue_error");
 
//       log.error("Failed to queue cash order", {
//         event: 'queue_order_failed',
//         reqId,
//         userId,
//         orderId,
//         error: queueError.message,
//         stack: queueError.stack,
//       });
 
//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'queue_error' });
//       log.request.completed(reqId, req.method, req.path, 500, duration, { 
//         error: queueError.message 
//       });
 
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
//       log.error("Failed to unlock cart after error", {
//         event: 'unlock_cart_failed',
//         error: unlockErr.message,
//       });
//     }
 
//     log.error("Cash order failed", {
//       event: 'cash_order_failed',
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });
 
//     const duration = Date.now() - startTime;
//     log.performance('placeCashOrder', duration, { reqId, result: 'exception' });
//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: err.message 
//     });
 
//     return res.status(500).json({
//       success: false,
//       message: "Server error while processing cash order",
//       error: err.message,
//     });
//   }
// };
 




























//working fine  this below code   upper code is testing o udhar feature 
// // ===================================
// // IMPORTS
// // ===================================
// import Redis from "ioredis";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import crypto from "crypto";
// import { log } from "../utility/winston-log-order.js";
// import redis from "../conf/redis-caching.js";
// import { customAlphabet } from "nanoid";

// // ===================================
// // REDIS SETUP
// // ===================================

// const CART_LOCK_TTL = 240;
// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET || crypto.randomBytes(32).toString('hex');

// // ===================================
// // ORDER ID GENERATOR
// // ===================================
// const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// const generateRandom16 = customAlphabet(ALPHABET, 16);

// const generateOrderId = () => {
//   const randomId = generateRandom16();

//   let alphabetSum = 0;
//   for (const ch of randomId) {
//     if (ch >= "A" && ch <= "Z") {
//       alphabetSum += ch.charCodeAt(0) - 64;
//     }
//   }

//   const ms = new Date().getMilliseconds() + 1;
//   const suffix = alphabetSum + ms;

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
//   log.info("Cart unlocked", {
//     event: 'cart_unlocked',
//     userId,
//     reason,
//   });
// };

// // ===================================
// // CONTROLLER: PLACE CASH ORDER
// // ===================================
// export const placeCashOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const {
//       orderServeType,
//       tableNumber,
//       notificationMethod,
//       customerPhone,
//     } = req.body;

//     const { userType, userId } = req.user;

//     log.request.started(reqId, req.method, req.path, { 
//       userId, 
//       userType, 
//       orderServeType 
//     });

//     log.info("Cash order initiated", {
//       event: 'cash_order_initiated',
//       reqId,
//       userId,
//       userType,
//       orderServeType,
//       notificationMethod,
//     });

//     // ============================
//     // VALIDATION: orderServeType
//     // ============================
//     if (!orderServeType) {
//       log.validation.failed('placeCashOrder', 'Missing orderServeType', {
//         reqId,
//         userId,
//       });

//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "orderServeType is required",
//       });
//     }

//     // ============================
//     // VALIDATION: WhatsApp Notification
//     // ============================
//     if (notificationMethod === "whatsapp") {
//       if (!customerPhone) {
//         log.validation.failed('placeCashOrder', 'Phone number required for WhatsApp', {
//           reqId,
//           userId,
//         });

//         const duration = Date.now() - startTime;
//         log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
//         log.request.completed(reqId, req.method, req.path, 400, duration);

//         return res.status(400).json({
//           success: false,
//           message: "Phone number required for WhatsApp notification",
//         });
//       }

//       if (!/^\d{10}$/.test(customerPhone)) {
//         log.validation.failed('placeCashOrder', 'Invalid phone number format', {
//           reqId,
//           userId,
//         });

//         const duration = Date.now() - startTime;
//         log.performance('placeCashOrder', duration, { reqId, result: 'validation_failed' });
//         log.request.completed(reqId, req.method, req.path, 400, duration);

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

//     log.info("Order ID generated", {
//       event: 'order_id_generated',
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
//       log.warn("Cart lock acquisition failed", {
//         event: 'cart_lock_failed',
//         reqId,
//         userId,
//         userType,
//       });

//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'cart_locked' });
//       log.request.completed(reqId, req.method, req.path, 409, duration);

//       return res.status(409).json({
//         success: false,
//         message: "Another order is already in progress",
//       });
//     }

//     log.info("Cart locked successfully", {
//       event: 'cart_locked',
//       userId,
//       userType,
//       orderId,
//       ttl: CART_LOCK_TTL,
//     });

//     // ============================
//     // FETCH CART
//     // ============================
//     const cart = await getUserCart(userId, userType);

//     if (!cart || !cart.items || cart.items.length === 0) {
//       await unlockCart(userId, "cart_empty");

//       log.warn("Cart is empty", {
//         event: 'cart_empty',
//         reqId,
//         userId,
//       });

//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'cart_empty' });
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Cart is empty",
//       });
//     }

//     const branchId = cart.branchId;

//     // ============================
//     // PREPARE JOB DATA
//     // ============================
//     const jobData = {
//       userId,
//       userType,
//       orderServeType,
//       paymentMethod: "cash",
//       branchId,
//       tableNumber: tableNumber || null,
//       notificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//       orderId,
//       reqId,
//       signature: crypto
//         .createHmac('sha256', CASH_ORDER_Q_SECRET)
//         .update(JSON.stringify({ orderId, userId, reqId }))
//         .digest('hex')
//     };

//     // ============================
//     // ADD TO QUEUE
//     // ============================
//     try {
//       await mainOrderQueue.add(jobData);

//       log.info("Cash order queued successfully", {
//         event: 'cash_order_queued',
//         reqId,
//         userId,
//         orderId,
//         orderType: "cash",
//         branchId,
//         notificationMethod: jobData.notificationMethod,
//       });

//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, orderId });
//       log.request.completed(reqId, req.method, req.path, 200, duration, { orderId });

//       return res.status(200).json({
//         success: true,
//         message: "Cash order queued successfully",
//         orderId: orderId,
//         paymentMethod: "cash",
//       });
//     } catch (queueError) {
//       await unlockCart(userId, "queue_error");

//       log.error("Failed to queue cash order", {
//         event: 'queue_order_failed',
//         reqId,
//         userId,
//         orderId,
//         error: queueError.message,
//         stack: queueError.stack,
//       });

//       const duration = Date.now() - startTime;
//       log.performance('placeCashOrder', duration, { reqId, result: 'queue_error' });
//       log.request.completed(reqId, req.method, req.path, 500, duration, { 
//         error: queueError.message 
//       });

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
//       log.error("Failed to unlock cart after error", {
//         event: 'unlock_cart_failed',
//         error: unlockErr.message,
//       });
//     }

//     log.error("Cash order failed", {
//       event: 'cash_order_failed',
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });

//     const duration = Date.now() - startTime;
//     log.performance('placeCashOrder', duration, { reqId, result: 'exception' });
//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: err.message 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Server error while processing cash order",
//       error: err.message,
//     });
//   }
// };


































//old very old 

// // ===================================
// // IMPORTS
// // ===================================
// import Redis from "ioredis";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import crypto from "crypto";
// import logger from "../utility/winston-log-order.js";
// import redis from "../conf/redis-caching.js";
// import { customAlphabet } from "nanoid";

// // ===================================
// // REDIS SETUP
// // ===================================

// const CART_LOCK_TTL = 240;
// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET || crypto.randomBytes(32).toString('hex');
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
// // CONTROLLER: PLACE CASH ORDER
// // ===================================
// export const placeCashOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     // ============================
//     // EXTRACT DATA FROM REQUEST
//     // ============================
//     const {
//       orderServeType,
//       tableNumber,
//       notificationMethod,
//       customerPhone,
//     } = req.body;

//     // userId & userType come from middleware
//     const { userType, userId } = req.user;

//     logger.info({
//       message: "Cash order initiated",
//       reqId,
//       userId,
//       userType,
//       orderServeType,
//       notificationMethod,
//     });

//     // ============================
//     // VALIDATION: orderServeType
//     // ============================
//     if (!orderServeType) {
//       logger.warn({
//         message: "Validation failed",
//         reqId,
//         userId,
//         detail: "Missing orderServeType",
//       });
//       const duration = Date.now() - startTime;
//       console.log(`[TIMING] placeCashOrder failed (validation) in ${duration} ms`);
//       return res.status(400).json({
//         success: false,
//         message: "orderServeType is required",
//       });
//     }

//     // ============================
//     // VALIDATION: WhatsApp Notification
//     // ============================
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
//           `[TIMING] placeCashOrder failed (missing phone) in ${duration} ms`,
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
//           `[TIMING] placeCashOrder failed (invalid phone) in ${duration} ms`,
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
//         `[TIMING] placeCashOrder failed (cart locked) in ${duration} ms`,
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
//       orderId,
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
//       console.log(`[TIMING] placeCashOrder failed (cart empty) in ${duration} ms`);
//       return res.status(400).json({
//         success: false,
//         message: "Cart is empty",
//       });
//     }

//     const branchId = cart.branchId;

//     // ============================
//     // PREPARE JOB DATA (NO SNAPSHOT)
//     // Add at top with imports
//      // ============================
    
//     // const jobData = {
//     //   userId,
//     //   userType,
//     //   orderServeType,
//     //   paymentMethod: "cash",
//     //   branchId,
//     //   tableNumber: tableNumber || null,
//     //   notificationMethod: notificationMethod || "paper",
//     //   customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//     //   orderId,
//     //   reqId,
//     // };
// const jobData = {
//   userId,
//   userType,
//   orderServeType,
//   paymentMethod: "cash",
//   branchId,
//   tableNumber: tableNumber || null,
//   notificationMethod: notificationMethod || "paper",
//   customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//   orderId,
//   reqId,
//   // Add signature
//   signature: crypto
//    .createHmac('sha256', CASH_ORDER_Q_SECRET)
//     .update(JSON.stringify({ orderId, userId, reqId }))
//     .digest('hex')
// };

//     // ============================
//     // ADD TO QUEUE
//     // ============================
//     try {
//       await mainOrderQueue.add(jobData);

//       logger.info({
//         message: "Cash order queued successfully",
//         reqId,
//         userId,
//         orderId,
//         orderType: "cash",
//         branchId,
//         notificationMethod: jobData.notificationMethod,
//       });

//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeCashOrder success (order queued) in ${duration} ms`,
//       );

//       return res.status(200).json({
//         success: true,
//         message: "Cash order queued successfully",
//         orderId: orderId,
//         paymentMethod: "cash",
//       });
//     } catch (queueError) {
//       await unlockCart(userId, "queue_error");

//       logger.error({
//         message: "Failed to queue cash order",
//         reqId,
//         userId,
//         orderId,
//         error: queueError.message,
//         stack: queueError.stack,
//       });

//       const duration = Date.now() - startTime;
//       console.log(`[TIMING] placeCashOrder queue error in ${duration} ms`);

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
//       message: "Cash order failed",
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });
//     const duration = Date.now() - startTime;
//     console.log(`[TIMING] placeCashOrder error (exception) in ${duration} ms`);
//     return res.status(500).json({
//       success: false,
//       message: "Server error while processing cash order",
//       error: err.message,
//     });
//   }
// };