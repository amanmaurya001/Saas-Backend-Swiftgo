// // ===================================
// // IMPORTS
// // ===================================
// import Redis from "ioredis";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import { pendingOrderQueue } from "../queue/pending-payment-queue.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import PendingOrder from "../models/mod-pending-orders.js";
// import crypto from "crypto";
// import logger from "../utility/winston-log-order.js";
// import { customAlphabet } from "nanoid";

// // ===================================
// // REDIS SETUP
// // ===================================
// const redis = new Redis({ host: "127.0.0.1", port: 6379 });
// const CART_LOCK_TTL = 240;

// // ===================================
// // ORDER ID GENERATOR
// // ===================================
// const generateOrderId = customAlphabet(
//   "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
//   12,
// );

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
// // CONTROLLER: PLACE ORDER
// // ===================================
// export const placeOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   if (req.body?.body && req.body?.user) {
//     req.user = req.body.user;
//     req.body = req.body.body;
//   }

//   try {
//     const {
//       orderServeType,
//       paymentMethod,
//       tableNumber,
//       notificationMethod,
//       customerPhone,
//     } = req.body;
//     const { userType, userId } = req.user;

//     const idempotencyKey =
//       req.headers["x-idempotency-key"] || req.body.idempotencyKey;

//     // ============================
//     // IDEMPOTENCY KEY VALIDATION (Only for online)
//     // ============================
//     if (paymentMethod === "online" && idempotencyKey) {
//       const uuidV4Regex =
//         /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

//       if (!uuidV4Regex.test(idempotencyKey)) {
//         logger.warn({
//           message: "Place-order: Invalid idempotency key format",
//           reqId,
//           userId,
//           idempotencyKey: idempotencyKey.substring(0, 10) + "...",
//         });
//         const duration = Date.now() - startTime;
//         console.log(
//           `[TIMING] placeOrder failed (invalid idempotency key) in ${duration} ms`,
//         );
//         return res.status(400).json({
//           success: false,
//           message: "Invalid idempotency key format. Must be a valid UUID v4.",
//         });
//       }
//     }

//     // ============================
//     // IDEMPOTENCY CHECK (Only for online)
//     // ============================
//     if (paymentMethod === "online" && idempotencyKey) {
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
//             `[TIMING] placeOrder idempotent response in ${duration} ms`,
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
//     if (!orderServeType || !paymentMethod) {
//       logger.warn({
//         message: "Place-order: Validation failed",
//         reqId,
//         userId,
//         detail: "Missing serveType or paymentMethod",
//       });
//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOrder failed early (validation) in ${duration} ms`,
//       );
//       return res.status(400).json({
//         success: false,
//         message: "Missing serveType or paymentMethod",
//       });
//     }

//     if (notificationMethod === "whatsapp") {
//       if (!customerPhone) {
//         logger.warn({
//           message: "Place-order: Validation failed",
//           reqId,
//           userId,
//           detail: "Phone number required for WhatsApp notification",
//         });
//         const duration = Date.now() - startTime;
//         console.log(
//           `[TIMING] placeOrder failed early (missing phone for WhatsApp) in ${duration} ms`,
//         );
//         return res.status(400).json({
//           success: false,
//           message: "Phone number required for WhatsApp notification",
//         });
//       }
//       if (!/^\d{10}$/.test(customerPhone)) {
//         logger.warn({
//           message: "Place-order: Validation failed",
//           reqId,
//           userId,
//           detail: "Phone number must be exactly 10 digits",
//         });
//         const duration = Date.now() - startTime;
//         console.log(
//           `[TIMING] placeOrder failed early (phone not 10 digits) in ${duration} ms`,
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
//         message: "Place-order: Cart lock acquisition failed",
//         reqId,
//         userId,
//         userType,
//         detail: "Another payment/order already in progress",
//       });
//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOrder failed (cart already locked) in ${duration} ms`,
//       );
//       return res.status(409).json({
//         success: false,
//         message: "Another payment/order is already in progress.",
//       });
//     }

//     logger.info({
//       message: "Cart locked (atomic)",
//       userId,
//       userType,
//       orderId: orderId,
//       ttl: CART_LOCK_TTL,
//     });

