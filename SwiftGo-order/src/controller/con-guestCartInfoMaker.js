import pool from "../data-source.js";
import { log } from "../utility/winston-log-order.js";
import crypto from "crypto";
import { placeOnlineOrder } from "../controller/con-createOrder-online.js";
import { placeCashOrder } from "../controller/con-createOrder-cash.js";

export const guestPickupPlaceOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const {
      qrCode,
      customerPhone,
      orderServeType: frontendMode,
      paymentMethod,
      customerName,
      deliveryAddress,
      landmark,
    } = req.body;

    const guestId = req.guest?.guestId;
    const idempotencyKey = req.headers["x-idempotency-key"] || null;

    log.request.started(reqId, req.method, req.path, {
      guestId,
      hasIdempotencyKey: !!idempotencyKey,
    });

    // ── Basic validations ──────────────────────────────────
    if (!guestId)
      return res.status(400).json({ success: false, message: "Guest ID missing" });

    if (!qrCode)
      return res.status(400).json({ success: false, message: "QR code missing" });

    if (!customerPhone)
      return res.status(400).json({ success: false, message: "Phone number required for WhatsApp notification" });

    if (!/^\d{10}$/.test(customerPhone))
      return res.status(400).json({ success: false, message: "Phone number must be exactly 10 digits" });

    // ── Delivery validations ────────────────────────────────
    if (frontendMode === "delivery") {
      if (!customerName?.trim())
        return res.status(400).json({ success: false, message: "Customer name is required for delivery" });

      if (!deliveryAddress?.trim())
        return res.status(400).json({ success: false, message: "Delivery address is required" });

      if (!landmark?.trim())
        return res.status(400).json({ success: false, message: "Landmark is required for delivery" });

      if (!["online", "cod"].includes(paymentMethod))
        return res.status(400).json({ success: false, message: "Payment method must be 'online' or 'cod'" });
    }

    // ── QR Code check ───────────────────────────────────────
    const result = await pool.query(
      "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
      [qrCode]
    );

    if (result.rows.length === 0)
      return res.status(404).json({ success: false, message: "QR not found" });

    const { qr_type, table_no } = result.rows[0];
    const qrType = qr_type.toLowerCase();

    let orderServeType;
    if (qrType === "table") {
      orderServeType = "table";
    } else if (qrType === "pickup") {
      orderServeType = frontendMode; // "takeaway" | "delivery"
    } else {
      return res.status(400).json({ success: false, message: `Unsupported QR type: ${qrType}` });
    }

    log.info("QR validated, routing order", {
      event: "routing_order",
      reqId,
      guestId,
      orderServeType,
      paymentMethod: paymentMethod || "online",
    });

    // ── Payload ─────────────────────────────────────────────
    const payload = {
      body: {
        orderServeType,
        notificationMethod: "whatsapp",
        customerPhone,
        paymentMethod: paymentMethod || "online",
        ...(orderServeType === "table" && table_no ? { tableNumber: table_no } : {}),
        ...(orderServeType === "delivery" ? { customerName, deliveryAddress, landmark } : {}),
      },
      user: {
        userType: "guest",
        userId: guestId,
      },
    };

    req.body = payload;
    if (idempotencyKey) req.headers["x-idempotency-key"] = idempotencyKey;

    // ── Route: COD → placeCashOrder, Online → placeOnlineOrder ──
    if (paymentMethod === "cod") {
      return await placeCashOrder(req, res);
    } else {
      return await placeOnlineOrder(req, res);
    }

  } catch (error) {
    const duration = Date.now() - startTime;
    log.error("Guest order placement failed", {
      event: "guest_order_failed",
      reqId,
      error: error.message,
      stack: error.stack,
    });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
    return res.status(500).json({
      success: false,
      message: "Guest place order error",
      error: error.message,
    });
  }
};
// import pool from "../data-source.js";
// import { log } from "../utility/winston-log-order.js";
// import crypto from "crypto";
// import { placeOnlineOrder } from "../controller/con-createOrder-online.js";

