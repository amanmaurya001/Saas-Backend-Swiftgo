import Payment from "../models/mod-payment.js";
import Order from "../models/mod-orders.js";
// import { log } from "../utility/winston-log-order.js";

export const checkPaymentStatus = async (req, res) => {
  try {
    const { orderId, razorpayOrderId } = req.body;

    if (!orderId && !razorpayOrderId) {
      return res.status(400).json({
        success: false,
        message: "orderId or razorpayOrderId required"
      });
    }

    const payment = await Payment.findOne({
      $or: [
        { orderId },
        { razorpayOrderId }
      ]
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found"
      });
    }

    if (payment.status !== "captured") {
      return res.json({
        success: false,
        message: "Payment not captured yet",
        paymentStatus: payment.status,
        shouldRetry: true
      });
    }

    // ✅ SUCCESS CASE
    if (payment.orderAccepted === true && payment.hasError === false) {
      const order = await Order.findOne({ orderId: payment.orderId });

      if (!order) {
        logger.error("ORDER_NOT_FOUND_AFTER_ACCEPTANCE", { orderId: payment.orderId });
        return res.status(500).json({
          success: false,
          message: "Order data not found. Please contact support."
        });
      }

      return res.json({
        success: true,
        orderAccepted: true,
        orderId: payment.orderId,
        paymentStatus: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        paymentMethod: "online",
        serveNo: order.serveNo,
        createdAt: order.createdAt
      });
    }

    // ❌ ERROR CASE
    if (payment.orderAccepted === false && payment.hasError === true) {
      return res.json({
        success: false,
        orderAccepted: false,
        hasError: true,
        message: "Payment received but order failed. Refund initiated within 24 hours.",
        orderId: payment.orderId,
        amount: payment.amount,
        currency: payment.currency
      });
    }

    // ⏳ PROCESSING
    if (payment.orderAccepted === false && payment.hasError === false) {
      return res.json({
        success: false,
        orderAccepted: false,
        message: "Order processing. Please wait...",
        shouldRetry: true
      });
    }

    // 🚫 INVALID STATE
    logger.error("INVALID_PAYMENT_STATE", {
      orderId: payment.orderId,
      orderAccepted: payment.orderAccepted,
      hasError: payment.hasError
    });

    return res.status(500).json({
      success: false,
      message: "Invalid payment state. Contact support."
    });

  } catch (err) {
    logger.error("PAYMENT_STATUS_CHECK_FAILED", {
      errorMessage: err.message,
      errorStack: err.stack
    });

    return res.status(500).json({
      success: false,
      message: "Failed to check payment status"
    });
  }
};