//     // ============================
//     // FETCH CART
//     // ============================
//     const cart = (await getUserCart(userId, userType)) || {
//       items: [],
//       branchId: null,
//     };

//     if (!cart.items.length) {
//       await unlockCart(userId, "cart_empty");

//       logger.warn({
//         message: "Place-order: Validation failed",
//         reqId,
//         userId,
//         detail: "Cart is empty",
//       });
//       const duration = Date.now() - startTime;
//       console.log(`[TIMING] placeOrder failed (cart empty) in ${duration} ms`);
//       return res.status(400).json({
//         success: false,
//         message: "Cart is empty",
//       });
//     }

//     const branchId = cart.branchId;

//     // ============================
//     // CART SNAPSHOT
//     // ============================
//     const cartSnapshot = cart.items.map((i) => ({
//       productId: i.productId,
//       name: i.name,
//       variantName: i.variantName,
//       qty: i.qty,
//       price: i.price,
//       note: i.note || "",
//       image: i.image || "",
//     }));

//     // ============================
//     // CASH ORDER - MINIMAL JOB DATA
//     // ============================
//     if (paymentMethod === "cash") {
//       const jobData = {
//         userId,
//         userType,
//         orderServeType,
//         paymentMethod: "cash",
//         cartItems: cartSnapshot,
//         branchId,
//         tableNumber: tableNumber || null,
//         notificationMethod: notificationMethod || "paper",
//         customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//         orderId,
//       };

//       await mainOrderQueue.add(jobData);

//       logger.info({
//         message: "Place-order: Cash order queued",
//         reqId,
//         userId,
//         orderId,
//         orderType: "cash",
//         items: cartSnapshot.length,
//         branchId,
//       });

//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOrder success (cash order queued) in ${duration} ms`,
//       );

//       return res.status(200).json({
//         success: true,
//         message: "Cash order queued successfully",
//         orderId: orderId,
//         paymentMethod: "cash",
//       });
//     }

//     // ============================
//     // ONLINE ORDER - QUEUE JOB
//     // ============================
//     try {
//       const jobData = {
//         userId,
//         userType,
//         orderServeType,
//         paymentMethod: "online",
//         cartItems: cartSnapshot,
//         branchId,
//         tableNumber: tableNumber || null,
//         notificationMethod: notificationMethod || "paper",
//         customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
//         orderId: orderId,
//         idempotencyKey: idempotencyKey || null,
//         reqId,
//       };

//       await pendingOrderQueue.add(jobData);
      
//       console.log(`✅ ONLINE ORDER ADDED TO QUEUE - Order ID: ${orderId}`);

//       logger.info({
//         message: "Place-order: Online order queued",
//         reqId,
//         userId,
//         orderId: orderId,
//         orderType: "online",
//         items: cartSnapshot.length,
//         branchId,
//       });

//       const duration = Date.now() - startTime;
//       console.log(
//         `[TIMING] placeOrder success (online order queued) in ${duration} ms`,
//       );

//       return res.status(200).json({
//         success: true,
//         message: "Payment processing started",
//         orderId: orderId,
//         paymentMethod: "online",
//       });
//     } catch (queueError) {
//       await unlockCart(userId, "queue_error");

//       logger.error({
//         message: "Failed to queue online order",
//         reqId,
//         userId,
//         orderId: orderId,
//         error: queueError.message,
//       });

//       const duration = Date.now() - startTime;
//       console.log(`[TIMING] placeOrder queue error in ${duration} ms`);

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
//       message: "Place-order: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });
//     const duration = Date.now() - startTime;
//     console.log(`[TIMING] placeOrder error (exception) in ${duration} ms`);
//     return res.status(500).json({
//       success: false,
//       message: "Server error while processing order",
//       error: err.message,
//     });
//   }
// };



// // // ===================================
// // // IMPORTS
// // // ===================================
// // import Redis from "ioredis";
// // import { mainOrderQueue } from "../queue/order-queue.js";
// // import { pendingOrderQueue } from "../queue/pending-payment-queue.js";
// // import AdminCart from "../models/mod-admincart.js";
// // import StaffCart from "../models/mod-staffCart.js";
// // import GuestCart from "../models/mod-guestCart.js";
// // import PendingOrder from "../models/mod-pending-orders.js";
// // import pool from "../data-source.js";
// // import crypto from "crypto";
// // import logger from "../utility/winston-log-order.js";
// // import { customAlphabet } from "nanoid";