// export const guestPickupPlaceOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { qrCode, customerPhone, orderServeType: frontendMode } = req.body;
//     const guestId = req.guest?.guestId;
//     const idempotencyKey = req.headers["x-idempotency-key"] || null;

//     log.request.started(reqId, req.method, req.path, { 
//       guestId, 
//       hasIdempotencyKey: !!idempotencyKey 
//     });

//     if (!guestId) {
//       log.validation.failed('guestPickupPlaceOrder', 'Guest ID missing', { reqId });
//       return res.status(400).json({ success: false, message: "Guest ID missing" });
//     }

//     if (!qrCode) {
//       log.validation.failed('guestPickupPlaceOrder', 'QR code missing', { reqId, guestId });
//       return res.status(400).json({ success: false, message: "QR code missing" });
//     }

//     if (!customerPhone) {
//       log.validation.failed('guestPickupPlaceOrder', 'Phone number missing', { reqId, guestId });
//       return res.status(400).json({ success: false, message: "Phone number required for WhatsApp notification" });
//     }

//     if (!/^\d{10}$/.test(customerPhone)) {
//       log.validation.failed('guestPickupPlaceOrder', 'Invalid phone number format', { reqId, guestId });
//       return res.status(400).json({ success: false, message: "Phone number must be exactly 10 digits" });
//     }

//     const result = await pool.query(
//       "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (result.rows.length === 0) {
//       log.warn("QR code not found", { event: 'qr_not_found', reqId, guestId });
//       return res.status(404).json({ success: false, message: "QR not found" });
//     }

//     const { qr_type, table_no } = result.rows[0];
//     const qrType = qr_type.toLowerCase();

//     log.info("QR code validated", { event: 'qr_validated', reqId, guestId, qrType, tableNo: table_no });

//     let orderServeType;
//     if (qrType === "table") {
//       orderServeType = "table";
//     } else if (qrType === "pickup") {
//       // takeaway aaye to pickup bhejo, delivery aaye to delivery bhejo
//       // orderServeType = frontendMode === "takeaway" ? "pickup" : frontendMode;
//       orderServeType = frontendMode;
//     } else {
//       log.warn("Unsupported QR type", { event: 'unsupported_qr_type', reqId, guestId, qrType });
//       return res.status(400).json({ success: false, message: `Unsupported QR type: ${qrType}` });
//     }

//     const payload = {
//       body: {
//         orderServeType,
//         notificationMethod: "whatsapp",
//         customerPhone,
//         ...(orderServeType === "table" && table_no ? { tableNumber: table_no } : {}),
//       },
//       user: {
//         userType: "guest",
//         userId: guestId,
//       },
//     };

//     log.info("Forwarding guest order to placeOnlineOrder", {
//       event: 'forwarding_order',
//       reqId,
//       guestId,
//       orderServeType,
//       hasIdempotencyKey: !!idempotencyKey
//     });

//     req.body = payload;
//     if (idempotencyKey) req.headers["x-idempotency-key"] = idempotencyKey;

//     return await placeOnlineOrder(req, res);

//   } catch (error) {
//     const duration = Date.now() - startTime;

//     log.error("Guest order placement failed", {
//       event: 'guest_order_failed',
//       reqId,
//       error: error.message,
//       stack: error.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });

//     return res.status(500).json({
//       success: false,
//       message: "Guest place order error",
//       error: error.message,
//     });
//   }
// };



































// import pool from "../data-source.js";
// import { log } from "../utility/winston-log-order.js";
// import crypto from "crypto";
// import { placeOnlineOrder } from "../controller/con-createOrder-online.js";

// export const guestPickupPlaceOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { qrCode, customerPhone } = req.body;
//     const guestId = req.guest?.guestId;
//     const idempotencyKey = req.headers["x-idempotency-key"] || null;

//     log.request.started(reqId, req.method, req.path, { 
//       guestId, 
//       hasIdempotencyKey: !!idempotencyKey 
//     });

//     if (!guestId) {
//       log.validation.failed('guestPickupPlaceOrder', 'Guest ID missing', { reqId });
//       return res.status(400).json({ success: false, message: "Guest ID missing" });
//     }

