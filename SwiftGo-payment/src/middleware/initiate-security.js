// middleware/initiate-security.js
import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";

export const initiateSecurityMiddleware = (req, res, next) => {
  const requestId = req.headers["x-request-id"] || uuidv4();
  req.requestId = requestId;

  const receivedSecret = req.headers["x-internal-secret"];
  const receivedSignature = req.headers["x-signature"];
  const receivedTimestamp = req.headers["x-timestamp"];

  console.debug("[SECURITY] Incoming request", {
    requestId,
    hasSecret: !!receivedSecret,
    hasSignature: !!receivedSignature,
    hasTimestamp: !!receivedTimestamp,
  });

  // 1. Missing headers
  if (!receivedSecret || !receivedSignature || !receivedTimestamp) {
    console.warn("[SECURITY_FAIL] Missing headers", { requestId });
    return res.status(403).json({
      success: false,
      message: "Unauthorized request",
    });
  }

  // 2. Secret check
  if (receivedSecret !== process.env.INTERNAL_API_SECRET) {
    console.warn("[SECURITY_FAIL] Invalid secret", {
      requestId,
      receivedPrefix: receivedSecret?.substring(0, 4),
    });
    return res.status(403).json({
      success: false,
      message: "Unauthorized request",
    });
  }

  // 3. Timestamp check
  const now = Date.now();
  const timestamp = parseInt(receivedTimestamp);
  const age = now - timestamp;

  console.debug("[SECURITY] Timestamp check", {
    requestId,
    ageMs: age,
  });

  if (isNaN(timestamp) || age > 30000 || age < -5000) {
    console.warn("[SECURITY_FAIL] Timestamp invalid/expired", {
      requestId,
      ageMs: age,
    });
    return res.status(403).json({
      success: false,
      message: "Request expired",
    });
  }

  // 4. SAFE orderId & amount read (FIX)
  const orderId =
    req.body?.metadata?.orderId ??
    req.body?.orderId ??
    null;

  const amount =
    req.body?.amount ??
    req.body?.metadata?.amount ??
    null;

  if (!orderId || amount === null || amount === undefined) {
    console.warn("[SECURITY_FAIL] Missing orderId/amount for signature", {
      requestId,
      orderId,
      amount,
    });
    return res.status(403).json({
      success: false,
      message: "Unauthorized request",
    });
  }

  // 5. Signature check
  const dataToSign = `${receivedTimestamp}:${orderId}:${amount}`;
  const expectedSignature = crypto
    .createHmac("sha256", process.env.INTERNAL_API_SECRET)
    .update(dataToSign)
    .digest("hex");

  console.debug("[SECURITY] Signature verify", {
    requestId,
    orderId,
    amount,
    signatureMatch: receivedSignature === expectedSignature,
  });

  if (receivedSignature !== expectedSignature) {
    console.warn("[SECURITY_FAIL] Invalid signature", {
      requestId,
      orderId,
      amount,
    });
    return res.status(403).json({
      success: false,
      message: "Unauthorized request",
    });
  }

  console.debug("[SECURITY_OK] Request validated", { requestId });
  next();
};


// // middleware/initiate-security.js
// import crypto from "crypto";
// import { v4 as uuidv4 } from "uuid";

// export const initiateSecurityMiddleware = (req, res, next) => {
//   const requestId = req.headers['x-request-id'] || uuidv4();
//   req.requestId = requestId;

//   const receivedSecret = req.headers['x-internal-secret'];
//   const receivedSignature = req.headers['x-signature'];
//   const receivedTimestamp = req.headers['x-timestamp'];

//   if (!receivedSecret || !receivedSignature || !receivedTimestamp) {
//     return res.status(403).json({ 
//       success: false, 
//       message: "Unauthorized request" 
//     });
//   }

//   if (receivedSecret !== process.env.INTERNAL_API_SECRET) {
//     return res.status(403).json({ 
//       success: false, 
//       message: "Unauthorized request" 
//     });
//   }

//   const now = Date.now();
//   const timestamp = parseInt(receivedTimestamp);
//   const age = now - timestamp;

//   if (isNaN(timestamp) || age > 30000 || age < -5000) {
//     return res.status(403).json({ 
//       success: false, 
//       message: "Request expired" 
//     });
//   }

//   const { orderId, amount } = req.body.metadata || req.body;
//   const dataToSign = `${receivedTimestamp}:${orderId}:${amount}`;
//   const expectedSignature = crypto
//     .createHmac('sha256', process.env.INTERNAL_API_SECRET)
//     .update(dataToSign)
//     .digest('hex');

//   if (receivedSignature !== expectedSignature) {
//     return res.status(403).json({ 
//       success: false, 
//       message: "Unauthorized request" 
//     });
//   }

//   next();
// };