// // // ===================================
// // // REDIS SETUP
// // // ===================================
// // const redis = new Redis({ host: "127.0.0.1", port: 6379 });
// // const CART_LOCK_TTL = 240;

// // // ===================================
// // // ORDER ID GENERATOR
// // // ===================================
// // const generateOrderId = customAlphabet(
// //   "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
// //   12,
// // );

// // // ===================================
// // // HELPERS
// // // ===================================
// // const getUserCart = async (userId, userType) =>
// //   userType === "admin"
// //     ? await AdminCart.findOne({ adminId: userId })
// //     : userType === "employee"
// //       ? await StaffCart.findOne({ staffId: userId })
// //       : await GuestCart.findOne({ guestId: userId });

// // const unlockCart = async (userId, userType, reason = "manual") => {
// //   await redis.del(`cart:lock:${userType}:${userId}`);
// //   logger.info({
// //     message: "Cart unlocked",
// //     userId,
// //     userType,
// //     reason,
// //   });
// // };

// // // ===================================
// // // CONTROLLER: PLACE ORDER
// // // ===================================
// // export const placeOrder = async (req, res) => {
// //   const startTime = Date.now();
// //   const reqId = crypto.randomBytes(6).toString("hex");

// //   if (req.body?.body && req.body?.user) {
// //     req.user = req.body.user;
// //     req.body = req.body.body;
// //   }

// //   try {
// //     const {
// //       orderServeType,
// //       paymentMethod,
// //       tableNumber,
// //       notificationMethod,
// //       customerPhone,
// //     } = req.body;
// //     const { userType, userId } = req.user;

// //     const idempotencyKey =
// //       req.headers["x-idempotency-key"] || req.body.idempotencyKey;

// //     // ============================
// //     // IDEMPOTENCY KEY VALIDATION (Only for online)
// //     // ============================
// //     if (paymentMethod === "online" && idempotencyKey) {
// //       const uuidV4Regex =
// //         /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// //       if (!uuidV4Regex.test(idempotencyKey)) {
// //         logger.warn({
// //           message: "Place-order: Invalid idempotency key format",
// //           reqId,
// //           userId,
// //           idempotencyKey: idempotencyKey.substring(0, 10) + "...",
// //         });
// //         const duration = Date.now() - startTime;
// //         console.log(
// //           `[TIMING] placeOrder failed (invalid idempotency key) in ${duration} ms`,
// //         );
// //         return res.status(400).json({
// //           success: false,
// //           message: "Invalid idempotency key format. Must be a valid UUID v4.",
// //         });
// //       }
// //     }

// //     // ============================
// // // IDEMPOTENCY CHECK (Only for online)
// // // ============================
// // if (paymentMethod === "online" && idempotencyKey) {
// //   const existingOrder = await PendingOrder.findOne({
// //     "billingDetails.idempotencyKey": idempotencyKey,
// //   });

// //   if (existingOrder && existingOrder.rawPaymentResponse) {
// //     const hasError = existingOrder.rawPaymentResponse.error;
// //     const hasValidPaymentData =
// //       existingOrder.rawPaymentResponse.razorpayOrderId;

// //     if (hasError && !hasValidPaymentData) {
// //       logger.info({
// //         message: "Idempotency: Previous attempt failed, allowing retry",
// //         reqId,
// //         userId,
// //         idempotencyKey,
// //         orderId: existingOrder.orderId,
// //         previousError: existingOrder.rawPaymentResponse.error,
// //       });

// //       await PendingOrder.deleteOne({ orderId: existingOrder.orderId });
// //     } else if (hasValidPaymentData) {
// //       logger.info({
// //         message: "Idempotency: Returning cached response",
// //         reqId,
// //         userId,
// //         idempotencyKey,
// //         orderId: existingOrder.orderId,
// //       });

