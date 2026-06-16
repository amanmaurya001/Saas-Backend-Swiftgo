// ===================================================================================================
// WORKER: pending-order-worker.js (WITH SECURITY)
// ===================================================================================================

import dotenv from "dotenv";
import axios from "axios";
import { savedpendingorderQueue } from "../queue/pending-payment-queue.js";
import PendingOrder from "../models/mod-pending-orders.js";
import Payment from "../models/mod-payment.js";
import AdminCart from "../models/mod-admincart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import pool from "../data-source.js";
import crypto from "crypto";
import { redisClient as redis } from "../config/redis.js";
import { log } from "../utility/winston-log-worker.js";

dotenv.config();

// ===================================
// CONSTANTS
// ===================================
const PAYMENT_SERVICE_URL = process.env.PAYMENT_SERVICE_URL;
const PAYMENT_TIMEOUT = 10000;
const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET;

// ===================================
// SECURITY HELPER FUNCTION
// ===================================
function createSecureHeaders(orderId, amount, idempotencyKey) {
  const timestamp = Date.now();
  
  const dataToSign = `${timestamp}:${orderId}:${amount}`;
  const signature = crypto
    .createHmac('sha256', INTERNAL_API_SECRET)
    .update(dataToSign)
    .digest('hex');
  
  return {
    'Content-Type': 'application/json',
    'X-Internal-Secret': INTERNAL_API_SECRET,
    'X-Signature': signature,
    'X-Timestamp': timestamp.toString(),
    'idempotency-key': idempotencyKey || `${orderId}-${timestamp}`
  };
}

// ===================================
// HELPER FUNCTIONS
// ===================================
async function unlockCart(userId, userType, reason = "manual") {
  try {
    await redis.del(`cart:lock:${userId}`);
    log.info("Cart unlocked", { userId, userType, reason });
  } catch (err) {
    log.error("Cart unlock failed", {
      userId,
      userType,
      reason,
      errorMessage: err.message
    });
  }
}

async function emitRazorpayEvent(orderId, success, jobId, reqId) {
  const data = {
    event: "razorpay:update",
    orderId,
    success,
    timestamp: new Date(),
  };

  try {
    await redis.publish("RAZORPAY_EVENT", JSON.stringify(data));
    log.info("Razorpay event published", { jobId, orderId, success, reqId });
  } catch (err) {
    log.error("Failed to publish razorpay event", { 
      jobId, 
      orderId, 
      errorMessage: err.message,
      reqId 
    });
  }
}

const getBranchDetails = async (branchId, reqId) => {
  try {
    const result = await pool.query(
      `SELECT 
        branch_name, 
        address,
        CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
        CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
      FROM branches 
      WHERE branch_id = $1`,
      [branchId],
    );

    if (result.rows.length > 0) {
      return {
        branchName: result.rows[0].branch_name,
        address: result.rows[0].address || "",
        gstNumber: result.rows[0].gst_number,
        fssaiLicenseNo: result.rows[0].fssai_license_no,
      };
    }

    return null;
  } catch (err) {
    log.error("getBranchDetails failed", {
      branchId,
      errorMessage: err.message,
      errorStack: err.stack,
      reqId
    });
    return null;
  }
};

const getUserName = async (userId, userType, reqId) => {
  let userName = null;

  if (userType === "admin") {
    try {
      const userResult = await pool.query(
        "SELECT name FROM users WHERE customer_id = $1",
        [userId],
      );
      userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
    } catch (err) {
      log.error("Failed to fetch admin name", {
        userId,
        errorMessage: err.message,
        reqId
      });
    }
  } else if (userType === "employee") {
    try {
      const staffResult = await pool.query(
        "SELECT staff_name FROM branch_staff WHERE staff_id = $1",
        [userId],
      );
      userName = staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
    } catch (err) {
      log.error("Failed to fetch employee name", {
        userId,
        errorMessage: err.message,
        reqId
      });
    }
  }

  return userName;
};

const maskPhone = (phone) => {
  if (!phone || phone.length < 4) return "****";
  return `^^^^^^${phone.slice(-4)}`;
};

function encryptPhone(phone) {
  if (!phone) return null;
  
  const algorithm = 'aes-256-cbc';
  const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, 'hex');
  const iv = crypto.randomBytes(16);
  
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(phone, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  return `${iv.toString('hex')}:${encrypted}`;
}

