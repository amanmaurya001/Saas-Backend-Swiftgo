// ===================================================================================================
// PAYMENT CANCELLATION CONTROLLER
// ===================================================================================================
// Handles cleanup when user closes Razorpay modal without completing payment

import Redis from "ioredis";
import PendingOrder from "../../../SwiftGo-payment/src/models/mod-pending-orders.js";
import Payment from "../../../SwiftGo-payment/src/models/mod-payment.js";
// import { log } from "../utility/winston-log-order.js";

// Redis connection
const redis = new Redis({
  host: "127.0.0.1",
  port: 6379,
  retryStrategy: (times) => {
    if (times > 3) {
      log.error("REDIS_CONNECTION_FAILED", { retries: times });
      return null;
    }
    return Math.min(times * 50, 2000);
  }
});

async function unlockCart(userId, userType) {
  try {
    const key = `cart:lock:${userType}:${userId}`;
    await redis.del(key);
    log.info("CART_UNLOCKED", { userId, userType });
  } catch (err) {
    log.error("CART_UNLOCK_FAILED", { userId, userType, error: err.message });
  }
}

export const cancelPayment = async (req, res) => {
  try {
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "orderId required"
      });
    }

    log.info("PAYMENT_CANCEL_REQUEST", { orderId });

    // Find pending order
    const pendingOrder = await PendingOrder.findOne({ orderId });

    if (!pendingOrder) {
      log.warn("PENDING_ORDER_NOT_FOUND_FOR_CANCEL", { orderId });
      return res.status(404).json({
        success: false,
        message: "Pending order not found"
      });
    }

    // Update payment record to cancelled
    await Payment.findOneAndUpdate(
      { "metadata.orderId": orderId },
      { 
        status: "cancelled",
        updatedAt: Date.now()
      }
    );

    // Delete pending order
    await PendingOrder.deleteOne({ orderId });

    // Unlock cart
    if (pendingOrder.userInfo?.userId && pendingOrder.userInfo?.userType) {
      await unlockCart(
        pendingOrder.userInfo.userId,
        pendingOrder.userInfo.userType
      );
    }

    log.info("PAYMENT_CANCELLED", {
      orderId,
      userId: pendingOrder.userInfo?.userId,
      userType: pendingOrder.userInfo?.userType
    });

    return res.json({
      success: true,
      message: "Payment cancelled and cart unlocked"
    });

  } catch (err) {
    log.error("PAYMENT_CANCEL_FAILED", {
      error: err.message,
      orderId: req.body?.orderId
    });

    return res.status(500).json({
      success: false,
      message: "Failed to cancel payment"
    });
  }
};