// //       const duration = Date.now() - startTime;
// //       console.log(
// //         `[TIMING] placeOrder idempotent response in ${duration} ms`,
// //       );

// //       return res.status(200).json({
// //         success: true,
// //         orderId: existingOrder.orderId,
// //         paymentMethod: "online",
// //         openSDK: true
// //       });
// //     }
// //   }
// // }
// //     // ============================
// //     // VALIDATION
// //     // ============================
// //     if (!orderServeType || !paymentMethod) {
// //       logger.warn({
// //         message: "Place-order: Validation failed",
// //         reqId,
// //         userId,
// //         detail: "Missing serveType or paymentMethod",
// //       });
// //       const duration = Date.now() - startTime;
// //       console.log(
// //         `[TIMING] placeOrder failed early (validation) in ${duration} ms`,
// //       );
// //       return res.status(400).json({
// //         success: false,
// //         message: "Missing serveType or paymentMethod",
// //       });
// //     }

// //     if (notificationMethod === "whatsapp") {
// //       if (!customerPhone) {
// //         logger.warn({
// //           message: "Place-order: Validation failed",
// //           reqId,
// //           userId,
// //           detail: "Phone number required for WhatsApp notification",
// //         });
// //         const duration = Date.now() - startTime;
// //         console.log(
// //           `[TIMING] placeOrder failed early (missing phone for WhatsApp) in ${duration} ms`,
// //         );
// //         return res.status(400).json({
// //           success: false,
// //           message: "Phone number required for WhatsApp notification",
// //         });
// //       }
// //       if (!/^\d{10}$/.test(customerPhone)) {
// //         logger.warn({
// //           message: "Place-order: Validation failed",
// //           reqId,
// //           userId,
// //           detail: "Phone number must be exactly 10 digits",
// //         });
// //         const duration = Date.now() - startTime;
// //         console.log(
// //           `[TIMING] placeOrder failed early (phone not 10 digits) in ${duration} ms`,
// //         );
// //         return res.status(400).json({
// //           success: false,
// //           message: "Phone number must be exactly 10 digits",
// //         });
// //       }
// //     }

// //     // ============================
// //     // GENERATE ORDER ID
// //     // ============================
// //     const orderId = `${generateOrderId()}`;

// //     // ============================
// //     // ATOMIC CART LOCK
// //     // ============================
// //     const lockKey = `cart:lock:${userType}:${userId}`;
// //     const lockAcquired = await redis.set(
// //       lockKey,
// //       orderId,
// //       "NX",
// //       "EX",
// //       CART_LOCK_TTL,
// //     );

// //     if (!lockAcquired) {
// //       logger.warn({
// //         message: "Place-order: Cart lock acquisition failed",
// //         reqId,
// //         userId,
// //         userType,
// //         detail: "Another payment/order already in progress",
// //       });
// //       const duration = Date.now() - startTime;
// //       console.log(
// //         `[TIMING] placeOrder failed (cart already locked) in ${duration} ms`,
// //       );
// //       return res.status(409).json({
// //         success: false,
// //         message: "Another payment/order is already in progress.",
// //       });
// //     }

// //     logger.info({
// //       message: "Cart locked (atomic)",
// //       userId,
// //       userType,
// //       orderId: orderId,
// //       ttl: CART_LOCK_TTL,
// //     });

// //     // ============================
// //     // FETCH CART
// //     // ============================
// //     const cart = (await getUserCart(userId, userType)) || {
// //       items: [],
// //       branchId: null,
// //     };

// //     if (!cart.items.length) {
// //       await unlockCart(userId, userType, "cart_empty");

// //       logger.warn({
// //         message: "Place-order: Validation failed",
// //         reqId,
// //         userId,
// //         detail: "Cart is empty",
// //       });
// //       const duration = Date.now() - startTime;
// //       console.log(`[TIMING] placeOrder failed (cart empty) in ${duration} ms`);
// //       return res.status(400).json({
// //         success: false,
// //         message: "Cart is empty",
// //       });
// //     }

// //     const branchId = cart.branchId;

// //     // ============================
// //     // CART SNAPSHOT
// //     // ============================
// //     const cartSnapshot = cart.items.map((i) => ({
// //       productId: i.productId,
// //       name: i.name,
// //       variantName: i.variantName,
// //       qty: i.qty,
// //       price: i.price,
// //       note: i.note || "",
// //       image: i.image || "",
// //     }));