const handleDelayedPaymentResponse = async (paymentPromise, orderId, reqId) => {
  try {
    const paymentRes = await paymentPromise;

    const pendingOrder = await PendingOrder.findOne({ orderId });

    if (pendingOrder && !pendingOrder.rawPaymentResponse) {
      pendingOrder.rawPaymentResponse = paymentRes.data;
      await pendingOrder.save();

      log.info("Delayed payment response saved", {
        reqId,
        orderId,
        delay: "after_timeout",
      });
    } else if (pendingOrder && pendingOrder.rawPaymentResponse) {
      log.info("Delayed payment response already saved", {
        reqId,
        orderId,
      });
    }
  } catch (err) {
    const pendingOrder = await PendingOrder.findOne({ orderId });

    if (
      pendingOrder &&
      (!pendingOrder.rawPaymentResponse ||
        pendingOrder.rawPaymentResponse.error === "PAYMENT_TIMEOUT")
    ) {
      pendingOrder.rawPaymentResponse = {
        error: err.response?.data || err.message,
        status: err.response?.status,
        timestamp: new Date(),
        delayed: true,
      };
      await pendingOrder.save();

      log.error("Delayed payment error saved", {
        reqId,
        orderId,
        errorMessage: err.message,
      });
    }
  }
};

// ===================================
// MAIN WORKER PROCESSOR
// ===================================
savedpendingorderQueue.process(async (job) => {
  const startTime = Date.now();

  const {
    userId,
    userType,
    orderServeType,
    paymentMethod,
    branchId,
    tableNumber,
    notificationMethod,
    customerPhone,
    orderId,
    idempotencyKey,
    reqId,
    secretKey
  } = job.data;

  log.info("Pending order job started", {
    jobId: job.id,
    userId,
    userType,
    branchId,
    orderId,
    reqId
  });

  let pendingOrder = null;

  try {
    // ============================
    // STEP 1: SECRET KEY VALIDATION
    // ============================
    if (secretKey !== process.env.PENDING_ONLINE_ORDER_Q) {
      log.error("Secret key validation failed", {
        jobId: job.id,
        orderId,
        userId,
        reqId
      });
      await unlockCart(userId, userType, "secret_key_failed");
      await emitRazorpayEvent(orderId, false, job.id, reqId);
      throw new Error("Invalid secret key - Unauthorized access");
    }

    log.info("Secret key validated", {
      jobId: job.id,
      orderId,
      reqId
    });

    // ============================
    // STEP 2: FETCH & VALIDATE CART
    // ============================
    const CartModel = userType === "admin" ? AdminCart : 
                      userType === "employee" ? StaffCart : GuestCart;
    
    const cartQuery = userType === "admin" ? { adminId: userId } :
                      userType === "employee" ? { staffId: userId } :
                      { guestId: userId };
    
    const cart = await CartModel.findOne(cartQuery);

    if (!cart || !cart.items || cart.items.length === 0) {
      log.error("Cart validation failed", {
        jobId: job.id,
        orderId,
        userId,
        userType,
        reason: "cart_empty",
        reqId
      });
      await unlockCart(userId, userType, "cart_empty");
      await emitRazorpayEvent(orderId, false, job.id, reqId);
      throw new Error("Cart is empty");
    }

    const cartItems = cart.items.map((i) => ({
      productId: i.productId,
      name: i.name,
      variantName: i.variantName,
      qty: i.qty,
      price: i.price,
      note: i.note || "",
      image: i.image || "",
    }));

    log.info("Cart fetched successfully", {
      jobId: job.id,
      orderId,
      itemCount: cartItems.length,
      reqId
    });

    // ============================
    // STEP 3: FETCH BRANCH DETAILS
    // ============================
    const branchDetails = await getBranchDetails(branchId, reqId);

    if (!branchDetails || !branchDetails.branchName) {
      log.error("Branch fetch failed", {
        jobId: job.id,
        orderId,
        branchId,
        reqId
      });
      await unlockCart(userId, userType, "branch_fetch_failed");
      await emitRazorpayEvent(orderId, false, job.id, reqId);
      throw new Error("Failed to fetch branch details");
    }

    log.info("Branch details fetched", {
      jobId: job.id,
      branchId,
      branchName: branchDetails.branchName,
      reqId
    });

    // ============================
    // STEP 4: FETCH USER & CALCULATE BILLING
    // ============================
    const userName = await getUserName(userId, userType, reqId);

    const subtotal = cartItems.reduce((sum, i) => sum + i.price * i.qty, 0);
    const cgst = parseFloat((subtotal * 0.025).toFixed(2));
    const sgst = parseFloat((subtotal * 0.025).toFixed(2));
    const total = parseFloat((subtotal + cgst + sgst).toFixed(2));

    log.info("Billing calculated", {
      jobId: job.id,
      orderId,
      subtotal,
      cgst,
      sgst,
      total,
      userName,
      reqId
    });

    // ============================
    // STEP 5: CREATE PENDING ORDER
    // ============================
    const now = new Date();
    const pendingOrderData = {
      orderId,
      date: now,
      time: now.toTimeString().split(' ')[0],
      orderStatus: "payment_pending",
      orderServeType,
      orderNotificationMethod: notificationMethod || "paper",
      customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
      tableNo: tableNumber || null,
      branch: {
        branchId,
        branchName: branchDetails.branchName,
        address: branchDetails.address || "",
        gstNumber: branchDetails.gstNumber,
        fssaiLicenseNo: branchDetails.fssaiLicenseNo,
      },
      
      billingDetails: {
        subtotal,
        foodTax: cgst + sgst,
        foodTaxRate: 5,
        platformFee: 0,
        convenienceFee: 0,
        convenienceFeeRate: 1.5,
        serviceChargeTax: 0,
        serviceChargeTaxRate: 0,
        discount: 0,
        roundOff: 0,
        total,
        paymentMethod: "online",
        paymentStatus: "pending",
        transactionId: null,
        idempotencyKey: idempotencyKey || null,
      },
      
      items: cartItems.map((item) => ({
        productId: item.productId,
        productName: item.name,
        img: item.image || "",
        quantity: item.qty,
        price: item.price,
        totalPrice: item.price * item.qty,
        customerNote: item.note || "",
        status: "pending",
      })),
      
      itemsTotalCount: cartItems.length,
      itemsCompletedCount: 0,
      
      statusHistory: [{
        status: "payment_pending",
        timestamp: now,
      }],
      
      createdBy: {
        role: userType === "admin" ? "admin" : userType === "employee" ? "staff" : "guest",
        name: userName,
      },
      
      userInfo: {
        userId,
        userType,
      },
      
      rawPaymentResponse: null,
    };

    pendingOrder = await PendingOrder.findOneAndUpdate(
      { orderId },
      { $setOnInsert: pendingOrderData },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      },
    );

    log.info("Pending order created successfully", {
      jobId: job.id,
      orderId,
      branchId,
      total,
      orderStatus: "payment_pending",
      notificationMethod: notificationMethod || "paper",
      reqId
    });

    // ============================
    // STEP 6: CREATE SECURE HEADERS
    // ============================
    const secureHeaders = createSecureHeaders(orderId, total, idempotencyKey);

    if (!secureHeaders || !secureHeaders['X-Signature']) {
      log.error("Signature creation failed", {
        jobId: job.id,
        orderId,
        reqId
      });
      await unlockCart(userId, userType, "signature_failed");
      await emitRazorpayEvent(orderId, false, job.id, reqId);
      throw new Error("Failed to create secure headers - signature failed");
    }

    log.info("Secure headers created", {
      jobId: job.id,
      orderId,
      reqId
    });

    // ============================
    // STEP 7: CALL PAYMENT SERVICE
    // ============================
    const paymentPromise = axios.post(
      PAYMENT_SERVICE_URL,
      {
        userId,
        amount: total,
        currency: "INR",
        metadata: {
          orderId,
          branchId: branchId,
          branchName: branchDetails.branchName,
          orderServeType,
          userType,
          userId,
          tableNumber: tableNumber || null,
          notificationMethod: notificationMethod || "paper",
          customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
        },
      },
      {
        headers: secureHeaders,
        timeout: PAYMENT_TIMEOUT,
      },
    );

    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error("PAYMENT_TIMEOUT"));
      }, PAYMENT_TIMEOUT);
    });

    try {
      const paymentRes = await Promise.race([paymentPromise, timeoutPromise]);

      // ============================
      // PAYMENT SUCCESS
      // ============================
      pendingOrder.rawPaymentResponse = paymentRes.data;
      await pendingOrder.save();

      await emitRazorpayEvent(orderId, true, job.id, reqId);

      log.info("Payment initiated successfully", {
        jobId: job.id,
        orderId,
        amount: total,
        phone: customerPhone ? maskPhone(customerPhone) : null,
        reqId
      });

      const processingTime = Date.now() - startTime;
      log.performance("Pending order processing", processingTime, {
        jobId: job.id,
        orderId,
        success: true,
        reqId
      });

      return {
        success: true,
        orderId,
        payment: paymentRes.data,
        total,
      };
    } catch (raceError) {
      // ============================
      // PAYMENT TIMEOUT
      // ============================
      if (raceError.message === "PAYMENT_TIMEOUT") {
        await unlockCart(userId, userType, "payment_timeout");

        log.error("Payment service timeout", {
          jobId: job.id,
          orderId,
          timeout: PAYMENT_TIMEOUT,
          reqId
        });

        pendingOrder.rawPaymentResponse = {
          error: "PAYMENT_TIMEOUT",
          message: "Payment service did not respond in time",
          timestamp: new Date(),
        };
        await pendingOrder.save();

        try {
          await Payment.findOneAndUpdate(
            { orderId },
            {
              $set: {
                hasError: true,
                "error.code": "TIMEOUT",
                "error.message": "Payment service did not respond in time",
                "error.reason": "payment_timeout",
                "error.timestamp": new Date(),
              }
            },
            { upsert: true, new: true }
          );
          log.info("Payment model updated with timeout error", { 
            jobId: job.id, 
            orderId,
            reqId
          });
        } catch (paymentErr) {
          log.error("Failed to update payment model on timeout", { 
            jobId: job.id, 
            orderId, 
            errorMessage: paymentErr.message,
            reqId
          });
        }

        await emitRazorpayEvent(orderId, false, job.id, reqId);

        handleDelayedPaymentResponse(paymentPromise, orderId, reqId).catch(
          (err) => {
            log.error("Background payment handler error", {
              reqId,
              orderId,
              errorMessage: err.message,
            });
          },
        );

        throw new Error("Payment timeout");
      }

      // ============================
      // PAYMENT ERROR
      // ============================
      await unlockCart(userId, userType, "payment_error");

      log.error("Payment service error", {
        jobId: job.id,
        orderId,
        errorMessage: raceError.message,
        response: raceError.response?.data,
        reqId
      });

      pendingOrder.rawPaymentResponse = {
        error: raceError.response?.data || raceError.message,
        status: raceError.response?.status,
        timestamp: new Date(),
      };
      await pendingOrder.save();

      try {
        await Payment.findOneAndUpdate(
          { orderId },
          {
            $set: {
              hasError: true,
              "error.code": "PAYMENT_ERROR",
              "error.message": raceError.response?.data?.message || raceError.message,
              "error.reason": "payment_service_error",
              "error.timestamp": new Date(),
              "error.webhookPayload": raceError.response?.data || {},
            }
          },
          { upsert: true, new: true }
        );
        log.info("Payment model updated with payment error", { 
          jobId: job.id, 
          orderId,
          reqId
        });
      } catch (paymentErr) {
        log.error("Failed to update payment model on payment error", { 
          jobId: job.id, 
          orderId, 
          errorMessage: paymentErr.message,
          reqId
        });
      }

      await emitRazorpayEvent(orderId, false, job.id, reqId);

      throw raceError;
    }
  } catch (err) {
    const processingTime = Date.now() - startTime;

    log.error("Pending order processing failed", {
      jobId: job.id,
      orderId,
      userId,
      userType,
      branchId,
      errorMessage: err.message,
      errorStack: err.stack,
      processingTime: `${processingTime}ms`,
      reqId
    });

    throw err;
  }
});