//     if (!qrCode) {
//       log.validation.failed('guestPickupPlaceOrder', 'QR code missing', { reqId, guestId });
//       return res.status(400).json({ success: false, message: "QR code missing" });
//     }

//     if (!customerPhone) {
//       log.validation.failed('guestPickupPlaceOrder', 'Phone number missing', { reqId, guestId });
//       return res.status(400).json({ success: false, message: "Phone number required for WhatsApp notification" });
//     }

//     if (!/^\d{10}$/.test(customerPhone)) {
//       log.validation.failed('guestPickupPlaceOrder', 'Invalid phone number format', { reqId, guestId });
//       return res.status(400).json({ success: false, message: "Phone number must be exactly 10 digits" });
//     }

//     const result = await pool.query(
//       "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (result.rows.length === 0) {
//       log.warn("QR code not found", { event: 'qr_not_found', reqId, guestId });
//       return res.status(404).json({ success: false, message: "QR not found" });
//     }

//     const { qr_type, table_no } = result.rows[0];
//     const qrType = qr_type.toLowerCase();

//     log.info("QR code validated", { event: 'qr_validated', reqId, guestId, qrType, tableNo: table_no });

//     let orderServeType;
//     if (qrType === "table") {
//       orderServeType = "table";
//     } else if (qrType === "pickup") {
//       orderServeType = "takeaway";
//     } else {
//       log.warn("Unsupported QR type", { event: 'unsupported_qr_type', reqId, guestId, qrType });
//       return res.status(400).json({ success: false, message: `Unsupported QR type: ${qrType}` });
//     }

//     const payload = {
//       body: {
//         orderServeType,
//         notificationMethod: "whatsapp",
//         customerPhone,
//         ...(orderServeType === "table" && table_no ? { tableNumber: table_no } : {}),
//       },
//       user: {
//         userType: "guest",
//         userId: guestId,
//       },
//     };

//     log.info("Forwarding guest order to placeOnlineOrder", {
//       event: 'forwarding_order',
//       reqId,
//       guestId,
//       orderServeType,
//       hasIdempotencyKey: !!idempotencyKey
//     });

//     // ✅ Direct function call - no axios, no HTTP
//     req.body = payload;
//     if (idempotencyKey) req.headers["x-idempotency-key"] = idempotencyKey;

//     return await placeOnlineOrder(req, res);

//   } catch (error) {
//     const duration = Date.now() - startTime;

//     log.error("Guest order placement failed", {
//       event: 'guest_order_failed',
//       reqId,
//       error: error.message,
//       stack: error.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });

//     return res.status(500).json({
//       success: false,
//       message: "Guest place order error",
//       error: error.message,
//     });
//   }
// };



















































//   NICHE OLD CODE H ASAAL UPER VAAAL COMMECTED VAAL WORKING GOOD H USKE UPER VALA DLEIVERY K LIYE TEST HO RHA H 
// import pool from "../data-source.js";
// import axios from "axios";
// import { log } from "../utility/winston-log-order.js";
// import crypto from "crypto";

// export const guestPickupPlaceOrder = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { qrCode, customerPhone } = req.body;
//     const guestId = req.guest?.guestId;
//     const idempotencyKey = req.headers["x-idempotency-key"] || null;

//     log.request.started(reqId, req.method, req.path, { 
//       guestId, 
//       hasIdempotencyKey: !!idempotencyKey 
//     });

//     // ========================================
//     // VALIDATIONS
//     // ========================================
//     if (!guestId) {
//       log.validation.failed('guestPickupPlaceOrder', 'Guest ID missing', { reqId });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Guest ID missing",
//       });
//     }

//     if (!qrCode) {
//       log.validation.failed('guestPickupPlaceOrder', 'QR code missing', { reqId, guestId });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "QR code missing",
//       });
//     }

//     if (!customerPhone) {
//       log.validation.failed('guestPickupPlaceOrder', 'Phone number missing', { reqId, guestId });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Phone number required for WhatsApp notification",
//       });
//     }