// //     // ============================
// //     // CASH ORDER - MINIMAL JOB DATA (UNCHANGED)
// //     // ============================
// //     if (paymentMethod === "cash") {
// //       const jobData = {
// //         userId,
// //         userType,
// //         orderServeType,
// //         paymentMethod: "cash",
// //         cartItems: cartSnapshot,
// //         branchId,
// //         tableNumber: tableNumber || null,
// //         notificationMethod: notificationMethod || "paper",
// //         customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
// //         orderId,
// //       };

// //       await mainOrderQueue.add(jobData);

// //       logger.info({
// //         message: "Place-order: Cash order queued",
// //         reqId,
// //         userId,
// //         orderId,
// //         orderType: "cash",
// //         items: cartSnapshot.length,
// //         branchId,
// //       });

// //       const duration = Date.now() - startTime;
// //       console.log(
// //         `[TIMING] placeOrder success (cash order queued) in ${duration} ms`,
// //       );

// //       return res.status(200).json({
// //         success: true,
// //         message: "Cash order queued successfully",
// //         orderId: orderId,
// //         paymentMethod: "cash",
// //       });
// //     }

// //     // ============================
// //     // ONLINE ORDER - QUEUE JOB (NO DB SAVE)
// //     // ============================
// //     try {
// //       const jobData = {
// //         userId,
// //         userType,
// //         orderServeType,
// //         paymentMethod: "online",
// //         cartItems: cartSnapshot,
// //         branchId,
// //         tableNumber: tableNumber || null,
// //         notificationMethod: notificationMethod || "paper",
// //         customerPhone: notificationMethod === "whatsapp" ? customerPhone : null,
// //         orderId: orderId,
// //         idempotencyKey: idempotencyKey || null,
// //         reqId,
// //       };

// //       // ✅ Just add to queue - NO DB SAVE HERE
// //       await pendingOrderQueue.add(jobData);
      
// //       console.log(`✅ ONLINE ORDER ADDED TO QUEUE - Order ID: ${orderId}`);

// //       logger.info({
// //         message: "Place-order: Online order queued",
// //         reqId,
// //         userId,
// //         orderId: orderId,
// //         orderType: "online",
// //         items: cartSnapshot.length,
// //         branchId,
// //       });

// //       const duration = Date.now() - startTime;
// //       console.log(
// //         `[TIMING] placeOrder success (online order queued) in ${duration} ms`,
// //       );

// //       return res.status(200).json({
// //         success: true,
// //         message: "Payment processing started",
// //         orderId: orderId,
// //         paymentMethod: "online",
// //         openSDK: true,
// //       });
// //     } catch (queueError) {
// //       await unlockCart(userId, userType, "queue_error");

// //       logger.error({
// //         message: "Failed to queue online order",
// //         reqId,
// //         userId,
// //         orderId: orderId,
// //         error: queueError.message,
// //       });

// //       const duration = Date.now() - startTime;
// //       console.log(`[TIMING] placeOrder queue error in ${duration} ms`);

// //       return res.status(500).json({
// //         success: false,
// //         message: "Failed to queue order for processing",
// //         error: queueError.message,
// //       });
// //     }
// //   } catch (err) {
// //     // Unlock cart on any error
// //     try {
// //       if (req.user?.userId && req.user?.userType) {
// //         await unlockCart(req.user.userId, req.user.userType, "exception_error");
// //       }
// //     } catch (unlockErr) {
// //       logger.error({
// //         message: "Failed to unlock cart after error",
// //         error: unlockErr.message,
// //       });
// //     }

// //     logger.error({
// //       message: "Place-order: Failed",
// //       reqId,
// //       error: err.message,
// //       stack: err.stack,
// //     });
// //     const duration = Date.now() - startTime;
// //     console.log(`[TIMING] placeOrder error (exception) in ${duration} ms`);
// //     return res.status(500).json({
// //       success: false,
// //       message: "Server error while processing order",
// //       error: err.message,
// //     });
// //   }
// // };