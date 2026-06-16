import express from "express";
import rateLimit from "express-rate-limit";
import { initPayment } from "../controller/con-initiate-Payment.js";
import { verifyWebhook } from "../controller/con-verify-webhook.js";
import { webhookSecurityMiddleware } from "../middleware/webhook-security.js";
import { initiateSecurityMiddleware } from "../middleware/initiate-security.js";

const router = express.Router();

// ✅ IP Whitelist Middleware
const ipWhitelist = (req, res, next) => {
  const allowedIPs = process.env.ALLOWED_IPS?.split(',') || ['127.0.0.1'];
  const clientIP = req.ip || req.socket.remoteAddress;
  
  if (!allowedIPs.includes(clientIP)) {
    return res.status(403).json({ error: "Forbidden IP" });
  }
  next();
};

/**
 * @route   POST /api/payment
 * @desc    Initiate Razorpay payment
 * @access  Internal (order-service → payment-service)
 */
router.post("/init", 
  ipWhitelist, 
  initiateSecurityMiddleware,  // 👈 Add this
  initPayment
);

/**
 * @route   POST /api/payment/verifywebhook
 * @desc    Razorpay webhook (raw body required)
 * @access  Razorpay internal (signature verified)
 */
router.post("/verifywebhook",
  express.raw({ type: "application/json" }), 
  webhookSecurityMiddleware,  // 👈 Add this
  verifyWebhook
);

export default router;

// import express from "express";
// import rateLimit from "express-rate-limit";
// import { initPayment } from "../controller/con-initiate-Payment.js";
// import { verifyWebhook } from "../controller/con-verify-webhook.js";
// import { webhookSecurityMiddleware } from "../../middleware/webhook-security.js";
// import { initiateSecurityMiddleware } from "../../middleware/initiate-security.js";
// const router = express.Router();



// // ✅ IP Whitelist Middleware
// const ipWhitelist = (req, res, next) => {
//   const allowedIPs = process.env.ALLOWED_IPS?.split(',') || ['127.0.0.1'];
//   const clientIP = req.ip || req.socket.remoteAddress;
  
//   if (!allowedIPs.includes(clientIP)) {
//     return res.status(403).json({ error: "Forbidden IP" });
//   }
//   next();
// };

// /**
//  * @route   POST /api/payment
//  * @desc    Initiate Razorpay payment
//  * @access  Internal (order-service → payment-service)
//  */
// router.post("/api/payment", ipWhitelist, initPayment);

// /**
//  * @route   POST /api/payment/verifywebhook
//  * @desc    Razorpay webhook (raw body required)
//  * @access  Razorpay internal (signature verified)
//  */
// router.post("/api/payment/verifywebhook",
//   express.raw({ type: "application/json" }), 
//   verifyWebhook
// );

// export default router;