//     if (!/^\d{10}$/.test(customerPhone)) {
//       log.validation.failed('guestPickupPlaceOrder', 'Invalid phone number format', { 
//         reqId, 
//         guestId 
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Phone number must be exactly 10 digits",
//       });
//     }

//     // ========================================
//     // QR CODE VALIDATION
//     // ========================================
//     const result = await pool.query(
//       "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (result.rows.length === 0) {
//       log.warn("QR code not found", {
//         event: 'qr_not_found',
//         reqId,
//         guestId
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 404, duration);

//       return res.status(404).json({
//         success: false,
//         message: "QR not found",
//       });
//     }

//     const { qr_type, table_no } = result.rows[0];
//     const qrType = qr_type.toLowerCase();

//     log.info("QR code validated", {
//       event: 'qr_validated',
//       reqId,
//       guestId,
//       qrType,
//       tableNo: table_no
//     });

//     // ========================================
//     // DETERMINE ORDER SERVE TYPE
//     // ========================================
//     let orderServeType;

//     if (qrType === "table") {
//       orderServeType = "table";
//     } else if (qrType === "pickup") {
//       orderServeType = "takeaway";
//     } else {
//       log.warn("Unsupported QR type", {
//         event: 'unsupported_qr_type',
//         reqId,
//         guestId,
//         qrType
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: `Unsupported QR type: ${qrType}`,
//       });
//     }

//     // ========================================
//     // BUILD PAYLOAD FOR PLACE ONLINE ORDER
//     // ========================================
//     const payload = {
//       body: {
//         orderServeType,
//         notificationMethod: "whatsapp",
//         customerPhone,
//       },
//       user: {
//         userType: "guest",
//         userId: guestId,
//       },
//     };

//     if (orderServeType === "table" && table_no) {
//       payload.body.tableNumber = table_no;
//     }

//     log.info("Forwarding guest order to placeOnlineOrder", {
//       event: 'forwarding_order',
//       reqId,
//       guestId,
//       orderServeType,
//       hasIdempotencyKey: !!idempotencyKey
//     });

//     // ========================================
//     // CALL PLACE ONLINE ORDER CONTROLLER
//     // ========================================
//     const headers = {
//       "Content-Type": "application/json",
//       "x-internal-call": `guest-${orderServeType}`,
//     };

//     if (idempotencyKey) {
//       headers["X-Idempotency-Key"] = idempotencyKey;
//     }

//     const response = await axios.post(
//       "http://localhost:4004/api/v1/order/placeorder/online",
//       payload,
//       { headers }
//     );

//     const duration = Date.now() - startTime;
//     log.performance('guestPickupPlaceOrder', duration, { reqId, guestId });

//     log.info("Guest order placed successfully", {
//       event: 'guest_order_placed',
//       reqId,
//       guestId,
//       orderServeType,
//       responseStatus: response.status
//     });

//     log.request.completed(reqId, req.method, req.path, response.status, duration, { 
//       guestId, 
//       orderServeType 
//     });

//     return res.status(response.status).json(response.data);

//   } catch (error) {
//     const duration = Date.now() - startTime;

//     if (error.response) {
//       log.error("Guest order forwarding failed with response", {
//         event: 'guest_order_forward_failed',
//         reqId,
//         error: error.message,
//         responseStatus: error.response.status,
//         responseData: error.response.data
//       });

//       log.request.completed(reqId, req.method, req.path, error.response.status, duration, { 
//         error: error.message 
//       });

//       return res.status(error.response.status).json(error.response.data);
//     }

//     log.error("Guest order placement failed", {
//       event: 'guest_order_failed',
//       reqId,
//       error: error.message,
//       stack: error.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: error.message 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Guest place order error",
//       error: error.message,
//     });
//   }
// };

// import pool from "../data-source.js";
// import axios from "axios";

// export const guestPickupPlaceOrder = async (req, res) => {
//   try {
//     console.log("\n===============================");
//     console.log("🎯 GUEST PLACE ORDER HIT");
//     console.log("===============================\n");

//     console.log("➡️ Incoming body:", req.body);
//     console.log("➡️ Guest object:", req.guest);

