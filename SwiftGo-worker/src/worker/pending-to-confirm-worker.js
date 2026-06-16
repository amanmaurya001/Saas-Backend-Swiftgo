// ===================================================================================================
// PENDING-TO-CONFIRM WORKER (SNAPSHOT → ORDER, ATOMIC CORE ONLY)
// ===================================================================================================

import dotenv from "dotenv";
import mongoose from "mongoose";
import crypto from "crypto";
import pool from "../data-source.js";
import { pendingToConfirmQueue } from "../queue/pending-to-confirm-queue.js";
import PendingOrder from "../models/mod-pending-orders.js";
import Order from "../models/mod-orders.js";
import Payment from "../models/mod-payment.js";
import AdminCart from "../models/mod-admincart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import { log } from "../utility/winston-log-worker.js";
import { getNextCounter } from "../HelperFunctions/counterManager.js";
import { addBillJob } from "../queue/bill-to-pdf.js";
import { redisClient as redis, redisPub } from "../config/redis.js";

dotenv.config();

// ===================================
// REFILL CHUNK FUNCTION
// ===================================
async function refillInvoiceChunk(branchId, gst) {
  const client = await pool.connect();

  try {
    const gstSuffix = gst ? "gst" : "non-gst";
    const redisKey = `branch_bill_inv_docs:invoice:${branchId}:${gstSuffix}`;

    const currentEnd = await redis.hget(redisKey, "current_end");

    if (!currentEnd) {
      throw new Error("Invoice config not found in Redis");
    }

    const { rows } = await client.query(
      "SELECT chunk_size FROM branch_bill_inv_docs WHERE branch_id = $1 AND gst = $2",
      [branchId, gst],
    );

    if (rows.length === 0) {
      throw new Error("Branch config not found in DB");
    }

    const chunkSize = rows[0].chunk_size;
    const newStart = parseInt(currentEnd) + 1;
    const newEnd = newStart + chunkSize - 1;

    await redis.hset(redisKey, {
      next_start: newStart.toString(),
      next_end: newEnd.toString(),
      is_refilling: "true",
    });

    log.info("CHUNK_REFILLED", {
      branchId,
      gst,
      newStart,
      newEnd,
      chunkSize,
    });

    return { newStart, newEnd };
  } finally {
    client.release();
  }
}

// ===================================
// GET INVOICE NUMBER FROM REDIS
// ===================================
async function getNextInvoiceNo(branchId, hasBranchGST) {
  const gstSuffix = hasBranchGST ? "gst" : "non-gst";
  const redisKey = `branch_bill_inv_docs:invoice:${branchId}:${gstSuffix}`;

  const current = await redis.hincrby(redisKey, "current", 1);
  const currentEnd = parseInt(await redis.hget(redisKey, "current_end"));
  const thresholdPercent = parseInt(
    (await redis.hget(redisKey, "threshold_percent")) || "90",
  );
  const currentStart = parseInt(await redis.hget(redisKey, "current_start"));

  const prefix = await redis.hget(redisKey, "prefix");

  if (!prefix) {
    throw new Error(`INVOICE_PREFIX_NOT_FOUND for ${branchId}:${gstSuffix}`);
  }

  // Check if threshold crossed
  const usedCount = current - currentStart + 1;
  const totalCount = currentEnd - currentStart + 1;
  const usedPercent = (usedCount / totalCount) * 100;

  if (usedPercent >= thresholdPercent) {
    const isRefilling = await redis.hget(redisKey, "is_refilling");

    if (isRefilling !== "true") {
      log.warn("THRESHOLD_REACHED", {
        branchId,
        gst: hasBranchGST,
        current,
        currentEnd,
        usedPercent: usedPercent.toFixed(2),
      });

      // Trigger refill asynchronously
      refillInvoiceChunk(branchId, hasBranchGST).catch((err) => {
        log.error("REFILL_FAILED", {
          branchId,
          gst: hasBranchGST,
          error: err.message,
        });
      });
    }
  }

  return `${prefix}-${current}`;
}

// ===================================
// QR ENCRYPTION HELPER
// ===================================
function encryptQRData(orderId, serveNo, date, time, amount) {
  try {
    const algorithm = "aes-256-cbc";

    if (!process.env.QR_ENCRYPTION_KEY) {
      throw new Error("QR_ENCRYPTION_KEY not found in environment");
    }

    const key = Buffer.from(process.env.QR_ENCRYPTION_KEY, "hex");
    const iv = crypto.randomBytes(16);

    const dateStr =
      date instanceof Date ? date.toISOString().split("T")[0] : date;

    const qrData = JSON.stringify({
      orderId: String(orderId),
      serveNo: String(serveNo),
      date: dateStr,
      time: String(time),
      amount: Number(amount),
    });

    const cipher = crypto.createCipheriv(algorithm, key, iv);
    let encrypted = cipher.update(qrData, "utf8", "hex");
    encrypted += cipher.final("hex");

    return `${iv.toString("hex")}:${encrypted}`;
  } catch (err) {
    log.error("QR_ENCRYPTION_FAILED", {
      error: err.message,
      orderId,
    });
    throw new Error(`QR encryption failed: ${err.message}`);
  }
}

