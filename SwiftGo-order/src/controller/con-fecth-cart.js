import pool from "../data-source.js";
import AdminCart from "../models/mod-admincart.js";
import Order from "../models/mod-orders.js";
import TableCart from "../models/mod-tablecart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import jwt from "jsonwebtoken";
import { log } from "../utility/winston-log-order.js";
import crypto from "crypto";


export function encryptPhone(phone) {
  if (!phone) return null;
  const algorithm = 'aes-256-cbc';
  const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, 'hex');
  const iv = Buffer.from(process.env.PHONE_ENCRYPTION_IV, 'hex');
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(phone, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return encrypted;
}

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 A D M I N
//
//
//////////////////////////////////////////////////////////////////////////////////////// */
export const getAdminCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { customer_id } = req.admin;
    const adminId = customer_id;
    const { paymentMethod, orderServeType, customerPhone } = req.body;

    log.request.started(reqId, req.method, req.path, { adminId });

    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [adminId]
    );

    if (userResult.rowCount === 0) {
      log.warn("Admin not found in database", {
        event: 'admin_not_found',
        reqId,
        userId: adminId
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);
      return res.status(404).json({ success: false, message: "Admin not found" });
    }

    const branchId = userResult.rows[0].current_branch_id;

    // ============================
    // Fetch Branch GST Info
    // ============================
    const branchResult = await pool.query(
      `SELECT CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number
       FROM branches WHERE branch_id = $1`,
      [branchId]
    );

    const gstNumber = branchResult.rows.length > 0 ? branchResult.rows[0].gst_number : null;

    // ============================
    // Fetch Cart
    // ============================
    let cart = await AdminCart.findOne({ adminId, branchId });

    const emptyBilling = {
      subtotal: 0,
      foodTax: 0,
      foodTaxRate: gstNumber ? 5 : 0,
      deliveryCharge: 0,
      outstandingDue: 0,
      total: 0,
    };

    if (!cart) {
      log.info("Empty admin cart retrieved", {
        event: 'cart_retrieved',
        reqId,
        userId: adminId,
        cartItems: 0,
        branchId
      });

      const duration = Date.now() - startTime;
      log.performance('getAdminCart', duration, { reqId, adminId });
      log.request.completed(reqId, req.method, req.path, 200, duration, { items: 0 });

      return res.status(200).json({
        success: true,
        cart: {
          items: [],
          billing: emptyBilling,
          paymentMethod: paymentMethod || null,
          orderServeType: orderServeType || null,
        },
      });
    }

    // ============================
    // Calculate Billing
    // ============================
    const itemsWithTotal = cart.items.map((item) => ({
      ...item.toObject(),
      itemTotal: Number((item.price * item.qty).toFixed(2)),
    }));

    const subtotal = Number(
      itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
    );

    const foodTax = gstNumber ? Math.round(subtotal * 0.05 * 100) / 100 : 0;
    const deliveryCharge = orderServeType === "delivery" ? 30 : 0;

    // ============================
    // Check Outstanding
    // ============================
    let outstandingDue = 0;
    if (customerPhone) {
      try {
        // Phone encrypt karke query karo — DB mein encrypted saved hai
        const encryptedPhone = encryptPhone(customerPhone);
        const outResult = await pool.query(
          `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
           FROM outstanding_records
           WHERE branch_id = $1 AND customer_phone = $2`,
          [branchId, encryptedPhone]
        );
        outstandingDue = parseFloat(outResult.rows[0].total_outstanding) || 0;
      } catch (outErr) {
        log.error("Outstanding check failed", {
          reqId,
          errorMessage: outErr.message
        });
        // Non-blocking
      }
    }

    const total = Number(
      (subtotal + foodTax + deliveryCharge + outstandingDue).toFixed(2)
    );

    const duration = Date.now() - startTime;
    log.performance('getAdminCart', duration, { reqId, adminId });

    log.info("Admin cart retrieved", {
      event: 'cart_retrieved',
      reqId,
      userId: adminId,
      cartItems: itemsWithTotal.length,
      cartTotal: total,
      branchId
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, {
      items: itemsWithTotal.length,
      total
    });

    res.status(200).json({
      success: true,
      cart: {
        items: itemsWithTotal,
        billing: {
          subtotal,
          foodTax,
          foodTaxRate: gstNumber ? 5 : 0,
          deliveryCharge,
          outstandingDue,
          total,
        },
        paymentMethod: paymentMethod || null,
        orderServeType: orderServeType || null,
      },
    });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to get admin cart", {
      event: 'get_cart_failed',
      reqId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, {
      error: err.message
    });

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
// export const getAdminCart = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { customer_id } = req.admin;
//     const adminId = customer_id;
//     const { paymentMethod, orderServeType, customerPhone } = req.body;

//     log.request.started(reqId, req.method, req.path, { adminId });

//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       log.warn("Admin not found in database", {
//         event: 'admin_not_found',
//         reqId,
//         userId: adminId
//       });

//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 404, duration);
//       return res.status(404).json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;

//     // ============================
//     // Fetch Branch GST Info
//     // ============================
//     const branchResult = await pool.query(
//       `SELECT CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number
//        FROM branches WHERE branch_id = $1`,
//       [branchId]
//     );

//     const gstNumber = branchResult.rows.length > 0 ? branchResult.rows[0].gst_number : null;

//     // ============================
//     // Fetch Cart
//     // ============================
//     let cart = await AdminCart.findOne({ adminId, branchId });

//     const emptyBilling = {
//       subtotal: 0,
//       foodTax: 0,
//       foodTaxRate: gstNumber ? 5 : 0,
//       deliveryCharge: 0,
//       outstandingDue: 0,
//       total: 0,
//     };

//     if (!cart) {
//       log.info("Empty admin cart retrieved", {
//         event: 'cart_retrieved',
//         reqId,
//         userId: adminId,
//         cartItems: 0,
//         branchId
//       });

//       const duration = Date.now() - startTime;
//       log.performance('getAdminCart', duration, { reqId, adminId });
//       log.request.completed(reqId, req.method, req.path, 200, duration, { items: 0 });

//       return res.status(200).json({
//         success: true,
//         cart: {
//           items: [],
//           billing: emptyBilling,
//           paymentMethod: paymentMethod || null,
//           orderServeType: orderServeType || null,
//         },
//       });
//     }

//     // ============================
//     // Calculate Billing
//     // ============================
//     const itemsWithTotal = cart.items.map((item) => ({
//       ...item.toObject(),
//       itemTotal: Number((item.price * item.qty).toFixed(2)),
//     }));

//     const subtotal = Number(
//       itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
//     );

//     const foodTax = gstNumber ? Math.round(subtotal * 0.05 * 100) / 100 : 0;
//     const deliveryCharge = orderServeType === "delivery" ? 30 : 0;

//     // ============================
//     // Check Outstanding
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
//         log.error("Outstanding check failed", {
//           reqId,
//           errorMessage: outErr.message
//         });
//         // Non-blocking
//       }
//     }

//     const total = Number(
//       (subtotal + foodTax + deliveryCharge + outstandingDue).toFixed(2)
//     );

//     const duration = Date.now() - startTime;
//     log.performance('getAdminCart', duration, { reqId, adminId });

//     log.info("Admin cart retrieved", {
//       event: 'cart_retrieved',
//       reqId,
//       userId: adminId,
//       cartItems: itemsWithTotal.length,
//       cartTotal: total,
//       branchId
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, {
//       items: itemsWithTotal.length,
//       total
//     });

//     res.status(200).json({
//       success: true,
//       cart: {
//         items: itemsWithTotal,
//         billing: {
//           subtotal,
//           foodTax,
//           foodTaxRate: gstNumber ? 5 : 0,
//           deliveryCharge,
//           outstandingDue,
//           total,
//         },
//         paymentMethod: paymentMethod || null,
//         orderServeType: orderServeType || null,
//       },
//     });

//   } catch (err) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to get admin cart", {
//       event: 'get_cart_failed',
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, {
//       error: err.message
//     });

//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// export const getAdminCart = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { customer_id } = req.admin;
//     const adminId = customer_id;

//     log.request.started(reqId, req.method, req.path, { adminId });

//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       log.warn("Admin not found in database", { 
//         event: 'admin_not_found',
//         reqId,
//         userId: adminId 
//       });

//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 404, duration);

//       return res.status(404).json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;
//     let cart = await AdminCart.findOne({ adminId, branchId });

//     if (!cart) {
//       log.info("Empty admin cart retrieved", {
//         event: 'cart_retrieved',
//         reqId,
//         userId: adminId,
//         cartItems: 0,
//         branchId
//       });

//       const duration = Date.now() - startTime;
//       log.performance('getAdminCart', duration, { reqId, adminId });
//       log.request.completed(reqId, req.method, req.path, 200, duration, { 
//         items: 0 
//       });

//       return res.status(200).json({
//         success: true,
//         cart: { items: [], total: 0 },
//       });
//     }

//     const itemsWithTotal = cart.items.map((item) => ({
//       ...item.toObject(),
//       itemTotal: Number((item.price * item.qty).toFixed(2)),
//     }));

//     const total = Number(
//       itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
//     );

//     const duration = Date.now() - startTime;
//     log.performance('getAdminCart', duration, { reqId, adminId });

//     log.info("Admin cart retrieved", {
//       event: 'cart_retrieved',
//       reqId,
//       userId: adminId,
//       cartItems: itemsWithTotal.length,
//       cartTotal: total,
//       branchId
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, { 
//       items: itemsWithTotal.length, 
//       total 
//     });

//     res.status(200).json({
//       success: true,
//       cart: {
//         items: itemsWithTotal,
//         total,
//       },
//     });
//   } catch (err) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to get admin cart", { 
//       event: 'get_cart_failed',
//       reqId,
//       error: err.message, 
//       stack: err.stack 
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: err.message 
//     });

//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 S T A F F
//
//
//////////////////////////////////////////////////////////////////////////////////////// */
export const getEmployeeCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { staffId, branchId } = req.staff;

    log.request.started(reqId, req.method, req.path, { staffId, branchId });

    if (!staffId || !branchId) {
      log.validation.failed('getEmployeeCart', 'Invalid staff token', { 
        reqId 
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);

      return res.status(400).json({
        success: false,
        message: "Invalid Staff Token",
      });
    }

    let cart = await StaffCart.findOne({ staffId, branchId });

    if (!cart) {
      log.info("Empty employee cart retrieved", {
        event: 'cart_retrieved',
        reqId,
        userId: staffId,
        cartItems: 0,
        branchId
      });

      const duration = Date.now() - startTime;
      log.performance('getEmployeeCart', duration, { reqId, staffId });
      log.request.completed(reqId, req.method, req.path, 200, duration, { 
        items: 0 
      });

      return res.status(200).json({
        success: true,
        cart: { items: [], total: 0 },
      });
    }

    const itemsWithTotal = cart.items.map((item) => ({
      ...item.toObject(),
      itemTotal: Number((item.price * item.qty).toFixed(2)),
    }));

    const total = Number(
      itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
    );

    const duration = Date.now() - startTime;
    log.performance('getEmployeeCart', duration, { reqId, staffId });

    log.info("Employee cart retrieved", {
      event: 'cart_retrieved',
      reqId,
      userId: staffId,
      cartItems: itemsWithTotal.length,
      cartTotal: total,
      branchId
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      items: itemsWithTotal.length, 
      total 
    });

    res.status(200).json({
      success: true,
      cart: {
        items: itemsWithTotal,
        total,
      },
    });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to get employee cart", { 
      event: 'get_cart_failed',
      reqId,
      error: err.message, 
      stack: err.stack 
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 G U E S T
//
//
//////////////////////////////////////////////////////////////////////////////////////// */
export const fetchGuestCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const token = req.cookies?.guestCartToken;

    log.request.started(reqId, req.method, req.path, { hasToken: !!token });

    if (!token) {
      log.validation.failed('fetchGuestCart', 'Guest token missing', { reqId });
      return res.status(200).json({
        items: [], totalItems: 0, totalPrice: 0, convenienceCharge: 0, grandTotal: 0,
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      log.warn("Invalid guest token", { event: 'invalid_guest_token', reqId });
      return res.status(200).json({
        items: [], totalItems: 0, totalPrice: 0, convenienceCharge: 0, grandTotal: 0,
      });
    }

    const guestId = decoded.guestId;
    const cart = await GuestCart.findOne({ guestId });

    if (!cart || !cart.items || cart.items.length === 0) {
      log.info("Empty guest cart retrieved", {
        event: 'cart_retrieved', reqId, userId: guestId,
        cartItems: 0, totalItems: 0, totalPrice: 0
      });

      const duration = Date.now() - startTime;
      log.performance('fetchGuestCart', duration, { reqId, guestId });
      log.request.completed(reqId, req.method, req.path, 200, duration, { items: 0 });

      return res.status(200).json({
        items: [], totalItems: 0, totalPrice: 0, convenienceCharge: 0, grandTotal: 0,
      });
    }

    const totalItems = cart.items.reduce((sum, item) => sum + (item.qty || 0), 0);
    const totalPrice = cart.items.reduce((sum, item) => sum + (item.price * (item.qty || 0)), 0);

    let convenienceCharge = 0;
    if (totalPrice <= 100) convenienceCharge = 2;
    else if (totalPrice <= 200) convenienceCharge = 5;
    else if (totalPrice <= 350) convenienceCharge = 8;
    else if (totalPrice <= 700) convenienceCharge = 10;
    else if (totalPrice <= 1000) convenienceCharge = 10;
    else convenienceCharge = 15;

    const grandTotal = totalPrice + convenienceCharge;

    const duration = Date.now() - startTime;
    log.performance('fetchGuestCart', duration, { reqId, guestId });

    log.info("Guest cart retrieved", {
      event: 'cart_retrieved', reqId, userId: guestId,
      cartItems: cart.items.length, totalItems, totalPrice, convenienceCharge, grandTotal
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, {
      items: cart.items.length, grandTotal
    });

    res.status(200).json({
      items: cart.items, totalItems, totalPrice, convenienceCharge, grandTotal,
    });

  } catch (error) {
    const duration = Date.now() - startTime;

    log.error("Failed to fetch guest cart", {
      event: 'get_cart_failed', reqId,
      error: error.message, stack: error.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });

    res.status(500).json({ message: "Server error" });
  }
};

// //////////////////
// export const getTableCart = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { tableId } = req.body;

//     if (!tableId) {
//       return res.status(400).json({ success: false, message: "cartId required" });
//     }

//     let cart = await TableCart.findOne({ tableId: tableId });

//     if (!cart) {
//       return res.status(200).json({
//         success: true,
//         cart: { items: [], total: 0 },
//       });
//     }

//     const itemsWithTotal = cart.items.map((item) => ({
//       ...item.toObject(),
//       itemTotal: Number((item.price * item.qty).toFixed(2)),
//     }));

//     const total = Number(
//       itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
//     );

//     res.status(200).json({
//       success: true,
//       cart: { items: itemsWithTotal, total },
//     });

//   } catch (err) {
//     res.status(500).json({ success: false, message: "Server error", error: err.message });
//   }
// };
export const getTableCart = async (req, res) => {
  try {
    const { tableId, paymentMethod, notificationMethod, customerPhone } = req.body;

    if (!tableId) {
      return res.status(400).json({ success: false, message: "tableId required" });
    }

    // ── Fetch Cart ──
    let cart = await TableCart.findOne({ tableId });

    // ── Branch ID from cart ──
    const branchId = cart?.branchId;

    // ── GST Check ──
    let gstNumber = null;
    if (branchId) {
      const branchResult = await pool.query(
        `SELECT CASE WHEN is_gst_registered = true THEN gst_number ELSE NULL END as gst_number
         FROM branches WHERE branch_id = $1`,
        [branchId]
      );
      gstNumber = branchResult.rows[0]?.gst_number ?? null;
    }

    const emptyBilling = {
      subtotal: 0,
      foodTax: 0,
      foodTaxRate: gstNumber ? 5 : 0,
      deliveryCharge: 0,
      outstandingDue: 0,
      total: 0,
    };

    if (!cart) {
      return res.status(200).json({
        success: true,
        cart: { items: [], billing: emptyBilling, paymentMethod: paymentMethod || null },
      });
    }

    // ── Billing ──
    const itemsWithTotal = cart.items.map((item) => ({
      ...item.toObject(),
      itemTotal: Number((item.price * item.qty).toFixed(2)),
    }));

    const subtotal = Number(
      itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
    );

    const foodTax = gstNumber ? Math.round(subtotal * 0.05 * 100) / 100 : 0;

    // ── Outstanding ──
    let outstandingDue = 0;
    if (customerPhone) {
      try {
        const encryptedPhone = encryptPhone(customerPhone);
        const outResult = await pool.query(
          `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
           FROM outstanding_records
           WHERE branch_id = $1 AND customer_phone = $2`,
          [branchId, encryptedPhone]
        );
        outstandingDue = parseFloat(outResult.rows[0].total_outstanding) || 0;
      } catch (outErr) {
        // non-blocking
      }
    }

    const total = Number((subtotal + foodTax + outstandingDue).toFixed(2));

    res.status(200).json({
      success: true,
      cart: {
        items: itemsWithTotal,
        billing: {
          subtotal,
          foodTax,
          foodTaxRate: gstNumber ? 5 : 0,
          deliveryCharge: 0,
          outstandingDue,
          total,
        },
        paymentMethod: paymentMethod || null,
      },
    });

  } catch (err) {
    res.status(500).json({ success: false, message: "Server error", error: err.message });
  }
};
// //////////////////

export const fetchDiningTablesStatus = async (req, res) => {
  const customerId = req.admin?.customer_id;

  try {
    const { branchId } = req.body;

    if (!branchId) {
      return res.status(400).json({ success: false, message: "branchId required" });
    }

    // Branch ownership check
    const branchCheck = await pool.query(
      `SELECT b.branch_id 
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    // Get all tables for this branch
    const qrResult = await pool.query(
      `SELECT qr_code, table_no FROM qr_codes 
       WHERE branch_id = $1 AND qr_type = 'table' 
       ORDER BY table_no ASC`,
      [branchId]
    );

    if (qrResult.rows.length === 0) {
      return res.status(200).json({ success: true, tables: [], message: "No tables found" });
    }

    // For each table, check/create cart and determine status
    const tables = await Promise.all(
      qrResult.rows.map(async (row) => {
        let cart = await TableCart.findOne({ branchId, tableId: row.qr_code });

        // Create cart if not exists
        if (!cart) {
          cart = new TableCart({
            branchId,
            tableId: row.qr_code,
            items: [],
          });
          await cart.save();
        }

        const itemCount = cart.items.length;
        const isOccupied = itemCount > 0;

        return {
          tableNo: row.table_no,
          qrCode: row.qr_code,
          status: isOccupied ? "occupied" : "available",
          ...(isOccupied && { items: itemCount }),
        };
      })
    );

    res.status(200).json({
      success: true,
      branchId,
      totalTables: tables.length,
      tables,
    });

  } catch (err) {
    log.error("fetchDiningTablesStatus: Failed", {
      customerId,
      branchId: req.body?.branchId,
      error: err.message,
      stack: err.stack,
    });
    res.status(500).json({ success: false, message: "Server error", error: err.message });
  }
};
// export const fetchGuestCart = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const token = req.cookies?.guestCartToken;

//     log.request.started(reqId, req.method, req.path, { hasToken: !!token });

//     if (!token) {
//       log.validation.failed('fetchGuestCart', 'Guest token missing', { 
//         reqId 
//       });

//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({ message: "Guest token missing" });
//     }

//     let decoded;
//     try {
//       decoded = jwt.verify(token, process.env.JWT_SECRET);
//     } catch (err) {
//       log.warn("Invalid guest token", { 
//         event: 'invalid_guest_token',
//         reqId 
//       });

//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({ message: "Invalid guest token" });
//     }

//     const guestId = decoded.guestId;

//     const cart = await GuestCart.findOne({ guestId });

//     if (!cart || !cart.items || cart.items.length === 0) {
//       log.info("Empty guest cart retrieved", {
//         event: 'cart_retrieved',
//         reqId,
//         userId: guestId,
//         cartItems: 0,
//         totalItems: 0,
//         totalPrice: 0
//       });

//       const duration = Date.now() - startTime;
//       log.performance('fetchGuestCart', duration, { reqId, guestId });
//       log.request.completed(reqId, req.method, req.path, 200, duration, { 
//         items: 0 
//       });

//       return res.status(200).json({
//         items: [],
//         totalItems: 0,
//         totalPrice: 0,
//         convenienceCharge: 0,
//         grandTotal: 0,
//       });
//     }

//     const totalItems = cart.items.reduce((sum, item) => sum + (item.qty || 0), 0);

//     const totalPrice = cart.items.reduce(
//       (sum, item) => sum + (item.price * (item.qty || 0)),
//       0
//     );

//     let convenienceCharge = 0;
//     if (totalPrice <= 100) convenienceCharge = 2;
//     else if (totalPrice <= 200) convenienceCharge = 5;
//     else if (totalPrice <= 350) convenienceCharge = 8;
//     else if (totalPrice <= 700) convenienceCharge = 10;
//     else if (totalPrice <= 1000) convenienceCharge = 10;
//     else convenienceCharge = 15;

//     const grandTotal = totalPrice + convenienceCharge;

//     const duration = Date.now() - startTime;
//     log.performance('fetchGuestCart', duration, { reqId, guestId });

//     log.info("Guest cart retrieved", {
//       event: 'cart_retrieved',
//       reqId,
//       userId: guestId,
//       cartItems: cart.items.length,
//       totalItems,
//       totalPrice,
//       convenienceCharge,
//       grandTotal
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, { 
//       items: cart.items.length, 
//       grandTotal 
//     });

//     res.status(200).json({
//       items: cart.items,
//       totalItems,
//       totalPrice,
//       convenienceCharge,
//       grandTotal,
//     });
//   } catch (error) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to fetch guest cart", { 
//       event: 'get_cart_failed',
//       reqId,
//       error: error.message, 
//       stack: error.stack 
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: error.message 
//     });

//     res.status(500).json({ message: "Server error" });
//   }
// };


// import pool from "../data-source.js";
// import AdminCart from "../models/mod-admincart.js";
// import Order from "../models/mod-orders.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import jwt from "jsonwebtoken";
// import logger from "../utility/winston-log-order.js";
// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 A D M I N
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const getAdminCart = async (req, res) => {
//   try {
//     const { customer_id } = req.admin;
//     const adminId = customer_id;

//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       logger.warn("GetAdminCart: Not found", { userId: adminId });
//       return res.status(404).json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;
//     let cart = await AdminCart.findOne({ adminId, branchId });

//     if (!cart) {
//       logger.info("GetAdminCart: Success", {
//         userId: adminId,
//         cartItems: 0,
//         branchId
//       });
//       return res.status(200).json({
//         success: true,
//         cart: { items: [], total: 0 },
//       });
//     }

//     const itemsWithTotal = cart.items.map((item) => ({
//       ...item.toObject(),
//       itemTotal: Number((item.price * item.qty).toFixed(2)),
//     }));

//     const total = Number(
//       itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
//     );

//     logger.info("GetAdminCart: Success", {
//       userId: adminId,
//       cartItems: itemsWithTotal.length,
//       cartTotal: total,
//       branchId
//     });
//     res.status(200).json({
//       success: true,
//       cart: {
//         items: itemsWithTotal,
//         total,
//       },
//     });
//   } catch (err) {
//     logger.error("GetAdminCart: Failed", { error: err.message, stack: err.stack });
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 S T A F F
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */
// export const getEmployeeCart = async (req, res) => {
//   try {
//     const { staffId, branchId } = req.staff;

//     if (!staffId || !branchId) {
//       logger.warn("GetEmployeeCart: Validation failed");
//       return res.status(400).json({
//         success: false,
//         message: "Invalid Staff Token",
//       });
//     }

//     let cart = await StaffCart.findOne({ staffId, branchId });

//     if (!cart) {
//       logger.info("GetEmployeeCart: Success", {
//         userId: staffId,
//         cartItems: 0,
//         branchId
//       });
//       return res.status(200).json({
//         success: true,
//         cart: { items: [], total: 0 },
//       });
//     }

//     const itemsWithTotal = cart.items.map((item) => ({
//       ...item.toObject(),
//       itemTotal: Number((item.price * item.qty).toFixed(2)),
//     }));

//     const total = Number(
//       itemsWithTotal.reduce((sum, item) => sum + item.itemTotal, 0).toFixed(2)
//     );

//     logger.info("GetEmployeeCart: Success", {
//       userId: staffId,
//       cartItems: itemsWithTotal.length,
//       cartTotal: total,
//       branchId
//     });

//     res.status(200).json({
//       success: true,
//       cart: {
//         items: itemsWithTotal,
//         total,
//       },
//     });

//   } catch (err) {
//     logger.error("GetEmployeeCart: Failed", { error: err.message, stack: err.stack });
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };




// export const fetchGuestCart = async (req, res) => {
//   try {
//     const token = req.cookies?.guestCartToken;

//     if (!token) {
//       logger.warn("FetchGuestCart: Validation failed");
//       return res.status(400).json({ message: "Guest token missing" });
//     }

//     let decoded;
//     try {
//       decoded = jwt.verify(token, process.env.JWT_SECRET);
//     } catch (err) {
//       logger.warn("FetchGuestCart: Invalid guest token");
//       return res.status(400).json({ message: "Invalid guest token" });
//     }

//     const guestId = decoded.guestId;

//     const cart = await GuestCart.findOne({ guestId });

//     if (!cart || !cart.items || cart.items.length === 0) {
//       logger.info("FetchGuestCart: Success", {
//         userId: guestId,
//         cartItems: 0,
//         totalItems: 0,
//         totalPrice: 0
//       });
//       return res.status(200).json({
//         items: [],
//         totalItems: 0,
//         totalPrice: 0,
//         convenienceCharge: 0,
//         grandTotal: 0,
//       });
//     }

//     const totalItems = cart.items.reduce((sum, item) => sum + (item.qty || 0), 0);

//     const totalPrice = cart.items.reduce(
//       (sum, item) => sum + (item.price * (item.qty || 0)),
//       0
//     );

//     let convenienceCharge = 0;
//     if (totalPrice <= 100) convenienceCharge = 2;
//     else if (totalPrice <= 200) convenienceCharge = 5;
//     else if (totalPrice <= 350) convenienceCharge = 8;
//     else if (totalPrice <= 700) convenienceCharge = 10;
//     else if (totalPrice <= 1000) convenienceCharge = 10;
//     else convenienceCharge = 15;

//     const grandTotal = totalPrice + convenienceCharge;

//     logger.info("FetchGuestCart: Success", {
//       userId: guestId,
//       cartItems: cart.items.length,
//       totalItems,
//       totalPrice,
//       convenienceCharge,
//       grandTotal
//     });

//     res.status(200).json({
//       items: cart.items,
//       totalItems,
//       totalPrice,
//       convenienceCharge,
//       grandTotal,
//     });
//   } catch (error) {
//     logger.error("FetchGuestCart: Failed", { error: error.message, stack: error.stack });
//     res.status(500).json({ message: "Server error" });
//   }
// };