//     const { qrCode, customerPhone } = req.body;
//     const guestId = req.guest?.guestId;

//     // ✅ Pick up idempotency key from frontend
//     const idempotencyKey = req.headers["x-idempotency-key"] || null;

//     // ========================================
//     // VALIDATIONS
//     // ========================================
//     if (!guestId) {
//       return res.status(400).json({
//         success: false,
//         message: "Guest ID missing",
//       });
//     }

//     if (!qrCode) {
//       return res.status(400).json({
//         success: false,
//         message: "QR code missing",
//       });
//     }

//     if (!customerPhone) {
//       return res.status(400).json({
//         success: false,
//         message: "Phone number required for WhatsApp notification",
//       });
//     }

//     if (!/^\d{10}$/.test(customerPhone)) {
//       return res.status(400).json({
//         success: false,
//         message: "Phone number must be exactly 10 digits",
//       });
//     }

//     // ========================================
//     // QR CODE VALIDATION
//     // ========================================
//     const result = await pool.query(
//       "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (result.rows.length === 0) {
//       return res.status(404).json({
//         success: false,
//         message: "QR not found",
//       });
//     }

//     const { qr_type, table_no } = result.rows[0];
//     const qrType = qr_type.toLowerCase();

//     // ========================================
//     // DETERMINE ORDER SERVE TYPE
//     // ========================================
//     let orderServeType;

//     if (qrType === "table") {
//       orderServeType = "table";
//     } else if (qrType === "pickup") {
//       orderServeType = "pickup";
//     } else {
//       return res.status(400).json({
//         success: false,
//         message: `Unsupported QR type: ${qrType}`,
//       });
//     }

//     // ========================================
//     // BUILD PAYLOAD FOR PLACE ONLINE ORDER
//     // ========================================
//     const payload = {
//       body: {
//         orderServeType,
//         notificationMethod: "whatsapp",
//         customerPhone,
//       },
//       user: {
//         userType: "guest",
//         userId: guestId,
//       },
//     };

//     if (orderServeType === "table" && table_no) {
//       payload.body.tableNumber = table_no;
//     }

//     console.log("📤 Payload sent to placeOnlineOrder:");
//     console.log(JSON.stringify(payload, null, 2));

//     // ========================================
//     // CALL PLACE ONLINE ORDER CONTROLLER
//     // ✅ Forward idempotency key if present
//     // ========================================
//     const headers = {
//       "Content-Type": "application/json",
//       "x-internal-call": `guest-${orderServeType}`,
//     };

//     if (idempotencyKey) {
//       headers["X-Idempotency-Key"] = idempotencyKey;
//     }

//     const response = await axios.post(
//       "http://localhost:4004/api/v1/order/placeorder/online",
//       payload,
//       { headers }
//     );

//     console.log("✅ Response from placeOnlineOrder:");
//     console.log(JSON.stringify(response.data, null, 2));

//     // ========================================
//     // FORWARD RESPONSE AS-IS
//     // ========================================
//     return res.status(response.status).json(response.data);

//   } catch (error) {
//     console.error("❌ Guest Place Order Error:", error.message);

//     if (error.response) {
//       return res.status(error.response.status).json(error.response.data);
//     }

//     return res.status(500).json({
//       success: false,
//       message: "Guest place order error",
//       error: error.message,
//     });
//   }
// };


// import pool from "../data-source.js";
// import axios from "axios";

// export const guestPickupPlaceOrder = async (req, res) => {
//   try {
//     console.log("\n===============================");
//     console.log("🎯 GUEST PLACE ORDER HIT");
//     console.log("===============================\n");

//     console.log("➡️ Incoming body:", req.body);
//     console.log("➡️ Guest object:", req.guest);

//     const { qrCode, customerPhone } = req.body;
//     const guestId = req.guest?.guestId;

//     // ========================================
//     // VALIDATIONS
//     // ========================================
//     if (!guestId) {
//       console.log("❌ Guest ID missing");
//       return res.status(400).json({ success: false, message: "Guest ID missing" });
//     }

