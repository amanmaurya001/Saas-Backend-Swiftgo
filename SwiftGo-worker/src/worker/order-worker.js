// ===================================================================================================
// ORDER WORKER - Background Job Processor
// ===================================================================================================

import dotenv from "dotenv";
import mongoose from "mongoose";
import pool from "../data-source.js";
import { mainOrderQueue } from "../queue/order-queue.js";
import Order from "../models/mod-orders.js";
import AdminCart from "../models/mod-admincart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import TableCart from "../models/mod-tablecart.js";
import { log } from "../utility/winston-log-worker.js";
import { getNextCounter } from "../HelperFunctions/counterManager.js";
import { addBillJob } from "../queue/bill-to-pdf.js";
import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import { redisClient as redis, redisPub } from "../config/redis.js";

dotenv.config();

const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET;

// ===================================
// HELPER FUNCTIONS
// ===================================
const verifyJobSignature = (jobData) => {
  const { signature, orderId, userId, reqId } = jobData;
  const expectedSig = crypto
    .createHmac("sha256", CASH_ORDER_Q_SECRET)
    .update(JSON.stringify({ orderId, userId, reqId }))
    .digest("hex");
  return signature === expectedSig;
};

async function getBranchDetails(branchId) {
  try {
    const result = await pool.query(
      `SELECT 
        branch_name, 
        address,
        CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
        CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
      FROM branches 
      WHERE branch_id = $1`,
      [branchId]
    );
    if (result.rows.length > 0) {
      return {
        branchName: result.rows[0].branch_name,
        address: result.rows[0].address || "",
        gstNumber: result.rows[0].gst_number,
        fssaiLicenseNo: result.rows[0].fssai_license_no,
      };
    }
    return { branchName: `Branch ${branchId}`, address: "", gstNumber: null, fssaiLicenseNo: null };
  } catch (err) {
    log.error("getBranchDetails: Failed", { branchId, errorMessage: err.message, errorStack: err.stack });
    return { branchName: `Branch ${branchId}`, address: "", gstNumber: null, fssaiLicenseNo: null };
  }
}

async function unlockCart(userId, userType, reason = "manual") {
  try {
    await redis.del(`cart:lock:${userId}`);
    log.info("Cart unlocked", { userId, userType, reason });
  } catch (err) {
    log.error("Cart unlock failed", { userId, userType, reason, errorMessage: err.message });
  }
}

async function getUserName(userId, userType) {
  let userName = null;
  if (userType === "admin") {
    try {
      const userResult = await pool.query("SELECT name FROM users WHERE customer_id = $1", [userId]);
      userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
    } catch (err) {
      log.error("Failed to fetch admin name", { userId, errorMessage: err.message });
    }
  } else if (userType === "employee" || userType === "staff") {
    try {
      const staffResult = await pool.query("SELECT staff_name FROM branch_staff WHERE staff_id = $1", [userId]);
      userName = staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
    } catch (err) {
      log.error("Failed to fetch employee name", { userId, errorMessage: err.message });
    }
  }
  // guest ke liye null return hoga
  return userName;
}

// ===================================
// ENCRYPT FIELD (phone, name, address, landmark)
// ===================================
function encryptField(value) {
  if (!value) return null;
  const algorithm = "aes-256-cbc";
  const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, "hex");
  // Fixed IV — same value hamesha same encrypted output dega (DB query match ke liye)
  const iv = Buffer.from(process.env.PHONE_ENCRYPTION_IV, "hex");
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(value, "utf8", "hex");
  encrypted += cipher.final("hex");
  return encrypted;
}

