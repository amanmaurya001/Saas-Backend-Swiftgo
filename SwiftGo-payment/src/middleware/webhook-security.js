import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";

export const webhookSecurityMiddleware = (req, res, next) => {
  const requestId = req.headers['x-request-id'] || uuidv4();
  req.requestId = requestId;

  const receivedSignature = req.headers['x-razorpay-signature'];
  const webhookBody = req.rawBody;

  console.log("---- WEBHOOK DEBUG START ----");
  console.log("RequestID:", requestId);
  console.log("Received Signature:", receivedSignature);
  console.log("RawBody exists:", !!webhookBody);
  console.log("RawBody length:", webhookBody?.length);
  console.log("Webhook Secret exists:", !!process.env.RAZORPAY_WEBHOOK_SECRET);

  if (!receivedSignature) {
    console.log("❌ No signature header");
    return res.status(403).json({ success: false, message: "Unauthorized webhook" });
  }

  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(webhookBody)
    .digest('hex');

  console.log("Expected Signature:", expectedSignature);

  if (receivedSignature !== expectedSignature) {
    console.log("❌ Signature mismatch");
    return res.status(403).json({ success: false, message: "Invalid webhook signature" });
  }

  console.log("✅ Signature verified");
  console.log("---- WEBHOOK DEBUG END ----");

  next();
};


// // middleware/webhook-security.js
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";

// export const webhookSecurityMiddleware = (req, res, next) => {
//   const requestId = req.headers['x-request-id'] || uuidv4();
//   req.requestId = requestId;

//   const receivedSignature = req.headers['x-razorpay-signature'];

//   if (!receivedSignature) {
//     return res.status(403).json({ 
//       success: false, 
//       message: "Unauthorized webhook" 
//     });
//   }

//   const webhookBody = JSON.stringify(req.body);
//   const expectedSignature = crypto
//     .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
//     .update(webhookBody)
//     .digest('hex');

//   if (receivedSignature !== expectedSignature) {
//     return res.status(403).json({ 
//       success: false, 
//       message: "Invalid webhook signature" 
//     });
//   }

//   next();
// };