//     if (!qrCode) {
//       console.log("❌ QR code missing");
//       return res.status(400).json({ success: false, message: "QR code missing" });
//     }

//     if (!customerPhone) {
//       console.log("❌ Phone number missing");
//       return res.status(400).json({ 
//         success: false, 
//         message: "Phone number required for WhatsApp notification" 
//       });
//     }

//     if (!/^\d{10}$/.test(customerPhone)) {
//       console.log("❌ Invalid phone number:", customerPhone);
//       return res.status(400).json({ 
//         success: false, 
//         message: "Phone number must be exactly 10 digits" 
//       });
//     }

//     // ========================================
//     // QR CODE VALIDATION
//     // ========================================
//     console.log("🔍 Validating QR code:", qrCode);

//     const result = await pool.query(
//       "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     console.log("📦 QR DB result:", result.rows);

//     if (result.rows.length === 0) {
//       console.log("❌ QR not found in DB");
//       return res.status(404).json({ success: false, message: "QR not found" });
//     }

//     const { qr_type, table_no } = result.rows[0];
//     const qrType = qr_type.toLowerCase();

//     console.log(`📍 QR Type: ${qrType}`);
//     if (qrType === "table") {
//       console.log(`📍 Table Number: ${table_no}`);
//     }

//     // ========================================
//     // DETERMINE ORDER SERVE TYPE
//     // ========================================
//     let orderServeType;
//     if (qrType === "table") {
//       orderServeType = "table";
//     } else if (qrType === "pickup") {
//       orderServeType = "pickup";
//     } else {
//       console.log("❌ Unsupported QR type:", qrType);
//       return res.status(400).json({ 
//         success: false, 
//         message: `Unsupported QR type: ${qrType}` 
//       });
//     }

//     // ========================================
//     // BUILD PAYLOAD FOR PLACEORDER
//     // ========================================
//     const payload = {
//       body: {
//         orderServeType,
//         paymentMethod: "online",
//         notificationMethod: "whatsapp",
//         customerPhone,
//       },
//       user: {
//         userType: "guest",
//         userId: guestId,
//       },
//     };

//     if (qrType === "table" && table_no) {
//       payload.body.tableNumber = table_no;
//     }

//     console.log("📤 Payload sent to placeOrder:");
//     console.log(JSON.stringify(payload, null, 2));

//     // ========================================
//     // CALL PLACEORDER MICROSERVICE
//     // ========================================
//     const response = await axios.post(
//       "http://localhost:4004/swift-go/createorder/placeorder",
//       payload,
//       {
//         headers: {
//           "Content-Type": "application/json",
//           "x-internal-call": `guest-${qrType}`,
//         },
//       }
//     );

//     console.log("✅ RAW response from placeOrder:");
//     console.log(JSON.stringify(response.data, null, 2));

//     // ✅ FIXED: Access nested payment object
//     console.log("\n🔎 Payment fields check:");
//     console.log("orderId:", response.data?.orderId);
//     console.log("razorpayOrderId:", response.data?.payment?.razorpayOrderId);
//     console.log("amount:", response.data?.payment?.amount);
//     console.log("currency:", response.data?.payment?.currency);
//     console.log("gateway:", response.data?.payment?.gateway);

//     // ========================================
//     // FORWARD RESPONSE AS-IS
//     // ========================================
//     return res.status(response.status).json(response.data);

//   } catch (error) {
//     console.error("❌ Guest Place Order Error:", error.message);

//     if (error.response) {
//       console.error("📦 Error response from placeOrder:");
//       console.error(JSON.stringify(error.response.data, null, 2));
//       return res.status(error.response.status).json(error.response.data);
//     }

//     return res.status(500).json({
//       success: false,
//       message: "Guest place order error",
//       error: error.message,
//     });
//   }
// };


// import pool from "../data-source.js";
// import axios from "axios";

// export const guestPickupPlaceOrder = async (req, res) => {
//   try {
//     console.log("\n===============================");
//     console.log("🎯 GUEST PLACE ORDER HIT");
//     console.log("===============================\n");

//     console.log("➡️ Incoming body:", req.body);
//     console.log("➡️ Guest object:", req.guest);