// ===================================
// MAIN WORKER PROCESSOR
// ===================================
mainOrderQueue.process(async (job) => {
  const startTime = Date.now();

  if (!verifyJobSignature(job.data)) {
    throw new Error("Invalid job signature - unauthorized job detected");
  }

  const {
    userId,
    userType,
    orderServeType,
    paymentMethod,
    branchId,
    tableId,
    tableNumber,
    notificationMethod,
    customerPhone,
    orderId,
    reqId,
    amountPaid: rawAmountPaid,
    // DELIVERY FIELDS
    customerName,
    deliveryAddress,
    landmark,
  } = job.data;
console.log("DEBUG orderServeType:", orderServeType);
  log.info("Cash order processing started", {
    jobId: job.id, userId, userType, branchId, orderId,
    orderServeType, notificationMethod: notificationMethod || "paper", reqId,
  });

  try {
    // ============================
    // STEP 1: Fetch Branch Details
    // ============================
    const branchDetails = await getBranchDetails(branchId);
    log.info("Branch details fetched", {
      jobId: job.id, branchId, branchName: branchDetails.branchName,
      hasGST: !!branchDetails.gstNumber, hasFSSAI: !!branchDetails.fssaiLicenseNo, reqId,
    });

    // ============================
    // STEP 2: Get User Name
    // ============================
    const userName = await getUserName(userId, userType);

    // ============================
    // STEP 3: Fetch & Validate Cart
    // ============================
    let cart;
    if (userType === "admin" && tableId) {
      cart = await TableCart.findOne({ tableId });
    } else if (userType === "admin") {
      cart = await AdminCart.findOne({ adminId: userId });
    } else if ((userType === "staff" || userType === "employee") && tableId) {
      cart = await TableCart.findOne({ tableId });
    } else if (userType === "staff" || userType === "employee") {
      cart = await StaffCart.findOne({ staffId: userId });
    } else if (userType === "guest") {
      cart = await GuestCart.findOne({ guestId: userId });
    }

    if (!cart || !cart.items || cart.items.length === 0) {
      log.error("Cart items missing or empty", { jobId: job.id, orderId, userId, userType, reqId });
      await unlockCart(userId, userType, "invalid_cart_data");
      throw new Error("Invalid job data - cart items missing");
    }

    const cartItems = cart.items;
    const invalidItem = cartItems.find(
      (item) => !item.price || !item.qty || item.price <= 0 || item.qty <= 0
    );

    if (invalidItem) {
      log.error("Corrupt cart data - invalid item", {
        jobId: job.id, orderId, userId, userType,
        invalidItem: { productId: invalidItem.productId, name: invalidItem.name, price: invalidItem.price, qty: invalidItem.qty },
        reqId,
      });
      await unlockCart(userId, userType, "corrupt_cart_data");
      throw new Error("Corrupt cart data - invalid price or quantity");
    }

    log.info("Cart validated successfully", { jobId: job.id, orderId, itemCount: cartItems.length, reqId });

    // ============================
    // STEP 4: Calculate Billing
    // ============================
    let subtotal;
    try {
      subtotal = cartItems.reduce((sum, item) => sum + item.price * item.qty, 0);
      if (isNaN(subtotal) || subtotal <= 0) throw new Error("Invalid subtotal calculation");
    } catch (calcError) {
      log.error("Subtotal calculation failed", { jobId: job.id, orderId, errorMessage: calcError.message, reqId });
      await unlockCart(userId, userType, "calculation_error");
      throw new Error("Math/data error in subtotal calculation");
    }

    let foodTax = 0;
    try {
      if (branchDetails.gstNumber) {
        foodTax = Math.round(subtotal * 0.05 * 100) / 100;
        if (isNaN(foodTax)) throw new Error("Invalid foodTax calculation");
      }
    } catch (taxError) {
      log.error("Food tax calculation failed", { jobId: job.id, orderId, errorMessage: taxError.message, reqId });
      await unlockCart(userId, userType, "calculation_error");
      throw taxError;
    }

    const platformFee = 0;
    const convenienceFee = 0;
    const serviceChargeTax = 0;

    let total;
    try {
      total = subtotal + foodTax + platformFee + convenienceFee + serviceChargeTax;
      if (isNaN(total) || total <= 0) throw new Error("Invalid total amount");
    } catch (totalError) {
      log.error("Total calculation failed", { jobId: job.id, orderId, errorMessage: totalError.message, reqId });
      await unlockCart(userId, userType, "calculation_error");
      throw new Error("Data integrity fail - invalid total amount");
    }

    log.info("Billing calculated", {
      jobId: job.id, orderId, subtotal, foodTax, platformFee, total,
      itemCount: cartItems.length, gstApplied: !!branchDetails.gstNumber, reqId,
    });
// ============================
// STEP 4.4: Fetch Outstanding Due
// ============================
let outstandingDue = 0;
let encryptedPhone = null;

if (customerPhone) {
  try {
    encryptedPhone = encryptField(customerPhone);
    const outResult = await pool.query(
      `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
       FROM outstanding_records
       WHERE branch_id = $1 AND customer_phone = $2`,
      [branchId, encryptedPhone]
    );
    outstandingDue = parseFloat(outResult.rows[0].total_outstanding) || 0;
  } catch (outErr) {
    log.error("Outstanding fetch failed", { jobId: job.id, orderId, errorMessage: outErr.message, reqId });
  }
}

// grandTotal = sirf current bill (udhar add nahi)
const grandTotal = Number(total.toFixed(2));
log.info("Grand total calculated", { jobId: job.id, orderId, total, outstandingDue, grandTotal, reqId });

// ============================
// STEP 4.5: Amount Paid & Outstanding
// ============================
let finalAmountPaid;
let outstandingAmount = 0;  // sirf is bill ka bacha hua
let oldUdharAction = null;  // "same" | "delete" | "reduce"

if (rawAmountPaid === null || rawAmountPaid === undefined) {
  // full bill pay kiya
  finalAmountPaid = grandTotal;
  outstandingAmount = 0;
  oldUdharAction = "same";  // purana udhar touch nahi
} else {
  const paid = parseFloat(rawAmountPaid);
  if (isNaN(paid)) {
    await unlockCart(userId, userType, "invalid_amount_paid");
    throw new Error("Invalid amountPaid value");
  }
  if (paid > grandTotal) {
    await unlockCart(userId, userType, "invalid_amount_paid");
    throw new Error("amountPaid cannot be greater than total amount");
  }

  finalAmountPaid = paid;

  if (paid <= grandTotal) {
    // current bill pehle settle, purana udhar touch nahi
    outstandingAmount = Math.round((grandTotal - paid) * 100) / 100;
    oldUdharAction = "same";
  }
}

log.info("Amount paid calculated", {
  jobId: job.id, orderId, grandTotal, finalAmountPaid, outstandingAmount, outstandingDue, oldUdharAction, reqId,
});
    // // ============================
    // // STEP 4.4: Fetch Outstanding Due
    // // ============================
    // let outstandingDue = 0;
    // if (customerPhone) {
    //   try {
    //     const encryptedPhoneForQuery = encryptField(customerPhone);
    //     const outResult = await pool.query(
    //       `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
    //        FROM outstanding_records
    //        WHERE branch_id = $1 AND customer_phone = $2`,
    //       [branchId, encryptedPhoneForQuery]
    //     );
    //     outstandingDue = parseFloat(outResult.rows[0].total_outstanding) || 0;
    //   } catch (outErr) {
    //     log.error("Outstanding fetch failed", { jobId: job.id, orderId, errorMessage: outErr.message, reqId });
    //   }
    // }

    // const grandTotal = Number((total + outstandingDue).toFixed(2));
    // log.info("Grand total calculated", { jobId: job.id, orderId, total, outstandingDue, grandTotal, reqId });

    // // ============================
    // // STEP 4.5: Amount Paid & Outstanding
    // // ============================
    // let finalAmountPaid;
    // let outstandingAmount = 0;

    // if (rawAmountPaid === null || rawAmountPaid === undefined) {
    //   finalAmountPaid = grandTotal;
    // } else {
    //   const paid = parseFloat(rawAmountPaid);
    //   if (isNaN(paid)) {
    //     await unlockCart(userId, userType, "invalid_amount_paid");
    //     throw new Error("Invalid amountPaid value");
    //   }
    //   if (paid > grandTotal) {
    //     log.error("amountPaid exceeds grandTotal", { orderId, paid, grandTotal, reqId });
    //     await unlockCart(userId, userType, "invalid_amount_paid");
    //     throw new Error("amountPaid cannot be greater than total amount");
    //   }
    //   finalAmountPaid = paid;
    //   outstandingAmount = Math.round((grandTotal - paid) * 100) / 100;
    // }

    // log.info("Amount paid calculated", {
    //   jobId: job.id, orderId, grandTotal, finalAmountPaid, outstandingAmount, reqId,
    // });

    // ============================
    // STEP 5: Generate ServeNo & Invoice
    // ============================
    let serveNo;
    let queueNo = await getNextCounter(branchId, "queue");

    if (orderServeType === "takeaway") {
      const takeaway = await getNextCounter(branchId, "takeaway");
      serveNo = `TA-${takeaway}`;
    } else if (orderServeType === "dinein") {
      const dinein = await getNextCounter(branchId, "dinein");
      serveNo = `DI-${dinein}`;
    } else if (orderServeType === "table") {
      const table = await getNextCounter(branchId, "table");
      serveNo = `TN-${table}`;
    } else if (orderServeType === "delivery") {
      const delivery = await getNextCounter(branchId, "delivery");
      serveNo = `DL-${delivery}`;
    }

    const gstSuffix = branchDetails.gstNumber ? "gst" : "non-gst";
    const redisKey = `branch_bill_inv_docs:invoice:${branchId}:${gstSuffix}`;
    const current = await redis.hincrby(redisKey, "current", 1);
    const prefix = await redis.hget(redisKey, "prefix");
    const invoiceNo = `${prefix}-${current}`;

    log.info("ServeNo and Invoice generated", { jobId: job.id, orderId, serveNo, queueNo, invoiceNo, reqId });

    // ============================
    // STEP 6: Create Order Document
    // ============================
    const now = new Date();

    const newOrder = new Order({
      branch: {
        branchId: branchId,
        branchName: branchDetails.branchName,
        address: branchDetails.address,
        gstNumber: branchDetails.gstNumber,
        fssaiLicenseNo: branchDetails.fssaiLicenseNo,
      },
      orderId: orderId,
      invoiceNo: invoiceNo,
      qrCode: null,
      queueNo: Number(queueNo),
      date: now,
      time: now.toTimeString().slice(0, 8),
      // orderStatus: "pending",
      orderStatus: orderServeType === "dinein" ? "done" : "pending",
      orderServeType: orderServeType,
      serveNo: serveNo,
      tableNumber: tableNumber || null,
      orderNotificationMethod: notificationMethod || "paper",
      customerPhone: notificationMethod === "whatsapp" ? encryptField(customerPhone) : null,
      deliveryDetails: {
        customerName: orderServeType === "delivery" ? encryptField(customerName) : null,
        deliveryAddress: orderServeType === "delivery" ? encryptField(deliveryAddress) : null,
        landmark: orderServeType === "delivery" ? encryptField(landmark) : null,
      },
      billingDetails: {
        subtotal: subtotal,
        foodTax: foodTax,
        foodTaxRate: branchDetails.gstNumber ? 5 : 0,
        platformFee: platformFee,
        convenienceFee: convenienceFee,
        convenienceFeeRate: 0,
        serviceChargeTax: serviceChargeTax,
        serviceChargeTaxRate: 0,
        discount: 0,
        roundOff: 0,
        total: grandTotal,
        // amountPaid: finalAmountPaid,
        // paymentMethod: paymentMethod || "cash",
        // paymentStatus: "paid",
        paymentMethod: orderServeType === "delivery" ? "pending" : (paymentMethod || "cash"),
        paymentStatus: orderServeType === "delivery" ? "pending" : "paid",
        amountPaid: orderServeType === "delivery" ? null : finalAmountPaid,
        transactionId: null,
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
      statusHistory: [{ status: "pending", timestamp: now }],
      createdBy: {
        id: userId,
        role: userType === "employee" ? "staff" : userType,
        name: userName,
      },
    });

    log.info("Order document created", { jobId: job.id, orderId, invoiceNo, serveNo, grandTotal, reqId });

    // ============================
    // STEP 7: Save Order + Clear Cart
    // ============================
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      await Order.create([newOrder], { session });
      if (cart) {
        cart.items = [];
        await cart.save({ session });
      }
      await session.commitTransaction();
      session.endSession();

      log.info("Order created and cart cleared", {
        jobId: job.id, orderId, invoiceNo, serveNo, branchId,
        grandTotal, notificationMethod: notificationMethod || "paper",
        createdBy: userName || userType, reqId,
      });
    } catch (err) {
      await session.abortTransaction();
      session.endSession();
      log.error("Order creation failed - rolled back", {
        jobId: job.id, orderId, errorMessage: err.message, errorStack: err.stack, reqId,
      });
      await unlockCart(userId, userType, "transaction_error");
      throw err;
    }

    // ============================
    // STEP 8: Unlock Cart
    // ============================
    await unlockCart(userId, userType, "order_completed");
// ============================
// STEP 8.5: Phone Registry + Outstanding Records
// ============================
if (customerPhone) {
  try {
    if (!encryptedPhone) encryptedPhone = encryptField(customerPhone);

    await pool.query(
      `INSERT INTO customer_phone_registry (id, phone_number, branch_id, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (phone_number, branch_id) DO NOTHING`,
      [uuidv4(), encryptedPhone, branchId]
    );

    if (outstandingAmount > 0) {
      // is bill ka bacha hua → new record insert
      await pool.query(
        `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
        [uuidv4(), orderId, branchId, encryptedPhone, outstandingAmount]
      );
      log.info("Outstanding record inserted", { jobId: job.id, orderId, outstandingAmount, reqId });
    } else {
      log.info("No outstanding for this bill", { jobId: job.id, orderId, reqId });
    }

    // purana udhar — is flow mein touch nahi karte
    // oldUdharAction === "same" hamesha (payment sirf current bill tak limited)
    log.info("Old udhar untouched", { jobId: job.id, outstandingDue, oldUdharAction, reqId });

  } catch (outErr) {
    log.error("Phone registry / outstanding update failed", {
      jobId: job.id, orderId, errorMessage: outErr.message, reqId,
    });
  }
}
    // // ============================
    // // STEP 8.5: Phone Registry + Outstanding Records
    // // ============================
    // if (customerPhone) {
    //   try {
    //     const encryptedPhone = encryptField(customerPhone);

    //     await pool.query(
    //       `INSERT INTO customer_phone_registry (id, phone_number, branch_id, created_at, updated_at)
    //        VALUES ($1, $2, $3, NOW(), NOW())
    //        ON CONFLICT (phone_number, branch_id) DO NOTHING`,
    //       [uuidv4(), encryptedPhone, branchId]
    //     );
    //     log.info("Phone registry updated", { jobId: job.id, branchId, reqId });

    //     if (outstandingAmount > 0) {
    //       await pool.query(
    //         `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
    //          VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
    //         [uuidv4(), orderId, branchId, encryptedPhone, outstandingAmount]
    //       );
    //       log.info("Outstanding record inserted", { jobId: job.id, orderId, outstandingAmount, reqId });
    //     } else {
    //       log.info("No outstanding amount — skipping insert", { jobId: job.id, orderId, reqId });
    //     }
    //   } catch (outErr) {
    //     log.error("Phone registry / outstanding update failed", {
    //       jobId: job.id, orderId, outstandingAmount, errorMessage: outErr.message, reqId,
    //     });
    //   }
    // }

    // ============================
    // STEP 9: Add Bill Job
    // ============================
    try {
      await addBillJob(orderId);
      log.info("Bill job added", { orderId, jobId: job.id, reqId });
    } catch (billErr) {
      log.error("Bill job failed", { orderId, jobId: job.id, errorMessage: billErr.message, reqId });
    }

    // ============================
    // STEP 10: Publish KDS Event
    // ============================
    if (orderServeType !== "dinein") {
       
    try {
      const orderPayload = {
        event: "kds:update",
        type: "new-order",
        branchId,
        orderId,
        branchName: branchDetails.branchName,
        orderServeType,
        serveNo,
        time: now.toTimeString().slice(0, 8),
        createdBy: {
          role: userType === "employee" ? "staff" : userType,
        },
        items: cartItems.map((item) => ({
          productName: item.name,
          quantity: item.qty,
          customerNote: item.note || "",
        })),
        // DELIVERY fields — encrypted (frontend decrypt karega)
      ...(orderServeType === "delivery" && {
  deliveryDetails: {
    customerName: customerName,
    deliveryAddress: deliveryAddress,
    landmark: landmark,
    customerPhone: customerPhone,  // add karo
  },
        }),
      };

      await redisPub.publish("KDS_EVENT", JSON.stringify(orderPayload));
      log.info("KDS event published", { jobId: job.id, orderId, branchId, itemCount: orderPayload.items.length, reqId });
    } catch (kdsErr) {
      log.error("KDS event failed", { orderId, errorMessage: kdsErr.message, reqId });
    }
  }
    // ============================
    // STEP 11: Publish ORDER_EVENT
    // ============================
if (orderServeType !== "dinein") {
  await redis.publish("ORDER_EVENT", JSON.stringify({ event: "orderPlaced", branchId: branchId }));
  log.info("Order event published", { jobId: job.id, orderId, branchId, reqId });
}

    const processingTime = Date.now() - startTime;
    log.performance("Cash order processing", processingTime, {
      jobId: job.id, orderId, invoiceNo, serveNo, success: true, reqId,
    });

    return {
      success: true,
      orderId,
      invoiceNo,
      serveNo,
      total: grandTotal,
      notificationMethod: notificationMethod || "paper",
      customerPhone: customerPhone || null,
    };

  } catch (err) {
    const processingTime = Date.now() - startTime;
    log.error("Cash order processing failed", {
      jobId: job.id, userId, userType, branchId, orderId,
      errorMessage: err.message, errorStack: err.stack,
      processingTime: `${processingTime}ms`, reqId,
    });
    await unlockCart(userId, userType, "processing_error");
    throw err;
  }
});

// ===================================
// EVENT HANDLERS
// ===================================
mainOrderQueue.on("completed", (job, result) => {
  log.info("Cash order job completed", {
    jobId: job.id, orderId: result.orderId,
    invoiceNo: result.invoiceNo, serveNo: result.serveNo, success: true,
  });
});

mainOrderQueue.on("failed", (job, err) => {
  log.error("Cash order job failed", {
    jobId: job.id, errorMessage: err.message,
    attemptsMade: job.attemptsMade, failedReason: err.failedReason || "unknown",
  });
});

mainOrderQueue.on("error", (error) => {
  log.error("Queue error occurred", { errorMessage: error.message, errorStack: error.stack });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
async function gracefulShutdown(signal) {
  log.info("Shutdown signal received", { signal });
  try {
    log.info("Closing order queue...");
    await mainOrderQueue.close();
    log.info("Order worker shutdown complete");
    process.exit(0);
  } catch (err) {
    log.error("Error during shutdown", { errorMessage: err.message, errorStack: err.stack });
    process.exit(1);
  }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// ===================================
// WORKER STARTUP
// ===================================
log.info("Order worker initialized", {
  nodeEnv: process.env.NODE_ENV || "development",
  workerType: "cash-order-processor",
  features: [
    "Cart validation",
    "Calculation validation",
    "Cash order logic (no platform fees)",
    "Outstanding due handling",
    "Atomic transactions",
    "Delivery support with encryption",
    "Comprehensive logging",
  ],
});
// // ===================================================================================================
// // ORDER WORKER - Background Job Processor (Improved with Validations)
// // ===================================================================================================
 
// import dotenv from "dotenv";
// import mongoose from "mongoose";
// import pool from "../data-source.js";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import Order from "../models/mod-orders.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import TableCart from "../models/mod-tablecart.js";
// import { log } from "../utility/winston-log-worker.js";
// import { getNextCounter } from "../HelperFunctions/counterManager.js";
// import { addBillJob } from "../queue/bill-to-pdf.js";
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";
// import { redisClient as redis, redisPub } from "../config/redis.js";
 
// dotenv.config();
 
// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET;
 
// // ===================================
// // HELPER FUNCTIONS
// // ===================================
// const verifyJobSignature = (jobData) => {
//   const { signature, orderId, userId, reqId } = jobData;
//   const expectedSig = crypto
//     .createHmac('sha256', CASH_ORDER_Q_SECRET)
//     .update(JSON.stringify({ orderId, userId, reqId }))
//     .digest('hex');
//   return signature === expectedSig;
// };
 
// async function getBranchDetails(branchId) {
//   try {
//     const result = await pool.query(
//       `SELECT 
//         branch_name, 
//         address,
//         CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
//         CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
//       FROM branches 
//       WHERE branch_id = $1`,
//       [branchId]
//     );
//     if (result.rows.length > 0) {
//       return {
//         branchName: result.rows[0].branch_name,
//         address: result.rows[0].address || "",
//         gstNumber: result.rows[0].gst_number,
//         fssaiLicenseNo: result.rows[0].fssai_license_no
//       };
//     }
//     return { branchName: `Branch ${branchId}`, address: "", gstNumber: null, fssaiLicenseNo: null };
//   } catch (err) {
//     log.error("getBranchDetails: Failed", { branchId, errorMessage: err.message, errorStack: err.stack });
//     return { branchName: `Branch ${branchId}`, address: "", gstNumber: null, fssaiLicenseNo: null };
//   }
// }
 
// async function unlockCart(userId, userType, reason = "manual") {
//   try {
//     await redis.del(`cart:lock:${userId}`);
//     log.info("Cart unlocked", { userId, userType, reason });
//   } catch (err) {
//     log.error("Cart unlock failed", { userId, userType, reason, errorMessage: err.message });
//   }
// }
 
// async function getUserName(userId, userType) {
//   let userName = null;
//   if (userType === "admin") {
//     try {
//       const userResult = await pool.query("SELECT name FROM users WHERE customer_id = $1", [userId]);
//       userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
//     } catch (err) {
//       log.error("Failed to fetch admin name", { userId, errorMessage: err.message });
//     }
//   } else if (userType === "employee" || userType === "staff") {
//     try {
//       const staffResult = await pool.query("SELECT staff_name FROM branch_staff WHERE staff_id = $1", [userId]);
//       userName = staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
//     } catch (err) {
//       log.error("Failed to fetch employee name", { userId, errorMessage: err.message });
//     }
//   }
//   return userName;
// }
 
// function encryptPhone(phone) {
//   if (!phone) return null;
//   const algorithm = 'aes-256-cbc';
//   const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, 'hex');
//   // Fixed IV — same phone hamesha same encrypted value dega (DB query match ke liye)
//   const iv = Buffer.from(process.env.PHONE_ENCRYPTION_IV, 'hex');
//   const cipher = crypto.createCipheriv(algorithm, key, iv);
//   let encrypted = cipher.update(phone, 'utf8', 'hex');
//   encrypted += cipher.final('hex');
//   return encrypted;
// }
 
// // ===================================
// // MAIN WORKER PROCESSOR
// // ===================================
// mainOrderQueue.process(async (job) => {
//   const startTime = Date.now();
 
//   if (!verifyJobSignature(job.data)) {
//     throw new Error('Invalid job signature - unauthorized job detected');
//   }
 
//   const {
//     userId,
//     userType,
//     orderServeType,
//     paymentMethod,
//     branchId,
//       tableId,
//     tableNumber,
//     notificationMethod,
//     customerPhone,
//     orderId,
//     reqId,
//     amountPaid: rawAmountPaid,
//   } = job.data;
 
//   log.info("Cash order processing started", {
//     jobId: job.id, userId, userType, branchId, orderId,
//     orderServeType, notificationMethod: notificationMethod || "paper", reqId
//   });
 
//   try {
//     // ============================
//     // STEP 1: Fetch Branch Details
//     // ============================
//     const branchDetails = await getBranchDetails(branchId);
//     log.info("Branch details fetched", {
//       jobId: job.id, branchId, branchName: branchDetails.branchName,
//       hasGST: !!branchDetails.gstNumber, hasFSSAI: !!branchDetails.fssaiLicenseNo, reqId
//     });
 
//     // ============================
//     // STEP 2: Get User Name
//     // ============================
//     const userName = await getUserName(userId, userType);
 
//     // ============================
//     // STEP 3: Fetch & Validate Cart Items
//     // ============================
//     let cart;
// if (userType === "admin" && tableId) {
//   cart = await TableCart.findOne({ tableId });
// } else if (userType === "admin") {
//   cart = await AdminCart.findOne({ adminId: userId });
// } else if ((userType === "staff" || userType === "employee") && tableId) {
//   cart = await TableCart.findOne({ tableId });
// } else if (userType === "staff" || userType === "employee") {
//   cart = await StaffCart.findOne({ staffId: userId });
// } else if (userType === "guest") {
//   cart = await GuestCart.findOne({ guestId: userId });
// }
//     // let cart;
//     // if (userType === "admin") {
//     //   cart = await AdminCart.findOne({ adminId: userId });
//     // } else if (userType === "staff" || userType === "employee") {
//     //   cart = await StaffCart.findOne({ staffId: userId });
//     // } else if (userType === "guest") {
//     //   cart = await GuestCart.findOne({ guestId: userId });
//     // }
 
//     if (!cart || !cart.items || cart.items.length === 0) {
//       log.error("Cart items missing or empty", { jobId: job.id, orderId, userId, userType, reqId });
//       await unlockCart(userId, userType, "invalid_cart_data");
//       throw new Error("Invalid job data - cart items missing");
//     }
 
//     const cartItems = cart.items;
//     const invalidItem = cartItems.find(
//       (item) => !item.price || !item.qty || item.price <= 0 || item.qty <= 0
//     );
 
//     if (invalidItem) {
//       log.error("Corrupt cart data - invalid item", {
//         jobId: job.id, orderId, userId, userType,
//         invalidItem: { productId: invalidItem.productId, name: invalidItem.name, price: invalidItem.price, qty: invalidItem.qty },
//         reqId
//       });
//       await unlockCart(userId, userType, "corrupt_cart_data");
//       throw new Error("Corrupt cart data - invalid price or quantity");
//     }
 
//     log.info("Cart validated successfully", { jobId: job.id, orderId, itemCount: cartItems.length, reqId });
 
//     // ============================
//     // STEP 4: Calculate Billing
//     // ============================
//     let subtotal;
//     try {
//       subtotal = cartItems.reduce((sum, item) => sum + item.price * item.qty, 0);
//       if (isNaN(subtotal) || subtotal <= 0) throw new Error("Invalid subtotal calculation");
//     } catch (calcError) {
//       log.error("Subtotal calculation failed", { jobId: job.id, orderId, errorMessage: calcError.message, reqId });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Math/data error in subtotal calculation");
//     }
 
//     let foodTax = 0;
//     try {
//       if (branchDetails.gstNumber) {
//         foodTax = Math.round(subtotal * 0.05 * 100) / 100;
//         if (isNaN(foodTax)) throw new Error("Invalid foodTax calculation");
//       }
//     } catch (taxError) {
//       log.error("Food tax calculation failed", { jobId: job.id, orderId, errorMessage: taxError.message, reqId });
//       await unlockCart(userId, userType, "calculation_error");
//       throw taxError;
//     }
 
//     const platformFee = 0;
//     const convenienceFee = 0;
//     const serviceChargeTax = 0;
 
//     let total;
//     try {
//       total = subtotal + foodTax + platformFee + convenienceFee + serviceChargeTax;
//       if (isNaN(total) || total <= 0) throw new Error("Invalid total amount");
//     } catch (totalError) {
//       log.error("Total calculation failed", { jobId: job.id, orderId, errorMessage: totalError.message, reqId });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Data integrity fail - invalid total amount");
//     }
 
//     log.info("Billing calculated", {
//       jobId: job.id, orderId, subtotal, foodTax, platformFee, total,
//       itemCount: cartItems.length, gstApplied: !!branchDetails.gstNumber, reqId
//     });
 
//     // ============================
//     // STEP 4.4: Fetch Outstanding Due
//     // ============================
//     let outstandingDue = 0;
//     if (customerPhone) {
//       try {
//         // Phone encrypt karke query karo — deterministic encryption se match hoga
//         const encryptedPhoneForQuery = encryptPhone(customerPhone);
//         const outResult = await pool.query(
//           `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
//            FROM outstanding_records
//            WHERE branch_id = $1 AND customer_phone = $2`,
//           [branchId, encryptedPhoneForQuery]
//         );
//         outstandingDue = parseFloat(outResult.rows[0].total_outstanding) || 0;
//       } catch (outErr) {
//         log.error("Outstanding fetch failed", { jobId: job.id, orderId, errorMessage: outErr.message, reqId });
//         // Non-blocking — continue with 0
//       }
//     }
 
//     const grandTotal = Number((total + outstandingDue).toFixed(2));
 
//     log.info("Grand total calculated", { jobId: job.id, orderId, total, outstandingDue, grandTotal, reqId });
 
//     // ============================
//     // STEP 4.5: Calculate Amount Paid & Outstanding
//     // ============================
//     let finalAmountPaid;
//     let outstandingAmount = 0;
 
//     if (rawAmountPaid === null || rawAmountPaid === undefined) {
//       finalAmountPaid = grandTotal;
//     } else {
//       const paid = parseFloat(rawAmountPaid);
//       if (isNaN(paid)) {
//         await unlockCart(userId, userType, "invalid_amount_paid");
//         throw new Error("Invalid amountPaid value");
//       }
//       if (paid > grandTotal) {
//         log.error("amountPaid exceeds grandTotal", { orderId, paid, grandTotal, reqId });
//         await unlockCart(userId, userType, "invalid_amount_paid");
//         throw new Error("amountPaid cannot be greater than total amount");
//       }
//       finalAmountPaid = paid;
//       outstandingAmount = Math.round((grandTotal - paid) * 100) / 100;
//     }
 
//     log.info("Amount paid calculated", {
//       jobId: job.id, orderId, grandTotal, finalAmountPaid, outstandingAmount, reqId
//     });
 
//     // ============================
//     // STEP 5: Generate ServeNo & Invoice
//     // ============================
//     let serveNo;
//     let queueNo = await getNextCounter(branchId, "queue");
 
//     if (orderServeType === "takeaway") {
//       const takeaway = await getNextCounter(branchId, "takeaway");
//       serveNo = `TA-${takeaway}`;
//     } else if (orderServeType === "dinein") {
//       const dinein = await getNextCounter(branchId, "dinein");
//       serveNo = `DI-${dinein}`;
//     } else if (orderServeType === "table") {
//       const table = await getNextCounter(branchId, "table");
//       serveNo = `TN-${table}`;
//     }
 
//     // const redisKey = `branch_bill_inv_docs:invoice:${branchId}`;
//     const gstSuffix = branchDetails.gstNumber ? 'gst' : 'non-gst';
// const redisKey = `branch_bill_inv_docs:invoice:${branchId}:${gstSuffix}`;
//     const current = await redis.hincrby(redisKey, "current", 1);
//     const prefix = await redis.hget(redisKey, "prefix");
//     const invoiceNo = `${prefix}-${current}`;
 
//     log.info("ServeNo and Invoice generated", { jobId: job.id, orderId, serveNo, queueNo, invoiceNo, reqId });
 
//     // ============================
//     // STEP 6: Create Order Document
//     // ============================
//     const now = new Date();
 
//     const newOrder = new Order({
//       branch: {
//         branchId: branchId,
//         branchName: branchDetails.branchName,
//         address: branchDetails.address,
//         gstNumber: branchDetails.gstNumber,
//         fssaiLicenseNo: branchDetails.fssaiLicenseNo
//       },
//       orderId: orderId,
//       invoiceNo: invoiceNo,
//       qrCode: null,
//       queueNo: Number(queueNo),
//       date: now,
//       time: now.toTimeString().slice(0, 8),
//       orderStatus: "pending",
//       orderServeType: orderServeType,
//       serveNo: serveNo,
//       tableNumber: tableNumber || null,
//       orderNotificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
//       billingDetails: {
//         subtotal: subtotal,
//         foodTax: foodTax,
//         foodTaxRate: branchDetails.gstNumber ? 5 : 0,
//         platformFee: platformFee,
//         convenienceFee: convenienceFee,
//         convenienceFeeRate: 0,
//         serviceChargeTax: serviceChargeTax,
//         serviceChargeTaxRate: 0,
//         discount: 0,
//         roundOff: 0,
//         total: grandTotal,
//         amountPaid: finalAmountPaid,
//         paymentMethod: paymentMethod || "cash",
//         paymentStatus: "paid",
//         transactionId: null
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
//       statusHistory: [{ status: "pending", timestamp: now }],
//       createdBy: {
//         id: userId,
//         role: userType === "employee" ? "staff" : userType,
//         name: userName
//       },
//     });
 
//     log.info("Order document created", { jobId: job.id, orderId, invoiceNo, serveNo, grandTotal, reqId });
 
//     // ============================
//     // STEP 7: Save Order + Clear Cart
//     // ============================
//     const session = await mongoose.startSession();
//     session.startTransaction();
 
//     try {
//       await Order.create([newOrder], { session });
//       if (cart) {
//         cart.items = [];
//         await cart.save({ session });
//       }
//       await session.commitTransaction();
//       session.endSession();
 
//       log.info("Order created and cart cleared", {
//         jobId: job.id, orderId, invoiceNo, serveNo, branchId,
//         grandTotal, notificationMethod: notificationMethod || "paper",
//         createdBy: userName || userType, reqId
//       });
//     } catch (err) {
//       await session.abortTransaction();
//       session.endSession();
//       log.error("Order creation failed - rolled back", {
//         jobId: job.id, orderId, errorMessage: err.message, errorStack: err.stack, reqId
//       });
//       await unlockCart(userId, userType, "transaction_error");
//       throw err;
//     }
 
//     // ============================
//     // STEP 8: Unlock Cart
//     // ============================
//     await unlockCart(userId, userType, "order_completed");
 
//     // ============================
//     // STEP 8.5: Phone Registry + Outstanding Records
//     // ============================
// if (customerPhone) {
//   try {
//     const encryptedPhone = encryptPhone(customerPhone);
//     console.log("[8.5] customerPhone:", customerPhone);
//     console.log("[8.5] encryptedPhone:", encryptedPhone);
//     console.log("[8.5] branchId:", branchId);

//     await pool.query(
//       `INSERT INTO customer_phone_registry (id, phone_number, branch_id, created_at, updated_at)
//        VALUES ($1, $2, $3, NOW(), NOW())
//        ON CONFLICT (phone_number, branch_id) DO NOTHING`,
//       [uuidv4(), encryptedPhone, branchId]
//     );
//     console.log("[8.5] Registry insert done");
//     log.info("Phone registry updated", { jobId: job.id, branchId, reqId });

//     if (outstandingAmount > 0) {
//       await pool.query(
//         `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
//          VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
//         [uuidv4(), orderId, branchId, encryptedPhone, outstandingAmount]
//       );
//       console.log("[8.5] Outstanding insert done:", outstandingAmount);
//       log.info("Outstanding record inserted", {
//         jobId: job.id, orderId, outstandingAmount, reqId
//       });
//     } else {
//       console.log("[8.5] No outstanding — skipping");
//       log.info("No outstanding amount — skipping insert", {
//         jobId: job.id, orderId, reqId
//       });
//     }

//   } catch (outErr) {
//     console.error("[8.5] ERROR:", outErr.message);
//     log.error("Phone registry / outstanding update failed", {
//       jobId: job.id, orderId, outstandingAmount, errorMessage: outErr.message, reqId
//     });
//   }
// }
 
//     // ============================
//     // STEP 9: Add Bill Job
//     // ============================
//     try {
//       await addBillJob(orderId);
//       log.info("Bill job added", { orderId, jobId: job.id, reqId });
//     } catch (billErr) {
//       log.error("Bill job failed", { orderId, jobId: job.id, errorMessage: billErr.message, reqId });
//     }
 
//     // ============================
//     // STEP 10: Publish KDS Event
//     // ============================
//     try {
//       const orderPayload = {
//         event: "kds:update",
//         type: "new-order",
//         branchId,
//         orderId,
//         branchName: branchDetails.branchName,
//         orderServeType,
//         serveNo,
//         time: now.toTimeString().slice(0, 8),
//         createdBy: {
//           role: userType === "employee" ? "staff" : userType,
//         },
//         items: cartItems.map((item) => ({
//           productName: item.name,
//           quantity: item.qty,
//           customerNote: item.note || "",
//         })),
//       };
 
//       await redisPub.publish("KDS_EVENT", JSON.stringify(orderPayload));
//       log.info("KDS event published", { jobId: job.id, orderId, branchId, itemCount: orderPayload.items.length, reqId });
//     } catch (kdsErr) {
//       log.error("KDS event failed", { orderId, errorMessage: kdsErr.message, reqId });
//     }
 
//     // ============================
//     // STEP 11: Publish ORDER_EVENT
//     // ============================
//     await redis.publish("ORDER_EVENT", JSON.stringify({ event: "orderPlaced", branchId: branchId }));
//     log.info("Order event published", { jobId: job.id, orderId, branchId, reqId });
 
//     const processingTime = Date.now() - startTime;
//     log.performance("Cash order processing", processingTime, {
//       jobId: job.id, orderId, invoiceNo, serveNo, success: true, reqId
//     });
 
//     return {
//       success: true,
//       orderId,
//       invoiceNo,
//       serveNo,
//       total: grandTotal,
//       notificationMethod: notificationMethod || "paper",
//       customerPhone: customerPhone || null,
//     };
 
//   } catch (err) {
//     const processingTime = Date.now() - startTime;
//     log.error("Cash order processing failed", {
//       jobId: job.id, userId, userType, branchId, orderId,
//       errorMessage: err.message, errorStack: err.stack,
//       processingTime: `${processingTime}ms`, reqId
//     });
//     await unlockCart(userId, userType, "processing_error");
//     throw err;
//   }
// });
 
// // ===================================
// // EVENT HANDLERS
// // ===================================
// mainOrderQueue.on("completed", (job, result) => {
//   log.info("Cash order job completed", {
//     jobId: job.id, orderId: result.orderId,
//     invoiceNo: result.invoiceNo, serveNo: result.serveNo, success: true
//   });
// });
 
// mainOrderQueue.on("failed", (job, err) => {
//   log.error("Cash order job failed", {
//     jobId: job.id, errorMessage: err.message,
//     attemptsMade: job.attemptsMade, failedReason: err.failedReason || "unknown"
//   });
// });
 
// mainOrderQueue.on("error", (error) => {
//   log.error("Queue error occurred", { errorMessage: error.message, errorStack: error.stack });
// });
 
// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// async function gracefulShutdown(signal) {
//   log.info("Shutdown signal received", { signal });
//   try {
//     log.info("Closing order queue...");
//     await mainOrderQueue.close();
//     log.info("Order worker shutdown complete");
//     process.exit(0);
//   } catch (err) {
//     log.error("Error during shutdown", { errorMessage: err.message, errorStack: err.stack });
//     process.exit(1);
//   }
// }
 
// process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
// process.on("SIGINT", () => gracefulShutdown("SIGINT"));
 
// // ===================================
// // WORKER STARTUP
// // ===================================
// log.info("Order worker initialized", {
//   nodeEnv: process.env.NODE_ENV || "development",
//   workerType: "cash-order-processor",
//   features: [
//     "Cart validation",
//     "Calculation validation",
//     "Cash order logic (no platform fees)",
//     "Outstanding due handling",
//     "Atomic transactions",
//     "Comprehensive logging"
//   ]
// });


































// // ===================================================================================================
// // ORDER WORKER - Background Job Processor (Improved with Validations)
// // ===================================================================================================

// import dotenv from "dotenv";
// import mongoose from "mongoose";
// import pool from "../data-source.js";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import Order from "../models/mod-orders.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import { log } from "../utility/winston-log-worker.js";
// import { getNextCounter } from "../HelperFunctions/counterManager.js";
// import { addBillJob } from "../queue/bill-to-pdf.js";
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";
// import { redisClient as redis, redisPub } from "../config/redis.js";

// dotenv.config();

// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET;

// // ===================================
// // HELPER FUNCTIONS
// // ===================================
// const verifyJobSignature = (jobData) => {
//   const { signature, orderId, userId, reqId } = jobData;
//   const expectedSig = crypto
//     .createHmac('sha256', CASH_ORDER_Q_SECRET)
//     .update(JSON.stringify({ orderId, userId, reqId }))
//     .digest('hex');
//   return signature === expectedSig;
// };

// async function getBranchDetails(branchId) {
//   try {
//     const result = await pool.query(
//       `SELECT 
//         branch_name, 
//         address,
//         CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
//         CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
//       FROM branches 
//       WHERE branch_id = $1`,
//       [branchId]
//     );
//     if (result.rows.length > 0) {
//       return {
//         branchName: result.rows[0].branch_name,
//         address: result.rows[0].address || "",
//         gstNumber: result.rows[0].gst_number,
//         fssaiLicenseNo: result.rows[0].fssai_license_no
//       };
//     }
//     return { branchName: `Branch ${branchId}`, address: "", gstNumber: null, fssaiLicenseNo: null };
//   } catch (err) {
//     log.error("getBranchDetails: Failed", { branchId, errorMessage: err.message, errorStack: err.stack });
//     return { branchName: `Branch ${branchId}`, address: "", gstNumber: null, fssaiLicenseNo: null };
//   }
// }

// async function unlockCart(userId, userType, reason = "manual") {
//   try {
//     await redis.del(`cart:lock:${userId}`);
//     log.info("Cart unlocked", { userId, userType, reason });
//   } catch (err) {
//     log.error("Cart unlock failed", { userId, userType, reason, errorMessage: err.message });
//   }
// }

// async function getUserName(userId, userType) {
//   let userName = null;
//   if (userType === "admin") {
//     try {
//       const userResult = await pool.query("SELECT name FROM users WHERE customer_id = $1", [userId]);
//       userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
//     } catch (err) {
//       log.error("Failed to fetch admin name", { userId, errorMessage: err.message });
//     }
//   } else if (userType === "employee" || userType === "staff") {
//     try {
//       const staffResult = await pool.query("SELECT staff_name FROM branch_staff WHERE staff_id = $1", [userId]);
//       userName = staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
//     } catch (err) {
//       log.error("Failed to fetch employee name", { userId, errorMessage: err.message });
//     }
//   }
//   return userName;
// }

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

// // ===================================
// // MAIN WORKER PROCESSOR
// // ===================================
// mainOrderQueue.process(async (job) => {
//   const startTime = Date.now();

//   if (!verifyJobSignature(job.data)) {
//     throw new Error('Invalid job signature - unauthorized job detected');
//   }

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
//     reqId,
//     amountPaid: rawAmountPaid,
//   } = job.data;

//   log.info("Cash order processing started", {
//     jobId: job.id, userId, userType, branchId, orderId,
//     orderServeType, notificationMethod: notificationMethod || "paper", reqId
//   });

//   try {
//     // ============================
//     // STEP 1: Fetch Branch Details
//     // ============================
//     const branchDetails = await getBranchDetails(branchId);
//     log.info("Branch details fetched", {
//       jobId: job.id, branchId, branchName: branchDetails.branchName,
//       hasGST: !!branchDetails.gstNumber, hasFSSAI: !!branchDetails.fssaiLicenseNo, reqId
//     });

//     // ============================
//     // STEP 2: Get User Name
//     // ============================
//     const userName = await getUserName(userId, userType);

//     // ============================
//     // STEP 3: Fetch & Validate Cart Items
//     // ============================
//     let cart;
//     if (userType === "admin") {
//       cart = await AdminCart.findOne({ adminId: userId });
//     } else if (userType === "staff" || userType === "employee") {
//       cart = await StaffCart.findOne({ staffId: userId });
//     } else if (userType === "guest") {
//       cart = await GuestCart.findOne({ guestId: userId });
//     }

//     if (!cart || !cart.items || cart.items.length === 0) {
//       log.error("Cart items missing or empty", { jobId: job.id, orderId, userId, userType, reqId });
//       await unlockCart(userId, userType, "invalid_cart_data");
//       throw new Error("Invalid job data - cart items missing");
//     }

//     const cartItems = cart.items;
//     const invalidItem = cartItems.find(
//       (item) => !item.price || !item.qty || item.price <= 0 || item.qty <= 0
//     );

//     if (invalidItem) {
//       log.error("Corrupt cart data - invalid item", {
//         jobId: job.id, orderId, userId, userType,
//         invalidItem: { productId: invalidItem.productId, name: invalidItem.name, price: invalidItem.price, qty: invalidItem.qty },
//         reqId
//       });
//       await unlockCart(userId, userType, "corrupt_cart_data");
//       throw new Error("Corrupt cart data - invalid price or quantity");
//     }

//     log.info("Cart validated successfully", { jobId: job.id, orderId, itemCount: cartItems.length, reqId });

//     // ============================
//     // STEP 4: Calculate Billing
//     // ============================
//     let subtotal;
//     try {
//       subtotal = cartItems.reduce((sum, item) => sum + item.price * item.qty, 0);
//       if (isNaN(subtotal) || subtotal <= 0) throw new Error("Invalid subtotal calculation");
//     } catch (calcError) {
//       log.error("Subtotal calculation failed", { jobId: job.id, orderId, errorMessage: calcError.message, reqId });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Math/data error in subtotal calculation");
//     }

//     let foodTax = 0;
//     try {
//       if (branchDetails.gstNumber) {
//         foodTax = Math.round(subtotal * 0.05 * 100) / 100;
//         if (isNaN(foodTax)) throw new Error("Invalid foodTax calculation");
//       }
//     } catch (taxError) {
//       log.error("Food tax calculation failed", { jobId: job.id, orderId, errorMessage: taxError.message, reqId });
//       await unlockCart(userId, userType, "calculation_error");
//       throw taxError;
//     }

//     const platformFee = 0;
//     const convenienceFee = 0;
//     const serviceChargeTax = 0;

//     let total;
//     try {
//       total = subtotal + foodTax + platformFee + convenienceFee + serviceChargeTax;
//       if (isNaN(total) || total <= 0) throw new Error("Invalid total amount");
//     } catch (totalError) {
//       log.error("Total calculation failed", { jobId: job.id, orderId, errorMessage: totalError.message, reqId });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Data integrity fail - invalid total amount");
//     }

//     log.info("Billing calculated", {
//       jobId: job.id, orderId, subtotal, foodTax, platformFee, total,
//       itemCount: cartItems.length, gstApplied: !!branchDetails.gstNumber, reqId
//     });

//     // ============================
//     // STEP 4.4: Fetch Outstanding Due
//     // ============================
//     let outstandingDue = 0;
//     if (customerPhone) {
//       try {
//         const outResult = await pool.query(
//           `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
//            FROM outstanding_records
//            WHERE branch_id = $1 AND customer_phone = $2`,
//           [branchId, customerPhone]
//         );
//         outstandingDue = parseFloat(outResult.rows[0].total_outstanding) || 0;
//       } catch (outErr) {
//         log.error("Outstanding fetch failed", { jobId: job.id, orderId, errorMessage: outErr.message, reqId });
//         // Non-blocking — continue with 0
//       }
//     }

//     const grandTotal = Number((total + outstandingDue).toFixed(2));

//     log.info("Grand total calculated", { jobId: job.id, orderId, total, outstandingDue, grandTotal, reqId });

//     // ============================
//     // STEP 4.5: Calculate Amount Paid & Outstanding
//     // ============================
//     let finalAmountPaid;
//     let outstandingAmount = 0;

//     if (rawAmountPaid === null || rawAmountPaid === undefined) {
//       finalAmountPaid = grandTotal;
//     } else {
//       const paid = parseFloat(rawAmountPaid);
//       if (isNaN(paid)) {
//         await unlockCart(userId, userType, "invalid_amount_paid");
//         throw new Error("Invalid amountPaid value");
//       }
//       if (paid > grandTotal) {
//         log.error("amountPaid exceeds grandTotal", { orderId, paid, grandTotal, reqId });
//         await unlockCart(userId, userType, "invalid_amount_paid");
//         throw new Error("amountPaid cannot be greater than total amount");
//       }
//       finalAmountPaid = paid;
//       outstandingAmount = Math.round((grandTotal - paid) * 100) / 100;
//     }

//     log.info("Amount paid calculated", {
//       jobId: job.id, orderId, grandTotal, finalAmountPaid, outstandingAmount, reqId
//     });

//     // ============================
//     // STEP 5: Generate ServeNo & Invoice
//     // ============================
//     let serveNo;
//     let queueNo = await getNextCounter(branchId, "queue");

//     if (orderServeType === "takeaway") {
//       const takeaway = await getNextCounter(branchId, "takeaway");
//       serveNo = `TA-${takeaway}`;
//     } else if (orderServeType === "dinein") {
//       const dinein = await getNextCounter(branchId, "dinein");
//       serveNo = `DI-${dinein}`;
//     } else if (orderServeType === "table") {
//       const table = await getNextCounter(branchId, "table");
//       serveNo = `TN-${table}`;
//     }

//     // const redisKey = `branch_bill_inv_docs:invoice:${branchId}`;
//     const gstSuffix = branchDetails.gstNumber ? 'gst' : 'non-gst';
// const redisKey = `branch_bill_inv_docs:invoice:${branchId}:${gstSuffix}`;
//     const current = await redis.hincrby(redisKey, "current", 1);
//     const prefix = await redis.hget(redisKey, "prefix");
//     const invoiceNo = `${prefix}-${current}`;

//     log.info("ServeNo and Invoice generated", { jobId: job.id, orderId, serveNo, queueNo, invoiceNo, reqId });

//     // ============================
//     // STEP 6: Create Order Document
//     // ============================
//     const now = new Date();

//     const newOrder = new Order({
//       branch: {
//         branchId: branchId,
//         branchName: branchDetails.branchName,
//         address: branchDetails.address,
//         gstNumber: branchDetails.gstNumber,
//         fssaiLicenseNo: branchDetails.fssaiLicenseNo
//       },
//       orderId: orderId,
//       invoiceNo: invoiceNo,
//       qrCode: null,
//       queueNo: Number(queueNo),
//       date: now,
//       time: now.toTimeString().slice(0, 8),
//       orderStatus: "pending",
//       orderServeType: orderServeType,
//       serveNo: serveNo,
//       tableNumber: tableNumber || null,
//       orderNotificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
//       billingDetails: {
//         subtotal: subtotal,
//         foodTax: foodTax,
//         foodTaxRate: branchDetails.gstNumber ? 5 : 0,
//         platformFee: platformFee,
//         convenienceFee: convenienceFee,
//         convenienceFeeRate: 0,
//         serviceChargeTax: serviceChargeTax,
//         serviceChargeTaxRate: 0,
//         discount: 0,
//         roundOff: 0,
//         total: grandTotal,
//         amountPaid: finalAmountPaid,
//         paymentMethod: paymentMethod || "cash",
//         paymentStatus: "paid",
//         transactionId: null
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
//       statusHistory: [{ status: "pending", timestamp: now }],
//       createdBy: {
//         id: userId,
//         role: userType === "employee" ? "staff" : userType,
//         name: userName
//       },
//     });

//     log.info("Order document created", { jobId: job.id, orderId, invoiceNo, serveNo, grandTotal, reqId });

//     // ============================
//     // STEP 7: Save Order + Clear Cart
//     // ============================
//     const session = await mongoose.startSession();
//     session.startTransaction();

//     try {
//       await Order.create([newOrder], { session });
//       if (cart) {
//         cart.items = [];
//         await cart.save({ session });
//       }
//       await session.commitTransaction();
//       session.endSession();

//       log.info("Order created and cart cleared", {
//         jobId: job.id, orderId, invoiceNo, serveNo, branchId,
//         grandTotal, notificationMethod: notificationMethod || "paper",
//         createdBy: userName || userType, reqId
//       });
//     } catch (err) {
//       await session.abortTransaction();
//       session.endSession();
//       log.error("Order creation failed - rolled back", {
//         jobId: job.id, orderId, errorMessage: err.message, errorStack: err.stack, reqId
//       });
//       await unlockCart(userId, userType, "transaction_error");
//       throw err;
//     }

//     // ============================
//     // STEP 8: Unlock Cart
//     // ============================
//     await unlockCart(userId, userType, "order_completed");

//     // ============================
//     // STEP 8.5: Update Outstanding Records
//     // ============================
//     if (customerPhone) {
//       try {
//         // Pehle purane saare records delete karo is phone ke
//         await pool.query(
//           `DELETE FROM outstanding_records WHERE branch_id = $1 AND customer_phone = $2`,
//           [branchId, customerPhone]
//         );

//         // Agar kuch outstanding bacha hai tabhi naya insert karo
//         if (outstandingAmount > 0) {
//           await pool.query(
//             `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
//              VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
//             [uuidv4(), orderId, branchId, customerPhone, outstandingAmount]
//           );
//           log.info("Outstanding record updated", {
//             jobId: job.id, orderId, outstandingAmount, reqId
//           });
//         } else {
//           log.info("Outstanding fully cleared", {
//             jobId: job.id, orderId, customerPhone, reqId
//           });
//         }
//       } catch (outErr) {
//         log.error("Outstanding record update failed", {
//           jobId: job.id, orderId, outstandingAmount, errorMessage: outErr.message, reqId
//         });
//         // Non-blocking — order already placed
//       }
//     }

//     // ============================
//     // STEP 9: Add Bill Job
//     // ============================
//     try {
//       await addBillJob(orderId);
//       log.info("Bill job added", { orderId, jobId: job.id, reqId });
//     } catch (billErr) {
//       log.error("Bill job failed", { orderId, jobId: job.id, errorMessage: billErr.message, reqId });
//     }

//     // ============================
//     // STEP 10: Publish KDS Event
//     // ============================
//     try {
//       const orderPayload = {
//         event: "kds:update",
//         type: "new-order",
//         branchId,
//         orderId,
//         branchName: branchDetails.branchName,
//         orderServeType,
//         serveNo,
//         time: now.toTimeString().slice(0, 8),
//         createdBy: {
//           role: userType === "employee" ? "staff" : userType,
//         },
//         items: cartItems.map((item) => ({
//           productName: item.name,
//           quantity: item.qty,
//           customerNote: item.note || "",
//         })),
//       };

//       await redisPub.publish("KDS_EVENT", JSON.stringify(orderPayload));
//       log.info("KDS event published", { jobId: job.id, orderId, branchId, itemCount: orderPayload.items.length, reqId });
//     } catch (kdsErr) {
//       log.error("KDS event failed", { orderId, errorMessage: kdsErr.message, reqId });
//     }

//     // ============================
//     // STEP 11: Publish ORDER_EVENT
//     // ============================
//     await redis.publish("ORDER_EVENT", JSON.stringify({ event: "orderPlaced", branchId: branchId }));
//     log.info("Order event published", { jobId: job.id, orderId, branchId, reqId });

//     const processingTime = Date.now() - startTime;
//     log.performance("Cash order processing", processingTime, {
//       jobId: job.id, orderId, invoiceNo, serveNo, success: true, reqId
//     });

//     return {
//       success: true,
//       orderId,
//       invoiceNo,
//       serveNo,
//       total: grandTotal,
//       notificationMethod: notificationMethod || "paper",
//       customerPhone: customerPhone || null,
//     };

//   } catch (err) {
//     const processingTime = Date.now() - startTime;
//     log.error("Cash order processing failed", {
//       jobId: job.id, userId, userType, branchId, orderId,
//       errorMessage: err.message, errorStack: err.stack,
//       processingTime: `${processingTime}ms`, reqId
//     });
//     await unlockCart(userId, userType, "processing_error");
//     throw err;
//   }
// });

// // ===================================
// // EVENT HANDLERS
// // ===================================
// mainOrderQueue.on("completed", (job, result) => {
//   log.info("Cash order job completed", {
//     jobId: job.id, orderId: result.orderId,
//     invoiceNo: result.invoiceNo, serveNo: result.serveNo, success: true
//   });
// });

// mainOrderQueue.on("failed", (job, err) => {
//   log.error("Cash order job failed", {
//     jobId: job.id, errorMessage: err.message,
//     attemptsMade: job.attemptsMade, failedReason: err.failedReason || "unknown"
//   });
// });

// mainOrderQueue.on("error", (error) => {
//   log.error("Queue error occurred", { errorMessage: error.message, errorStack: error.stack });
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// async function gracefulShutdown(signal) {
//   log.info("Shutdown signal received", { signal });
//   try {
//     log.info("Closing order queue...");
//     await mainOrderQueue.close();
//     log.info("Order worker shutdown complete");
//     process.exit(0);
//   } catch (err) {
//     log.error("Error during shutdown", { errorMessage: err.message, errorStack: err.stack });
//     process.exit(1);
//   }
// }

// process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
// process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// // ===================================
// // WORKER STARTUP
// // ===================================
// log.info("Order worker initialized", {
//   nodeEnv: process.env.NODE_ENV || "development",
//   workerType: "cash-order-processor",
//   features: [
//     "Cart validation",
//     "Calculation validation",
//     "Cash order logic (no platform fees)",
//     "Outstanding due handling",
//     "Atomic transactions",
//     "Comprehensive logging"
//   ]
// });




























































































// // ===================================================================================================
// // ORDER WORKER - Background Job Processor (Improved with Validations)
// // ===================================================================================================
// // Inspired by: pending-order-worker.js
// // Follows: con-createOrder-cash.js pattern
// // Schema: mod-orders.js
// // CASH ORDER: No platform fees, only 5% GST if branch has GST number
// // ===================================================================================================

// import dotenv from "dotenv";
// import mongoose from "mongoose";
// import pool from "../data-source.js";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import Order from "../models/mod-orders.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import { log } from "../utility/winston-log-worker.js";
// import { getNextCounter } from "../HelperFunctions/counterManager.js";
// import { addBillJob } from "../queue/bill-to-pdf.js";
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";
// import { redisClient as redis, redisPub } from "../config/redis.js";

// dotenv.config();

// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET;

// // ===================================
// // HELPER FUNCTIONS
// // ===================================
// const verifyJobSignature = (jobData) => {
//   const { signature, orderId, userId, reqId } = jobData;
  
//   const expectedSig = crypto
//     .createHmac('sha256', CASH_ORDER_Q_SECRET)
//     .update(JSON.stringify({ orderId, userId, reqId }))
//     .digest('hex');
  
//   return signature === expectedSig;
// };

// async function getBranchDetails(branchId) {
//   try {
//     const result = await pool.query(
//       `SELECT 
//         branch_name, 
//         address,
//         CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
//         CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
//       FROM branches 
//       WHERE branch_id = $1`,
//       [branchId]
//     );
    
//     if (result.rows.length > 0) {
//       return {
//         branchName: result.rows[0].branch_name,
//         address: result.rows[0].address || "",
//         gstNumber: result.rows[0].gst_number,
//         fssaiLicenseNo: result.rows[0].fssai_license_no
//       };
//     }
    
//     return {
//       branchName: `Branch ${branchId}`,
//       address: "",
//       gstNumber: null,
//       fssaiLicenseNo: null
//     };
//   } catch (err) {
//     log.error("getBranchDetails: Failed", {
//       branchId,
//       errorMessage: err.message,
//       errorStack: err.stack
//     });
//     return {
//       branchName: `Branch ${branchId}`,
//       address: "",
//       gstNumber: null,
//       fssaiLicenseNo: null
//     };
//   }
// }

// async function unlockCart(userId, userType, reason = "manual") {
//   try {
//     await redis.del(`cart:lock:${userId}`);
//     log.info("Cart unlocked", { userId, userType, reason });
//   } catch (err) {
//     log.error("Cart unlock failed", {
//       userId,
//       userType,
//       reason,
//       errorMessage: err.message
//     });
//   }
// }

// async function getUserName(userId, userType) {
//   let userName = null;

//   if (userType === "admin") {
//     try {
//       const userResult = await pool.query(
//         "SELECT name FROM users WHERE customer_id = $1",
//         [userId]
//       );
//       userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
//     } catch (err) {
//       log.error("Failed to fetch admin name", {
//         userId,
//         errorMessage: err.message
//       });
//     }
//   } else if (userType === "employee" || userType === "staff") {
//     try {
//       const staffResult = await pool.query(
//         "SELECT staff_name FROM branch_staff WHERE staff_id = $1",
//         [userId]
//       );
//       userName = staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
//     } catch (err) {
//       log.error("Failed to fetch employee name", {
//         userId,
//         errorMessage: err.message
//       });
//     }
//   }

//   return userName;
// }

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

// // ===================================
// // MAIN WORKER PROCESSOR
// // ===================================
// mainOrderQueue.process(async (job) => {
//   const startTime = Date.now();
  
//   if (!verifyJobSignature(job.data)) {
//     throw new Error('Invalid job signature - unauthorized job detected');
//   }
  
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
//     reqId,
//     amountPaid: rawAmountPaid,
//   } = job.data;

//   log.info("Cash order processing started", {
//     jobId: job.id,
//     userId,
//     userType,
//     branchId,
//     orderId,
//     orderServeType,
//     notificationMethod: notificationMethod || "paper",
//     reqId
//   });

//   try {
//     // ============================
//     // STEP 1: Fetch Branch Details
//     // ============================
//     const branchDetails = await getBranchDetails(branchId);

//     log.info("Branch details fetched", {
//       jobId: job.id,
//       branchId,
//       branchName: branchDetails.branchName,
//       hasGST: !!branchDetails.gstNumber,
//       hasFSSAI: !!branchDetails.fssaiLicenseNo,
//       reqId
//     });

//     // ============================
//     // STEP 2: Get User Name
//     // ============================
//     const userName = await getUserName(userId, userType);

//     // ============================
//     // STEP 3: Fetch & Validate Cart Items
//     // ============================
//     let cart;
//     if (userType === "admin") {
//       cart = await AdminCart.findOne({ adminId: userId });
//     } else if (userType === "staff" || userType === "employee") {
//       cart = await StaffCart.findOne({ staffId: userId });
//     } else if (userType === "guest") {
//       cart = await GuestCart.findOne({ guestId: userId });
//     }

//     if (!cart || !cart.items || cart.items.length === 0) {
//       log.error("Cart items missing or empty", {
//         jobId: job.id,
//         orderId,
//         userId,
//         userType,
//         reqId
//       });
//       await unlockCart(userId, userType, "invalid_cart_data");
//       throw new Error("Invalid job data - cart items missing");
//     }

//     const cartItems = cart.items;

//     const invalidItem = cartItems.find(
//       (item) => !item.price || !item.qty || item.price <= 0 || item.qty <= 0
//     );
    
//     if (invalidItem) {
//       log.error("Corrupt cart data - invalid item", {
//         jobId: job.id,
//         orderId,
//         userId,
//         userType,
//         invalidItem: {
//           productId: invalidItem.productId,
//           name: invalidItem.name,
//           price: invalidItem.price,
//           qty: invalidItem.qty
//         },
//         reqId
//       });
//       await unlockCart(userId, userType, "corrupt_cart_data");
//       throw new Error("Corrupt cart data - invalid price or quantity");
//     }

//     log.info("Cart validated successfully", {
//       jobId: job.id,
//       orderId,
//       itemCount: cartItems.length,
//       reqId
//     });

//     // ============================
//     // STEP 4: Calculate Billing
//     // ============================
//     let subtotal;
//     try {
//       subtotal = cartItems.reduce(
//         (sum, item) => sum + item.price * item.qty,
//         0
//       );

//       if (isNaN(subtotal) || subtotal <= 0) {
//         throw new Error("Invalid subtotal calculation");
//       }
//     } catch (calcError) {
//       log.error("Subtotal calculation failed", {
//         jobId: job.id,
//         orderId,
//         errorMessage: calcError.message,
//         reqId
//       });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Math/data error in subtotal calculation");
//     }

//     let foodTax = 0;
//     try {
//       if (branchDetails.gstNumber) {
//         foodTax = Math.round(subtotal * 0.05 * 100) / 100;
//         if (isNaN(foodTax)) {
//           throw new Error("Invalid foodTax calculation");
//         }
//       }
//     } catch (taxError) {
//       log.error("Food tax calculation failed", {
//         jobId: job.id,
//         orderId,
//         errorMessage: taxError.message,
//         reqId
//       });
//       await unlockCart(userId, userType, "calculation_error");
//       throw taxError;
//     }

//     const platformFee = 0;
//     const convenienceFee = 0;
//     const serviceChargeTax = 0;

//     let total;
//     try {
//       total = subtotal + foodTax + platformFee + convenienceFee + serviceChargeTax;
      
//       if (isNaN(total) || total <= 0) {
//         throw new Error("Invalid total amount");
//       }
//     } catch (totalError) {
//       log.error("Total calculation failed", {
//         jobId: job.id,
//         orderId,
//         errorMessage: totalError.message,
//         reqId
//       });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Data integrity fail - invalid total amount");
//     }

//     log.info("Billing calculated", {
//       jobId: job.id,
//       orderId,
//       subtotal,
//       foodTax,
//       platformFee,
//       total,
//       itemCount: cartItems.length,
//       gstApplied: !!branchDetails.gstNumber,
//       reqId
//     });

//     // ============================
//     // STEP 4.5: Calculate Amount Paid & Outstanding
//     // ============================
//     let finalAmountPaid;
//     let outstandingAmount = 0;

//     if (rawAmountPaid === null || rawAmountPaid === undefined) {
//       finalAmountPaid = total;
//     } else {
//       const paid = parseFloat(rawAmountPaid);
//       if (isNaN(paid)) {
//         await unlockCart(userId, userType, "invalid_amount_paid");
//         throw new Error("Invalid amountPaid value");
//       }
//       if (paid > total) {
//         log.error("amountPaid exceeds total", { orderId, paid, total, reqId });
//         await unlockCart(userId, userType, "invalid_amount_paid");
//         throw new Error("amountPaid cannot be greater than total amount");
//       }
//       finalAmountPaid = paid;
//       outstandingAmount = Math.round((total - paid) * 100) / 100;
//     }

//     log.info("Amount paid calculated", {
//       jobId: job.id,
//       orderId,
//       total,
//       finalAmountPaid,
//       outstandingAmount,
//       reqId
//     });

//     // ============================
//     // STEP 5: Generate ServeNo & Invoice
//     // ============================
//     let serveNo;
    
//     let queueNo = await getNextCounter(branchId, "queue");

//     if (orderServeType === "takeaway") {
//       const takeaway = await getNextCounter(branchId, "takeaway");
//       serveNo = `TA-${takeaway}`;
//     } else if (orderServeType === "dinein") {
//       const dinein = await getNextCounter(branchId, "dinein");
//       serveNo = `DI-${dinein}`;
//     } else if (orderServeType === "table") {
//       const table = await getNextCounter(branchId, "table");
//       serveNo = `TN-${table}`;
//     }

//     const redisKey = `branch_bill_inv_docs:invoice:${branchId}`;
//     const current = await redis.hincrby(redisKey, "current", 1);
//     const prefix = await redis.hget(redisKey, "prefix");
//     const invoiceNo = `${prefix}-${current}`;

//     log.info("ServeNo and Invoice generated", {
//       jobId: job.id,
//       orderId,
//       serveNo,
//       queueNo,
//       invoiceNo,
//       reqId
//     });

//     // ============================
//     // STEP 6: Create Order Document
//     // ============================
//     const now = new Date();

//     const newOrder = new Order({
//       branch: {
//         branchId: branchId,
//         branchName: branchDetails.branchName,
//         address: branchDetails.address,
//         gstNumber: branchDetails.gstNumber,
//         fssaiLicenseNo: branchDetails.fssaiLicenseNo
//       },
//       orderId: orderId,
//       invoiceNo: invoiceNo,
//       qrCode: null,
//       queueNo: Number(queueNo),
//       date: now,
//       time: now.toTimeString().slice(0, 8),
//       orderStatus: "pending",
//       orderServeType: orderServeType,
//       serveNo: serveNo,
//       tableNumber: tableNumber || null,
//       orderNotificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
//       billingDetails: {
//         subtotal: subtotal,
//         foodTax: foodTax,
//         foodTaxRate: branchDetails.gstNumber ? 5 : 0,
//         platformFee: platformFee,
//         convenienceFee: convenienceFee,
//         convenienceFeeRate: 0,
//         serviceChargeTax: serviceChargeTax,
//         serviceChargeTaxRate: 0,
//         discount: 0,
//         roundOff: 0,
//         total: total,
//         amountPaid: finalAmountPaid,
//         paymentMethod: paymentMethod || "cash",
//         paymentStatus: "paid",
//         transactionId: null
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
//       statusHistory: [{ status: "pending", timestamp: now }],
//       createdBy: {
//         id: userId,
//         role: userType === "employee" ? "staff" : userType,
//         name: userName
//       },
//     });

//     log.info("Order document created", {
//       jobId: job.id,
//       orderId,
//       invoiceNo,
//       serveNo,
//       total,
//       reqId
//     });

//     // ============================
//     // STEP 7: Save Order + Clear Cart
//     // ============================
//     const session = await mongoose.startSession();
//     session.startTransaction();

//     try {
//       await Order.create([newOrder], { session });

//       if (cart) {
//         cart.items = [];
//         await cart.save({ session });
//       }

//       await session.commitTransaction();
//       session.endSession();

//       log.info("Order created and cart cleared", {
//         jobId: job.id,
//         orderId,
//         invoiceNo,
//         serveNo,
//         branchId,
//         total,
//         notificationMethod: notificationMethod || "paper",
//         createdBy: userName || userType,
//         reqId
//       });

//     } catch (err) {
//       await session.abortTransaction();
//       session.endSession();

//       log.error("Order creation failed - rolled back", {
//         jobId: job.id,
//         orderId,
//         errorMessage: err.message,
//         errorStack: err.stack,
//         reqId
//       });

//       await unlockCart(userId, userType, "transaction_error");
//       throw err;
//     }

//     // ============================
//     // STEP 8: Unlock Cart
//     // ============================
//     await unlockCart(userId, userType, "order_completed");

//     // ============================
//     // STEP 8.5: Save Outstanding Record (if any)
//     // ============================
//     if (outstandingAmount > 0) {
//       try {
//         await pool.query(
//           `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
//            VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
//           [uuidv4(), orderId, branchId, customerPhone || null, outstandingAmount]
//         );
//         log.info("Outstanding record saved", {
//           jobId: job.id,
//           orderId,
//           outstandingAmount,
//           reqId
//         });
//       } catch (outErr) {
//         log.error("Outstanding record save failed", {
//           jobId: job.id,
//           orderId,
//           outstandingAmount,
//           errorMessage: outErr.message,
//           reqId
//         });
//         // Non-blocking — order already placed
//       }
//     }

//     // ============================
//     // STEP 9: Add Bill Job
//     // ============================
//     try {
//       await addBillJob(orderId);
//       log.info("Bill job added", { 
//         orderId,
//         jobId: job.id,
//         reqId
//       });
//     } catch (billErr) {
//       log.error("Bill job failed", { 
//         orderId, 
//         jobId: job.id,
//         errorMessage: billErr.message,
//         reqId
//       });
//     }

//     // ============================
//     // STEP 10: Publish KDS Event
//     // ============================
//     try {
//       const orderPayload = {
//         event: "kds:update",
//         type: "new-order",
//         branchId,
//         orderId,
//         branchName: branchDetails.branchName,
//         orderServeType,
//         serveNo,
//         time: now.toTimeString().slice(0, 8),
//         createdBy: {
//           // id: userId,
//           role: userType === "employee" ? "staff" : userType,
//           // name: userName,
//         },
//         items: cartItems.map((item) => ({
//           productName: item.name,
//           quantity: item.qty,
//           // img: item.image || "",
//           customerNote: item.note || "",
//         })),
//       };

//       await redisPub.publish("KDS_EVENT", JSON.stringify(orderPayload));

//       log.info("KDS event published", {
//         jobId: job.id,
//         orderId,
//         branchId,
//         itemCount: orderPayload.items.length,
//         reqId
//       });
//     } catch (kdsErr) {
//       log.error("KDS event failed", {
//         orderId,
//         errorMessage: kdsErr.message,
//         reqId
//       });
//     }

//     // ============================
//     // STEP 11: Publish ORDER_EVENT
//     // ============================
//     await redis.publish(
//       "ORDER_EVENT",
//       JSON.stringify({
//         event: "orderPlaced",
//         branchId: branchId,
//       })
//     );

//     log.info("Order event published", {
//       jobId: job.id,
//       orderId,
//       branchId,
//       reqId
//     });

//     const processingTime = Date.now() - startTime;

//     log.performance("Cash order processing", processingTime, {
//       jobId: job.id,
//       orderId,
//       invoiceNo,
//       serveNo,
//       success: true,
//       reqId
//     });

//     return {
//       success: true,
//       orderId,
//       invoiceNo,
//       serveNo,
//       total,
//       notificationMethod: notificationMethod || "paper",
//       customerPhone: customerPhone || null,
//     };

//   } catch (err) {
//     const processingTime = Date.now() - startTime;

//     log.error("Cash order processing failed", {
//       jobId: job.id,
//       userId,
//       userType,
//       branchId,
//       orderId,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       processingTime: `${processingTime}ms`,
//       reqId
//     });

//     await unlockCart(userId, userType, "processing_error");
//     throw err;
//   }
// });

// // ===================================
// // EVENT HANDLERS
// // ===================================
// mainOrderQueue.on("completed", (job, result) => {
//   log.info("Cash order job completed", {
//     jobId: job.id,
//     orderId: result.orderId,
//     invoiceNo: result.invoiceNo,
//     serveNo: result.serveNo,
//     success: true
//   });
// });

// mainOrderQueue.on("failed", (job, err) => {
//   log.error("Cash order job failed", {
//     jobId: job.id,
//     errorMessage: err.message,
//     attemptsMade: job.attemptsMade,
//     failedReason: err.failedReason || "unknown"
//   });
// });

// mainOrderQueue.on("error", (error) => {
//   log.error("Queue error occurred", {
//     errorMessage: error.message,
//     errorStack: error.stack
//   });
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// async function gracefulShutdown(signal) {
//   log.info("Shutdown signal received", { signal });

//   try {
//     log.info("Closing order queue...");
//     await mainOrderQueue.close();

//     log.info("Order worker shutdown complete");
//     process.exit(0);
//   } catch (err) {
//     log.error("Error during shutdown", {
//       errorMessage: err.message,
//       errorStack: err.stack
//     });
//     process.exit(1);
//   }
// }

// process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
// process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// // ===================================
// // WORKER STARTUP
// // ===================================
// log.info("Order worker initialized", {
//   nodeEnv: process.env.NODE_ENV || "development",
//   workerType: "cash-order-processor",
//   features: [
//     "Cart validation",
//     "Calculation validation",
//     "Cash order logic (no platform fees)",
//     "Atomic transactions",
//     "Comprehensive logging"
//   ]
// });



























// // ===================================================================================================
// // ORDER WORKER - Background Job Processor (Improved with Validations)
// // ===================================================================================================
// // Inspired by: pending-order-worker.js
// // Follows: con-createOrder-cash.js pattern
// // Schema: mod-orders.js
// // CASH ORDER: No platform fees, only 5% GST if branch has GST number
// // ===================================================================================================

// import dotenv from "dotenv";
// import mongoose from "mongoose";
// import pool from "../data-source.js";
// import { mainOrderQueue } from "../queue/order-queue.js";
// import Order from "../models/mod-orders.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import { log } from "../utility/winston-log-worker.js";
// import { getNextCounter } from "../HelperFunctions/counterManager.js";
// import { addBillJob } from "../queue/bill-to-pdf.js";
// import crypto from "crypto";
// import { redisClient as redis, redisPub } from "../config/redis.js";

// dotenv.config();

// const CASH_ORDER_Q_SECRET = process.env.CASH_ORDER_Q_SECRET;

// // ===================================
// // HELPER FUNCTIONS
// // ===================================
// const verifyJobSignature = (jobData) => {
//   const { signature, orderId, userId, reqId } = jobData;
  
//   const expectedSig = crypto
//     .createHmac('sha256', CASH_ORDER_Q_SECRET)
//     .update(JSON.stringify({ orderId, userId, reqId }))
//     .digest('hex');
  
//   return signature === expectedSig;
// };

// async function getBranchDetails(branchId) {
//   try {
//     const result = await pool.query(
//       `SELECT 
//         branch_name, 
//         address,
//         CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number,
//         CASE WHEN is_fssai_registered = true THEN fssai_license_no ELSE NULL END as fssai_license_no
//       FROM branches 
//       WHERE branch_id = $1`,
//       [branchId]
//     );
    
//     if (result.rows.length > 0) {
//       return {
//         branchName: result.rows[0].branch_name,
//         address: result.rows[0].address || "",
//         gstNumber: result.rows[0].gst_number,
//         fssaiLicenseNo: result.rows[0].fssai_license_no
//       };
//     }
    
//     return {
//       branchName: `Branch ${branchId}`,
//       address: "",
//       gstNumber: null,
//       fssaiLicenseNo: null
//     };
//   } catch (err) {
//     log.error("getBranchDetails: Failed", {
//       branchId,
//       errorMessage: err.message,
//       errorStack: err.stack
//     });
//     return {
//       branchName: `Branch ${branchId}`,
//       address: "",
//       gstNumber: null,
//       fssaiLicenseNo: null
//     };
//   }
// }

// async function unlockCart(userId, userType, reason = "manual") {
//   try {
//     await redis.del(`cart:lock:${userId}`);
//     log.info("Cart unlocked", { userId, userType, reason });
//   } catch (err) {
//     log.error("Cart unlock failed", {
//       userId,
//       userType,
//       reason,
//       errorMessage: err.message
//     });
//   }
// }

// async function getUserName(userId, userType) {
//   let userName = null;

//   if (userType === "admin") {
//     try {
//       const userResult = await pool.query(
//         "SELECT name FROM users WHERE customer_id = $1",
//         [userId]
//       );
//       userName = userResult.rows.length > 0 ? userResult.rows[0].name : null;
//     } catch (err) {
//       log.error("Failed to fetch admin name", {
//         userId,
//         errorMessage: err.message
//       });
//     }
//   } else if (userType === "employee" || userType === "staff") {
//     try {
//       const staffResult = await pool.query(
//         "SELECT staff_name FROM branch_staff WHERE staff_id = $1",
//         [userId]
//       );
//       userName = staffResult.rows.length > 0 ? staffResult.rows[0].staff_name : null;
//     } catch (err) {
//       log.error("Failed to fetch employee name", {
//         userId,
//         errorMessage: err.message
//       });
//     }
//   }

//   return userName;
// }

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

// // ===================================
// // MAIN WORKER PROCESSOR
// // ===================================
// mainOrderQueue.process(async (job) => {
//   const startTime = Date.now();
  
//   if (!verifyJobSignature(job.data)) {
//     throw new Error('Invalid job signature - unauthorized job detected');
//   }
  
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
//     reqId,
//   } = job.data;

//   log.info("Cash order processing started", {
//     jobId: job.id,
//     userId,
//     userType,
//     branchId,
//     orderId,
//     orderServeType,
//     notificationMethod: notificationMethod || "paper",
//     reqId
//   });

//   try {
//     // ============================
//     // STEP 1: Fetch Branch Details
//     // ============================
//     const branchDetails = await getBranchDetails(branchId);

//     log.info("Branch details fetched", {
//       jobId: job.id,
//       branchId,
//       branchName: branchDetails.branchName,
//       hasGST: !!branchDetails.gstNumber,
//       hasFSSAI: !!branchDetails.fssaiLicenseNo,
//       reqId
//     });

//     // ============================
//     // STEP 2: Get User Name
//     // ============================
//     const userName = await getUserName(userId, userType);

//     // ============================
//     // STEP 3: Fetch & Validate Cart Items
//     // ============================
//     let cart;
//     if (userType === "admin") {
//       cart = await AdminCart.findOne({ adminId: userId });
//     } else if (userType === "staff" || userType === "employee") {
//       cart = await StaffCart.findOne({ staffId: userId });
//     } else if (userType === "guest") {
//       cart = await GuestCart.findOne({ guestId: userId });
//     }

//     if (!cart || !cart.items || cart.items.length === 0) {
//       log.error("Cart items missing or empty", {
//         jobId: job.id,
//         orderId,
//         userId,
//         userType,
//         reqId
//       });
//       await unlockCart(userId, userType, "invalid_cart_data");
//       throw new Error("Invalid job data - cart items missing");
//     }

//     const cartItems = cart.items;

//     const invalidItem = cartItems.find(
//       (item) => !item.price || !item.qty || item.price <= 0 || item.qty <= 0
//     );
    
//     if (invalidItem) {
//       log.error("Corrupt cart data - invalid item", {
//         jobId: job.id,
//         orderId,
//         userId,
//         userType,
//         invalidItem: {
//           productId: invalidItem.productId,
//           name: invalidItem.name,
//           price: invalidItem.price,
//           qty: invalidItem.qty
//         },
//         reqId
//       });
//       await unlockCart(userId, userType, "corrupt_cart_data");
//       throw new Error("Corrupt cart data - invalid price or quantity");
//     }

//     log.info("Cart validated successfully", {
//       jobId: job.id,
//       orderId,
//       itemCount: cartItems.length,
//       reqId
//     });

//     // ============================
//     // STEP 4: Calculate Billing
//     // ============================
//     let subtotal;
//     try {
//       subtotal = cartItems.reduce(
//         (sum, item) => sum + item.price * item.qty,
//         0
//       );

//       if (isNaN(subtotal) || subtotal <= 0) {
//         throw new Error("Invalid subtotal calculation");
//       }
//     } catch (calcError) {
//       log.error("Subtotal calculation failed", {
//         jobId: job.id,
//         orderId,
//         errorMessage: calcError.message,
//         reqId
//       });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Math/data error in subtotal calculation");
//     }

//     let foodTax = 0;
//     try {
//       if (branchDetails.gstNumber) {
//         foodTax = Math.round(subtotal * 0.05 * 100) / 100;
//         if (isNaN(foodTax)) {
//           throw new Error("Invalid foodTax calculation");
//         }
//       }
//     } catch (taxError) {
//       log.error("Food tax calculation failed", {
//         jobId: job.id,
//         orderId,
//         errorMessage: taxError.message,
//         reqId
//       });
//       await unlockCart(userId, userType, "calculation_error");
//       throw taxError;
//     }

//     const platformFee = 0;
//     const convenienceFee = 0;
//     const serviceChargeTax = 0;

//     let total;
//     try {
//       total = subtotal + foodTax + platformFee + convenienceFee + serviceChargeTax;
      
//       if (isNaN(total) || total <= 0) {
//         throw new Error("Invalid total amount");
//       }
//     } catch (totalError) {
//       log.error("Total calculation failed", {
//         jobId: job.id,
//         orderId,
//         errorMessage: totalError.message,
//         reqId
//       });
//       await unlockCart(userId, userType, "calculation_error");
//       throw new Error("Data integrity fail - invalid total amount");
//     }

//     log.info("Billing calculated", {
//       jobId: job.id,
//       orderId,
//       subtotal,
//       foodTax,
//       platformFee,
//       total,
//       itemCount: cartItems.length,
//       gstApplied: !!branchDetails.gstNumber,
//       reqId
//     });

//     // ============================
//     // STEP 5: Generate ServeNo & Invoice
//     // ============================
//     let serveNo;
    
//     let queueNo = await getNextCounter(branchId, "queue");

//     if (orderServeType === "takeaway") {
//       const takeaway = await getNextCounter(branchId, "takeaway");
//       serveNo = `TA-${takeaway}`;
//     } else if (orderServeType === "dinein") {
//       const dinein = await getNextCounter(branchId, "dinein");
//       serveNo = `DI-${dinein}`;
//     } else if (orderServeType === "table") {
//       const table = await getNextCounter(branchId, "table");
//       serveNo = `TN-${table}`;
//     }

//     const redisKey = `branch_bill_inv_docs:invoice:${branchId}`;
//     const current = await redis.hincrby(redisKey, "current", 1);
//     const prefix = await redis.hget(redisKey, "prefix");
//     const invoiceNo = `${prefix}-${current}`;

//     log.info("ServeNo and Invoice generated", {
//       jobId: job.id,
//       orderId,
//       serveNo,
//       queueNo,
//       invoiceNo,
//       reqId
//     });

//     // ============================
//     // STEP 6: Create Order Document
//     // ============================
//     const now = new Date();

//     const newOrder = new Order({
//       branch: {
//         branchId: branchId,
//         branchName: branchDetails.branchName,
//         address: branchDetails.address,
//         gstNumber: branchDetails.gstNumber,
//         fssaiLicenseNo: branchDetails.fssaiLicenseNo
//       },
//       orderId: orderId,
//       invoiceNo: invoiceNo,
//       qrCode: null,
//       queueNo: Number(queueNo),
//       date: now,
//       time: now.toTimeString().slice(0, 8),
//       orderStatus: "pending",
//       orderServeType: orderServeType,
//       serveNo: serveNo,
//       tableNumber: tableNumber || null,
//       orderNotificationMethod: notificationMethod || "paper",
//       customerPhone: notificationMethod === "whatsapp" ? encryptPhone(customerPhone) : null,
//       billingDetails: {
//         subtotal: subtotal,
//         foodTax: foodTax,
//         foodTaxRate: branchDetails.gstNumber ? 5 : 0,
//         platformFee: platformFee,
//         convenienceFee: convenienceFee,
//         convenienceFeeRate: 0,
//         serviceChargeTax: serviceChargeTax,
//         serviceChargeTaxRate: 0,
//         discount: 0,
//         roundOff: 0,
//         total: total,
//         paymentMethod: "cash",
//         paymentStatus: "paid",
//         transactionId: null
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
//       statusHistory: [{ status: "pending", timestamp: now }],
//       createdBy: {
//         id: userId,
//         role: userType === "employee" ? "staff" : userType,
//         name: userName
//       },
//     });

//     log.info("Order document created", {
//       jobId: job.id,
//       orderId,
//       invoiceNo,
//       serveNo,
//       total,
//       reqId
//     });

//     // ============================
//     // STEP 7: Save Order + Clear Cart
//     // ============================
//     const session = await mongoose.startSession();
//     session.startTransaction();

//     try {
//       await Order.create([newOrder], { session });

//       if (cart) {
//         cart.items = [];
//         await cart.save({ session });
//       }

//       await session.commitTransaction();
//       session.endSession();

//       log.info("Order created and cart cleared", {
//         jobId: job.id,
//         orderId,
//         invoiceNo,
//         serveNo,
//         branchId,
//         total,
//         notificationMethod: notificationMethod || "paper",
//         createdBy: userName || userType,
//         reqId
//       });

//     } catch (err) {
//       await session.abortTransaction();
//       session.endSession();

//       log.error("Order creation failed - rolled back", {
//         jobId: job.id,
//         orderId,
//         errorMessage: err.message,
//         errorStack: err.stack,
//         reqId
//       });

//       await unlockCart(userId, userType, "transaction_error");
//       throw err;
//     }

//     // ============================
//     // STEP 8: Unlock Cart
//     // ============================
//     await unlockCart(userId, userType, "order_completed");

//     // ============================
//     // STEP 9: Add Bill Job
//     // ============================
//     try {
//       await addBillJob(orderId);
//       log.info("Bill job added", { 
//         orderId,
//         jobId: job.id,
//         reqId
//       });
//     } catch (billErr) {
//       log.error("Bill job failed", { 
//         orderId, 
//         jobId: job.id,
//         errorMessage: billErr.message,
//         reqId
//       });
//     }

//     // ============================
//     // STEP 10: Publish KDS Event
//     // ============================
//     try {
//       const orderPayload = {
//         event: "kds:update",
//         type: "new-order",
//         branchId,
//         orderId,
//         branchName: branchDetails.branchName,
//         orderServeType,
//         serveNo,
//         time: now.toTimeString().slice(0, 8),
//         createdBy: {
//           // id: userId,
//           role: userType === "employee" ? "staff" : userType,
//           // name: userName,
//         },
//         items: cartItems.map((item) => ({
//           productName: item.name,
//           quantity: item.qty,
//           // img: item.image || "",
//           customerNote: item.note || "",
//         })),
//       };

//       await redisPub.publish("KDS_EVENT", JSON.stringify(orderPayload));

//       log.info("KDS event published", {
//         jobId: job.id,
//         orderId,
//         branchId,
//         itemCount: orderPayload.items.length,
//         reqId
//       });
//     } catch (kdsErr) {
//       log.error("KDS event failed", {
//         orderId,
//         errorMessage: kdsErr.message,
//         reqId
//       });
//     }

//     // ============================
//     // STEP 11: Publish ORDER_EVENT
//     // ============================
//     await redis.publish(
//       "ORDER_EVENT",
//       JSON.stringify({
//         event: "orderPlaced",
//         branchId: branchId,
//       })
//     );

//     log.info("Order event published", {
//       jobId: job.id,
//       orderId,
//       branchId,
//       reqId
//     });

//     const processingTime = Date.now() - startTime;

//     log.performance("Cash order processing", processingTime, {
//       jobId: job.id,
//       orderId,
//       invoiceNo,
//       serveNo,
//       success: true,
//       reqId
//     });

//     return {
//       success: true,
//       orderId,
//       invoiceNo,
//       serveNo,
//       total,
//       notificationMethod: notificationMethod || "paper",
//       customerPhone: customerPhone || null,
//     };

//   } catch (err) {
//     const processingTime = Date.now() - startTime;

//     log.error("Cash order processing failed", {
//       jobId: job.id,
//       userId,
//       userType,
//       branchId,
//       orderId,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       processingTime: `${processingTime}ms`,
//       reqId
//     });

//     await unlockCart(userId, userType, "processing_error");
//     throw err;
//   }
// });

// // ===================================
// // EVENT HANDLERS
// // ===================================
// mainOrderQueue.on("completed", (job, result) => {
//   log.info("Cash order job completed", {
//     jobId: job.id,
//     orderId: result.orderId,
//     invoiceNo: result.invoiceNo,
//     serveNo: result.serveNo,
//     success: true
//   });
// });

// mainOrderQueue.on("failed", (job, err) => {
//   log.error("Cash order job failed", {
//     jobId: job.id,
//     errorMessage: err.message,
//     attemptsMade: job.attemptsMade,
//     failedReason: err.failedReason || "unknown"
//   });
// });

// mainOrderQueue.on("error", (error) => {
//   log.error("Queue error occurred", {
//     errorMessage: error.message,
//     errorStack: error.stack
//   });
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// async function gracefulShutdown(signal) {
//   log.info("Shutdown signal received", { signal });

//   try {
//     log.info("Closing order queue...");
//     await mainOrderQueue.close();

//     log.info("Order worker shutdown complete");
//     process.exit(0);
//   } catch (err) {
//     log.error("Error during shutdown", {
//       errorMessage: err.message,
//       errorStack: err.stack
//     });
//     process.exit(1);
//   }
// }

// process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
// process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// // ===================================
// // WORKER STARTUP
// // ===================================
// log.info("Order worker initialized", {
//   nodeEnv: process.env.NODE_ENV || "development",
//   workerType: "cash-order-processor",
//   features: [
//     "Cart validation",
//     "Calculation validation",
//     "Cash order logic (no platform fees)",
//     "Atomic transactions",
//     "Comprehensive logging"
//   ]
// });