// ===================================
// EVENT HANDLERS
// ===================================
savedpendingorderQueue.on("completed", (job, result) => {
  log.info("Pending order job completed", {
    jobId: job.id,
    orderId: result.orderId,
    success: true,
  });
});

savedpendingorderQueue.on("failed", (job, err) => {
  log.error("Pending order job failed", {
    jobId: job.id,
    errorMessage: err.message,
    attemptsMade: job.attemptsMade,
  });
});

savedpendingorderQueue.on("error", (error) => {
  log.error("Pending order queue error occurred", {
    errorMessage: error.message,
    errorStack: error.stack,
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
async function gracefulShutdown(signal) {
  log.info("Shutdown signal received for pending order worker", {
    signal,
  });

  try {
    log.info("Closing pending order queue...");
    await savedpendingorderQueue.close();

    log.info("Pending order worker shutdown complete");
    process.exit(0);
  } catch (err) {
    log.error("Error during pending order worker shutdown", {
      errorMessage: err.message,
      errorStack: err.stack,
    });
    process.exit(1);
  }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

log.info("Pending order worker initialized", {
  nodeEnv: process.env.NODE_ENV || "development",
  paymentTimeout: PAYMENT_TIMEOUT,
});



// // ===================================================================================================
// // WORKER: pending-order-worker.js (WITH SECURITY)
// // ===================================================================================================

// import dotenv from "dotenv";
// import axios from "axios";
// import { savedpendingorderQueue } from "../queue/pending-payment-queue.js";
// import PendingOrder from "../models/mod-pending-orders.js";
// import Payment from "../models/mod-payment.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import pool from "../data-source.js";
// import crypto from "crypto";
// import { redisClient as redis } from "../config/redis.js";

// dotenv.config();

// // ===================================
// // CONSTANTS
// // ===================================
// const PAYMENT_SERVICE_URL = process.env.PAYMENT_SERVICE_URL;
// const PAYMENT_TIMEOUT = 10000;
// const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET;

// // ===================================
// // 🔒 SECURITY HELPER FUNCTION
// // ===================================
// function createSecureHeaders(orderId, amount, idempotencyKey) {
//   const timestamp = Date.now();
  
//   // Create signature: HMAC(secret, timestamp:orderId:amount)
//   const dataToSign = `${timestamp}:${orderId}:${amount}`;
//   const signature = crypto
//     .createHmac('sha256', INTERNAL_API_SECRET)
//     .update(dataToSign)
//     .digest('hex');
  
//   return {
//     'Content-Type': 'application/json',
//     'X-Internal-Secret': INTERNAL_API_SECRET,
//     'X-Signature': signature,
//     'X-Timestamp': timestamp.toString(),
//     'idempotency-key': idempotencyKey || `${orderId}-${timestamp}`
//   };
// }

// // ===================================
// // HELPER FUNCTIONS
// // ===================================
// async function unlockCart(userId, userType, reason = "manual") {
//   try {
//     console.log("╔════════════════════════════════════════╗");
//     console.log("║   🔓 ATTEMPTING TO UNLOCK CART        ║");
//     console.log("╠════════════════════════════════════════╣");
//     console.log(`║  User ID: ${userId.substring(0, 20).padEnd(20)}     ║`);
//     console.log(`║  User Type: ${userType.padEnd(20)}   ║`);
//     console.log(`║  Reason: ${reason.padEnd(20)}        ║`);
//     console.log("╚════════════════════════════════════════╝");
    
//     await redis.del(`cart:lock:${userId}`);
    
//     console.log("╔════════════════════════════════════════╗");
//     console.log("║     ✅ CART UNLOCKED SUCCESSFULLY     ║");
//     console.log("╠════════════════════════════════════════╣");
//     console.log(`║  User ID: ${userId.substring(0, 20).padEnd(20)}     ║`);
//     console.log(`║  User Type: ${userType.padEnd(20)}   ║`);
//     console.log(`║  Reason: ${reason.padEnd(20)}        ║`);
//     console.log("╚════════════════════════════════════════╝");
//   } catch (err) {
//     console.log("╔════════════════════════════════════════╗");
//     console.log("║      ❌ CART UNLOCK FAILED            ║");
//     console.log("╠════════════════════════════════════════╣");
//     console.log(`║  User ID: ${userId.substring(0, 20).padEnd(20)}     ║`);
//     console.log(`║  User Type: ${userType.padEnd(20)}   ║`);
//     console.log(`║  Reason: ${reason.padEnd(20)}        ║`);
//     console.log(`║  Error: ${err.message.substring(0, 22).padEnd(22)} ║`);
//     console.log("╚════════════════════════════════════════╝");
//   }
// }

// // ===================================
// // EMIT HELPER — only publish, no setex
// // ===================================
// async function emitRazorpayEvent(orderId, success, jobId) {
//   const data = {
//     event: "razorpay:update",
//     orderId,
//     success,
//     timestamp: new Date(),
//   };

//   try {
//     await redis.publish("RAZORPAY_EVENT", JSON.stringify(data));
//     console.debug("RAZORPAY_EVENT published", { jobId, orderId, success });
//   } catch (err) {
//     console.error("Failed to publish RAZORPAY_EVENT", { jobId, orderId, error: err.message });
//   }
// }

// const getBranchDetails = async (branchId) => {
//   try {
//     const result = await pool.query(
//       `SELECT 
//         branch_name, 
//         address,
//         CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
//         CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
//       FROM branches 
//       WHERE branch_id = $1`,
//       [branchId],
//     );

//     if (result.rows.length > 0) {
//       return {
//         branchName: result.rows[0].branch_name,
//         address: result.rows[0].address || "",
//         gstNumber: result.rows[0].gst_number,
//         fssaiLicenseNo: result.rows[0].fssai_license_no,
//       };
//     }

//     return null;
//   } catch (err) {
//     console.error("getBranchDetails: Failed", {
//       error: err.message,
//       stack: err.stack,
//     });
//     return null;
//   }
// };

// const getUserName = async (userId, userType) => {
//   let userName = null;

//   if (userType === "admin") {
//     try {
//       const userResult = await pool.query(
//         "SELECT name FROM users WHERE customer_id = $1",
//         [userId],
//       );
//       userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
//     } catch (err) {
//       console.error("Failed to fetch admin name", {
//         userId,
//         error: err.message,
//       });
//     }
//   } else if (userType === "employee") {
//     try {
//       const staffResult = await pool.query(
//         "SELECT staff_name FROM branch_staff WHERE staff_id = $1",
//         [userId],
//       );
//       userName =
//         staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
//     } catch (err) {
//       console.error("Failed to fetch employee name", {
//         userId,
//         error: err.message,
//       });
//     }
//   }

//   return userName;
// };

// const maskPhone = (phone) => {
//   if (!phone || phone.length < 4) return "****";
//   return `^^^^^^${phone.slice(-4)}`;
// };

// function encryptPhone(phone) {
//   if (!phone) return null;
  
//   const algorithm = 'aes-256-cbc';
//   const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, 'hex');
//   const iv = crypto.randomBytes(16);
  
//   const cipher = crypto.createCipheriv(algorithm, key, iv);
//   let encrypted = cipher.update(phone, 'utf8', 'hex');
//   encrypted += cipher.final('hex');
  
//   return `${iv.toString('hex')}:${encrypted}`;
// }

// const handleDelayedPaymentResponse = async (paymentPromise, orderId, reqId) => {
//   try {
//     const paymentRes = await paymentPromise;

//     const pendingOrder = await PendingOrder.findOne({ orderId });

//     if (pendingOrder && !pendingOrder.rawPaymentResponse) {
//       pendingOrder.rawPaymentResponse = paymentRes.data;
//       await pendingOrder.save();

//       console.debug("Delayed payment response saved", {
//         reqId,
//         orderId,
//         delay: "after_timeout",
//       });
//     } else if (pendingOrder && pendingOrder.rawPaymentResponse) {
//       console.debug("Delayed payment response received but already saved", {
//         reqId,
//         orderId,
//       });
//     }
//   } catch (err) {
//     const pendingOrder = await PendingOrder.findOne({ orderId });

//     if (
//       pendingOrder &&
//       (!pendingOrder.rawPaymentResponse ||
//         pendingOrder.rawPaymentResponse.error === "PAYMENT_TIMEOUT")
//     ) {
//       pendingOrder.rawPaymentResponse = {
//         error: err.response?.data || err.message,
//         status: err.response?.status,
//         timestamp: new Date(),
//         delayed: true,
//       };
//       await pendingOrder.save();

//       console.error("Delayed payment error saved", {
//         reqId,
//         orderId,
//         error: err.message,
//       });
//     }
//   }
// };

// // ===================================
// // MAIN WORKER PROCESSOR
// // ===================================
// savedpendingorderQueue.process(async (job) => {
//   const startTime = Date.now();

//   const {
//     userId,
//     userType,
//     orderServeType,
//     paymentMethod,
//     branchId,
//     tableNumber,
//     notificationMethod,
//     customerPhone,
//     orderId,
//     idempotencyKey,
//     reqId,
//     secretKey
//   } = job.data;

//   console.debug("Pending order job started", {
//     jobId: job.id,
//     userId,
//     userType,
//     branchId,
//     orderId,
//   });

//   let pendingOrder = null;

//   try {
//     // ============================
//     // STEP 1: SECRET KEY VALIDATION
//     // ============================
//     if (secretKey !== process.env.PENDING_ONLINE_ORDER_Q) {
//       console.error("Secret key validation failed", {
//         jobId: job.id,
//         orderId,
//         userId
//       });
//       await unlockCart(userId, userType, "secret_key_failed");
//       await emitRazorpayEvent(orderId, false, job.id);
//       throw new Error("Invalid secret key - Unauthorized access");
//     }

//     console.debug("Secret key validated", {
//       jobId: job.id,
//       orderId
//     });

//     // ============================
//     // STEP 2: FETCH & VALIDATE CART
//     // ============================
//     const CartModel = userType === "admin" ? AdminCart : 
//                       userType === "employee" ? StaffCart : GuestCart;
    
//     const cartQuery = userType === "admin" ? { adminId: userId } :
//                       userType === "employee" ? { staffId: userId } :
//                       { guestId: userId };
    
//     const cart = await CartModel.findOne(cartQuery);

//     if (!cart || !cart.items || cart.items.length === 0) {
//       console.error("Cart validation failed", {
//         jobId: job.id,
//         orderId,
//         userId,
//         userType,
//         reason: "cart_empty"
//       });
//       await unlockCart(userId, userType, "cart_empty");
//       await emitRazorpayEvent(orderId, false, job.id);
//       throw new Error("Cart is empty");
//     }

//     const cartItems = cart.items.map((i) => ({
//       productId: i.productId,
//       name: i.name,
//       variantName: i.variantName,
//       qty: i.qty,
//       price: i.price,
//       note: i.note || "",
//       image: i.image || "",
//     }));

//     console.debug("Cart fetched successfully", {
//       jobId: job.id,
//       orderId,
//       itemCount: cartItems.length
//     });

//     // ============================
//     // STEP 3: FETCH BRANCH DETAILS
//     // ============================
//     const branchDetails = await getBranchDetails(branchId);

//     if (!branchDetails || !branchDetails.branchName) {
//       console.error("Branch fetch failed", {
//         jobId: job.id,
//         orderId,
//         branchId
//       });
//       await unlockCart(userId, userType, "branch_fetch_failed");
//       await emitRazorpayEvent(orderId, false, job.id);
//       throw new Error("Failed to fetch branch details");
//     }

//     console.debug("Branch details fetched", {
//       jobId: job.id,
//       branchId,
//       branchName: branchDetails.branchName,
//     });

//     // ============================
//     // STEP 4: FETCH USER & CALCULATE BILLING
//     // ============================
//     const userName = await getUserName(userId, userType);

//     const subtotal = cartItems.reduce((sum, i) => sum + i.price * i.qty, 0);
//     const cgst = parseFloat((subtotal * 0.025).toFixed(2));
//     const sgst = parseFloat((subtotal * 0.025).toFixed(2));
//     const total = parseFloat((subtotal + cgst + sgst).toFixed(2));

//     console.debug("Billing calculated", {
//       jobId: job.id,
//       orderId,
//       subtotal,
//       cgst,
//       sgst,
//       total,
//       userName
//     });

//     // ============================
//     // STEP 5: CREATE PENDING ORDER
//     // ============================
//     const now = new Date();
//     const pendingOrderData = {
//       orderId,
//       date: now,
//       time: now.toTimeString().split(' ')[0],
//       orderStatus: "payment_pending",
//       orderServeType,
//       orderNotificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
//        tableNo: tableNumber || null,
//       branch: {
//         branchId,
//         branchName: branchDetails.branchName,
//         address: branchDetails.address || "",
//         gstNumber: branchDetails.gstNumber,
//         fssaiLicenseNo: branchDetails.fssaiLicenseNo,
//       },
      
//       billingDetails: {
//         subtotal,
//         foodTax: cgst + sgst,
//         foodTaxRate: 5,
//         platformFee: 0,
//         convenienceFee: 0,
//         convenienceFeeRate: 1.5,
//         serviceChargeTax: 0,
//         serviceChargeTaxRate: 0,
//         discount: 0,
//         roundOff: 0,
//         total,
//         paymentMethod: "online",
//         paymentStatus: "pending",
//         transactionId: null,
//         idempotencyKey: idempotencyKey || null,
//       },
      
//       items: cartItems.map((item) => ({
//         productId: item.productId,
//         productName: item.name,
//         img: item.image || "",
//         quantity: item.qty,
//         price: item.price,
//         totalPrice: item.price * item.qty,
//         customerNote: item.note || "",
//         status: "pending",
//       })),
      
//       itemsTotalCount: cartItems.length,
//       itemsCompletedCount: 0,
      
//       statusHistory: [{
//         status: "payment_pending",
//         timestamp: now,
//       }],
      
//       createdBy: {
//         role: userType === "admin" ? "admin" : userType === "employee" ? "staff" : "guest",
//         name: userName,
//       },
      
//       userInfo: {
//         userId,
//         userType,
//       },
      
//       rawPaymentResponse: null,
//     };

//     pendingOrder = await PendingOrder.findOneAndUpdate(
//       { orderId },
//       { $setOnInsert: pendingOrderData },
//       {
//         upsert: true,
//         new: true,
//         setDefaultsOnInsert: true,
//       },
//     );

//     console.debug("Pending order created successfully", {
//       jobId: job.id,
//       orderId,
//       branchId,
//       total,
//       orderStatus: "payment_pending",
//       notificationMethod: notificationMethod || "paper",
//     });

//     // ============================
//     // STEP 6: CREATE SECURE HEADERS
//     // ============================
//     const secureHeaders = createSecureHeaders(orderId, total, idempotencyKey);

//     if (!secureHeaders || !secureHeaders['X-Signature']) {
//       console.error("Signature creation failed", {
//         jobId: job.id,
//         orderId
//       });
//       await unlockCart(userId, userType, "signature_failed");
//       await emitRazorpayEvent(orderId, false, job.id);
//       throw new Error("Failed to create secure headers - signature failed");
//     }

//     console.debug("Secure headers created", {
//       jobId: job.id,
//       orderId
//     });

//     // ============================
//     // STEP 7: CALL PAYMENT SERVICE
//     // ============================
//     const paymentPromise = axios.post(
//       PAYMENT_SERVICE_URL,
//       {
//         userId,
//         amount: total,
//         currency: "INR",
//         metadata: {
//           orderId,
//           branchId: branchId,
//           branchName: branchDetails.branchName,
//           orderServeType,
//           userType,
//           userId,
//           tableNumber: tableNumber || null,
//           notificationMethod: notificationMethod || "paper",
//           customerPhone:
//             notificationMethod === "whatsapp" ? customerPhone : null,
//         },
//       },
//       {
//         headers: secureHeaders,
//         timeout: PAYMENT_TIMEOUT,
//       },
//     );

//     const timeoutPromise = new Promise((_, reject) => {
//       setTimeout(() => {
//         reject(new Error("PAYMENT_TIMEOUT"));
//       }, PAYMENT_TIMEOUT);
//     });

//     try {
//       const paymentRes = await Promise.race([paymentPromise, timeoutPromise]);

//       // ============================
//       // PAYMENT SUCCESS
//       // ============================
//       pendingOrder.rawPaymentResponse = paymentRes.data;
//       await pendingOrder.save();

//       // Emit success — no unlock on success
//       await emitRazorpayEvent(orderId, true, job.id);

//       console.debug("Payment initiated successfully", {
//         jobId: job.id,
//         orderId,
//         amount: total,
//         phone: customerPhone ? maskPhone(customerPhone) : null,
//       });

//       const processingTime = Date.now() - startTime;
//       console.debug("Pending order processing completed", {
//         jobId: job.id,
//         orderId,
//         processingTime: `${processingTime}ms`,
//         success: true,
//       });

//       return {
//         success: true,
//         orderId,
//         payment: paymentRes.data,
//         total,
//       };
//     } catch (raceError) {
//       // ============================
//       // PAYMENT TIMEOUT
//       // ============================
//       if (raceError.message === "PAYMENT_TIMEOUT") {
//         await unlockCart(userId, userType, "payment_timeout");

//         console.error("Payment service timeout", {
//           jobId: job.id,
//           orderId,
//           timeout: PAYMENT_TIMEOUT,
//         });

//         // Save into PendingOrder
//         pendingOrder.rawPaymentResponse = {
//           error: "PAYMENT_TIMEOUT",
//           message: "Payment service did not respond in time",
//           timestamp: new Date(),
//         };
//         await pendingOrder.save();

//         // Save into Payment model — hasError: true
//         try {
//           await Payment.findOneAndUpdate(
//             { orderId },
//             {
//               $set: {
//                 hasError: true,
//                 "error.code": "TIMEOUT",
//                 "error.message": "Payment service did not respond in time",
//                 "error.reason": "payment_timeout",
//                 "error.timestamp": new Date(),
//               }
//             },
//             { upsert: true, new: true }
//           );
//           console.debug("Payment model updated with timeout error", { jobId: job.id, orderId });
//         } catch (paymentErr) {
//           console.error("Failed to update Payment model on timeout", { jobId: job.id, orderId, error: paymentErr.message });
//         }

//         // Emit false
//         await emitRazorpayEvent(orderId, false, job.id);

//         // Background handler waits for late response
//         handleDelayedPaymentResponse(paymentPromise, orderId, reqId).catch(
//           (err) => {
//             console.error("Background payment handler error", {
//               reqId,
//               orderId,
//               error: err.message,
//             });
//           },
//         );

//         throw new Error("Payment timeout");
//       }

//       // ============================
//       // PAYMENT ERROR
//       // ============================
//       await unlockCart(userId, userType, "payment_error");

//       console.error("Payment service error", {
//         jobId: job.id,
//         orderId,
//         error: raceError.message,
//         response: raceError.response?.data,
//       });

//       // Save into PendingOrder
//       pendingOrder.rawPaymentResponse = {
//         error: raceError.response?.data || raceError.message,
//         status: raceError.response?.status,
//         timestamp: new Date(),
//       };
//       await pendingOrder.save();

//       // Save into Payment model — hasError: true
//       try {
//         await Payment.findOneAndUpdate(
//           { orderId },
//           {
//             $set: {
//               hasError: true,
//               "error.code": "PAYMENT_ERROR",
//               "error.message": raceError.response?.data?.message || raceError.message,
//               "error.reason": "payment_service_error",
//               "error.timestamp": new Date(),
//               "error.webhookPayload": raceError.response?.data || {},
//             }
//           },
//           { upsert: true, new: true }
//         );
//         console.debug("Payment model updated with payment error", { jobId: job.id, orderId });
//       } catch (paymentErr) {
//         console.error("Failed to update Payment model on payment error", { jobId: job.id, orderId, error: paymentErr.message });
//       }

//       // Emit false
//       await emitRazorpayEvent(orderId, false, job.id);

//       throw raceError;
//     }
//   } catch (err) {
//     // ════════════════════════════════════════
//     // OUTER CATCH — errors before payment call
//     // (secret key, cart empty, branch fail, signature fail)
//     // emit already handled above in each step
//     // ════════════════════════════════════════
//     const processingTime = Date.now() - startTime;

//     console.error("Pending order processing failed", {
//       jobId: job.id,
//       orderId,
//       userId,
//       userType,
//       branchId,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       processingTime: `${processingTime}ms`,
//     });

//     throw err;
//   }
// });

// // ===================================
// // EVENT HANDLERS
// // ===================================
// savedpendingorderQueue.on("completed", (job, result) => {
//   console.debug("Pending order job completed", {
//     jobId: job.id,
//     orderId: result.orderId,
//     success: true,
//   });
// });

// savedpendingorderQueue.on("failed", (job, err) => {
//   console.error("Pending order job failed", {
//     jobId: job.id,
//     errorMessage: err.message,
//     attemptsMade: job.attemptsMade,
//   });
// });

// savedpendingorderQueue.on("error", (error) => {
//   console.error("Pending order queue error occurred", {
//     errorMessage: error.message,
//     errorStack: error.stack,
//   });
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// async function gracefulShutdown(signal) {
//   console.debug("Shutdown signal received for pending order worker", {
//     signal,
//   });

//   try {
//     console.debug("Closing pending order queue...");
//     await savedpendingorderQueue.close();

//     console.debug("Pending order worker shutdown complete");
//     process.exit(0);
//   } catch (err) {
//     console.error("Error during pending order worker shutdown", {
//       errorMessage: err.message,
//       errorStack: err.stack,
//     });
//     process.exit(1);
//   }
// }

// process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
// process.on("SIGINT", () => gracefulShutdown("SIGINT"));