//     const { qrCode, customerPhone } = req.body;
//     const guestId = req.guest?.guestId;

//     // ========================================
//     // VALIDATIONS
//     // ========================================
//     if (!guestId) {
//       console.log("❌ Guest ID missing");
//       return res.status(400).json({ success: false, message: "Guest ID missing" });
//     }

//     if (!qrCode) {
//       console.log("❌ QR code missing");
//       return res.status(400).json({ success: false, message: "QR code missing" });
//     }

//     if (!customerPhone) {
//       console.log("❌ Phone number missing");
//       return res.status(400).json({ 
//         success: false, 
//         message: "Phone number required for WhatsApp notification" 
//       });
//     }

//     if (!/^\d{10}$/.test(customerPhone)) {
//       console.log("❌ Invalid phone number:", customerPhone);
//       return res.status(400).json({ 
//         success: false, 
//         message: "Phone number must be exactly 10 digits" 
//       });
//     }

//     // ========================================
//     // QR CODE VALIDATION
//     // ========================================
//     console.log("🔍 Validating QR code:", qrCode);

//     const result = await pool.query(
//       "SELECT qr_type, table_no FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     console.log("📦 QR DB result:", result.rows);

//     if (result.rows.length === 0) {
//       console.log("❌ QR not found in DB");
//       return res.status(404).json({ success: false, message: "QR not found" });
//     }

//     const { qr_type, table_no } = result.rows[0];
//     const qrType = qr_type.toLowerCase();

//     console.log(`📍 QR Type: ${qrType}`);
//     if (qrType === "table") {
//       console.log(`📍 Table Number: ${table_no}`);
//     }

//     // ========================================
//     // DETERMINE ORDER SERVE TYPE
//     // ========================================
//     let orderServeType;
//     if (qrType === "table") {
//       orderServeType = "table";
//     } else if (qrType === "pickup") {
//       orderServeType = "pickup";
//     } else {
//       console.log("❌ Unsupported QR type:", qrType);
//       return res.status(400).json({ 
//         success: false, 
//         message: `Unsupported QR type: ${qrType}` 
//       });
//     }

//     // ========================================
//     // BUILD PAYLOAD FOR PLACEORDER
//     // ========================================
//     const payload = {
//       body: {
//         orderServeType,
//         paymentMethod: "online",
//         notificationMethod: "whatsapp",
//         customerPhone,
//       },
//       user: {
//         userType: "guest",
//         userId: guestId,
//       },
//     };

//     if (qrType === "table" && table_no) {
//       payload.body.tableNumber = table_no;
//     }

//     console.log("📤 Payload sent to placeOrder:");
//     console.log(JSON.stringify(payload, null, 2));

//     // ========================================
//     // CALL PLACEORDER MICROSERVICE
//     // ========================================
//     const response = await axios.post(
//       "http://localhost:4004/swift-go/createorder/placeorder",
//       payload,
//       {
//         headers: {
//           "Content-Type": "application/json",
//           "x-internal-call": `guest-${qrType}`,
//         },
//       }
//     );

//     console.log("✅ RAW response from placeOrder:");
//     console.log(response.data);

//     // 🔍 EXTRA DEBUG FOR RAZORPAY DATA
//     console.log("🔎 Razorpay fields check:");
//     console.log("razorpayOrderId:", response.data?.razorpayOrderId);
//     console.log("razorpayKeyId:", response.data?.razorpayKeyId);
//     console.log("amount:", response.data?.amount);
//     console.log("currency:", response.data?.currency);

//     // ========================================
//     // FORWARD RESPONSE AS-IS
//     // ========================================
//     return res.status(response.status).json(response.data);

//   } catch (error) {
//     console.error("❌ Guest Place Order Error:", error.message);

//     if (error.response) {
//       console.error("📦 Error response from placeOrder:");
//       console.error(error.response.data);
//       return res.status(error.response.status).json(error.response.data);
//     }

//     return res.status(500).json({
//       success: false,
//       message: "Guest place order error",
//       error: error.message,
//     });
//   }
// };