// ===================================
// CART CLEAR (SESSION-AWARE)
// ===================================
async function clearUserCart(userId, userType, session) {
  let cart;
  if (userType === "admin") {
    cart = await AdminCart.findOne({ adminId: userId }).session(session);
  } else if (userType === "employee" || userType === "staff") {
    cart = await StaffCart.findOne({ staffId: userId }).session(session);
  } else if (userType === "guest") {
    cart = await GuestCart.findOne({ guestId: userId }).session(session);
  }

  if (cart) {
    cart.items = [];
    await cart.save({ session });
  }
}

// ===================================
// WORKER
// ===================================
pendingToConfirmQueue.process(async (job) => {
  if (job.data.secretKey !== process.env.CONFIRM_ONLINE_ORDER_Q) {
    throw new Error("Invalid secret key - unauthorized job");
  }
  const { pendingOrderId, transactionId } = job.data;
  const startTime = Date.now();

  log.info("JOB_START", {
    jobId: job.id,
    pendingOrderId,
    attempt: job.attemptsMade + 1,
  });

  try {
    // 1️⃣ READ-ONLY SNAPSHOT - Pending Order
    const pendingOrder = await PendingOrder.findOne({
      orderId: pendingOrderId,
    }).lean();
    if (!pendingOrder) {
      log.error("PENDING_ORDER_NOT_FOUND", { pendingOrderId });
      throw new Error("PENDING_ORDER_NOT_FOUND");
    }

    // 1.5️⃣ GET PAYMENT RECORD (for razorpayOrderId)
    const payment = await Payment.findOne({ orderId: pendingOrderId });
    if (!payment) {
      log.error("PAYMENT_NOT_FOUND", { pendingOrderId });
      throw new Error("PAYMENT_NOT_FOUND");
    }

    const branchId = pendingOrder.branch.branchId;

    // 2️⃣ GENERATE SERVE NO (ALWAYS FRESH)
    let serveNo;
    if (pendingOrder.orderServeType === "takeaway") {
      serveNo = `TA-${await getNextCounter(branchId, "takeaway")}`;
    } else if (pendingOrder.orderServeType === "dinein") {
      serveNo = `DI-${await getNextCounter(branchId, "dinein")}`;
    } else if (pendingOrder.orderServeType === "table") {
      serveNo = `TN-${pendingOrder.tableNo}`;
    } else {
      serveNo = `TN-${await getNextCounter(branchId, "table")}`;
    }

    // 3️⃣ INVOICE NO FROM REDIS - Check branch GST
    const hasBranchGST = pendingOrder.branch.gstNumber ? true : false;
    const invoiceNo = await getNextInvoiceNo(branchId, hasBranchGST);

    // 4️⃣ GENERATE QR ENCRYPTED STRING
    const qrEncryptedString = encryptQRData(
      pendingOrder.orderId,
      serveNo,
      pendingOrder.date,
      pendingOrder.time,
      pendingOrder.billingDetails.total,
    );

    // 5️⃣ ORDER SNAPSHOT (COPY + CHANGES)
    const orderData = {
      branch: pendingOrder.branch,
      orderId: pendingOrder.orderId,
      invoiceNo,
      qrCode: qrEncryptedString,
      date: pendingOrder.date,
      time: pendingOrder.time,
      orderServeType: pendingOrder.orderServeType,
      serveNo,
      orderNotificationMethod: pendingOrder.orderNotificationMethod || "paper",
      customerPhone: pendingOrder.customerPhone || null,
      billingDetails: {
        ...pendingOrder.billingDetails,
        paymentMethod: "online",
        paymentStatus: "paid",
        transactionId,
      },
      items: pendingOrder.items,
      itemsTotalCount: pendingOrder.itemsTotalCount,
      itemsCompletedCount: 0,
      orderStatus: "pending",
      statusHistory: [{ status: "pending", timestamp: new Date() }],
      createdBy: {
        id: pendingOrder.userInfo.userId,
        role: pendingOrder.createdBy.role,
        name: pendingOrder.createdBy.name,
      },
    };

    // 6️⃣ ATOMIC CORE (5 THINGS)
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      // Create Order
      await Order.create([orderData], { session });

      // Clear Cart
      await clearUserCart(
        pendingOrder.userInfo.userId,
        pendingOrder.userInfo.userType,
        session,
      );

      // Delete Pending Order
      await PendingOrder.deleteOne({ orderId: pendingOrderId }, { session });

      // Update Payment - orderAccepted = true
      await Payment.findOneAndUpdate(
        { razorpayOrderId: payment.razorpayOrderId },
        { orderAccepted: true },
        { session },
      );

      // Unlock cart
      const cartLockKey = `cart:lock:${pendingOrder.userInfo.userId}`;
      await redis.del(cartLockKey);

      log.info("CART_UNLOCKED", { userId: pendingOrder.userInfo.userId });

      // ✅ COMMIT TRANSACTION
      await session.commitTransaction();
      session.endSession();

      // ✅ ADD BILL JOB - ONLY AFTER SUCCESSFUL TRANSACTION COMMIT
      try {
        await addBillJob(orderData.orderId);
        log.info("BILL_JOB_ADDED", { orderId: orderData.orderId });
      } catch (billErr) {
        log.error("BILL_JOB_FAILED", {
          orderId: orderData.orderId,
          error: billErr.message,
        });
      }

      // ✅ EMIT KDS_EVENT → Redis → subscribers.js → socket → LiveKitchen
      // 🐛 BUG WAS: event: "new-order" → subscribers.js was emitting socket
      //    event as "new-order" but LiveKitchen listens on "kds:update"
      // ✅ FIX: event: "kds:update" (socket event name) + type: "new-order" (payload filter)
      try {
        await redisPub.publish(
          "KDS_EVENT",
          JSON.stringify({
            event: "kds:update",          // ← socket event name (subscribers.js uses this)
            type: "new-order",            // ← LiveKitchen filters on this
            branchId,
            orderId: orderData.orderId,
            branchName: pendingOrder.branch.branchName,
            orderServeType: orderData.orderServeType,
            serveNo,
            time: orderData.time,
            createdBy: orderData.createdBy.role,  // { id, role, name } — admin / staff / guest
            items: orderData.items.map((item) => ({
              productName: item.productName,
              quantity: item.quantity,
              img: item.img || "",
              customerNote: item.customerNote || "",
            })),
          })
        );
        log.info("KDS_EVENT_PUBLISHED", { orderId: orderData.orderId, branchId });
      } catch (kdsErr) {
        log.error("KDS_EVENT_FAILED", {
          orderId: orderData.orderId,
          error: kdsErr.message,
        });
      }

      log.info("JOB_SUCCESS", {
        jobId: job.id,
        pendingOrderId,
        serveNo,
        invoiceNo,
        hasBranchGST,
        qrGenerated: true,
        ms: Date.now() - startTime,
      });

      return { success: true, orderId: pendingOrderId };
    } catch (err) {
      await session.abortTransaction();
      session.endSession();
      throw err;
    }
  } catch (err) {
    log.error("JOB_FAILED", {
      jobId: job.id,
      pendingOrderId,
      attempt: job.attemptsMade + 1,
      maxAttempts: 3,
      error: err.message,
      errorStack: err.stack,
    });

    // ✅ ONLY AFTER 3RD ATTEMPT - SAVE ERROR IN PAYMENT
    if (job.attemptsMade >= 2) {
      log.warn("FINAL_ATTEMPT_FAILED - Marking payment error", {
        pendingOrderId,
        totalAttempts: job.attemptsMade + 1,
      });

      try {
        const payment = await Payment.findOne({ orderId: pendingOrderId });

        if (payment) {
          let errorCode = "ORDER_CREATION_FAILED";
          if (err.message.includes("INVOICE"))
            errorCode = "INVOICE_GENERATION_FAILED";
          if (err.message.includes("PENDING_ORDER_NOT_FOUND"))
            errorCode = "PENDING_ORDER_NOT_FOUND";
          if (err.message.includes("PAYMENT_NOT_FOUND"))
            errorCode = "PAYMENT_NOT_FOUND";
          if (err.message.includes("Counter"))
            errorCode = "COUNTER_GENERATION_FAILED";
          if (err.message.includes("QR")) errorCode = "QR_GENERATION_FAILED";

          await Payment.findOneAndUpdate(
            { razorpayOrderId: payment.razorpayOrderId },
            {
              hasError: true,
              error: {
                code: errorCode,
                message: err.message,
                timestamp: new Date(),
                reason: `Failed after 3 attempts: ${err.message}`,
              },
              "refund.required": true,
              "refund.reason": "order_creation_failed_after_retries",
              "refund.amount": payment.amount,
            },
          );

          log.info("PAYMENT_MARKED_ERROR", {
            pendingOrderId,
            razorpayOrderId: payment.razorpayOrderId,
            errorCode,
            attempts: 3,
          });
        }
      } catch (updateErr) {
        log.error("PAYMENT_UPDATE_FAILED", {
          pendingOrderId,
          updateError: updateErr.message,
        });
      }
    } else {
      log.info("RETRYING_JOB", {
        pendingOrderId,
        nextAttempt: job.attemptsMade + 2,
      });
    }

    throw err;
  }
});

log.info("Pending-to-confirm worker initialized");
