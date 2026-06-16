//with cashing + logger

import pool from "../data-source.js";
import AdminCart from "../models/mod-admincart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import TableCart from "../models/mod-tablecart.js";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { log } from "../utility/winston-log-order.js";
import { getCache, setCache, CacheKeys } from "../conf/redis-caching.js";
import { redisPub } from "../conf/redis-pub.js";

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 A D M I N   -   A D D   T O   C A R T
//
//
//////////////////////////////////////////////////////////////////////////////////////// */

export const addItemToAdminCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { variantId, qty, note } = req.body;
    const { customer_id } = req.admin;
    const adminId = customer_id;

    log.request.started(reqId, req.method, req.path, { adminId, variantId });

    if (!variantId || !qty || qty <= 0) {
      log.validation.failed('addItemToAdminCart', 'Invalid variantId or qty', { 
        reqId, 
        adminId, 
        variantId, 
        qty 
      });
      return res.status(400).json({ success: false, message: "Invalid input" });
    }

    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [adminId]
    );

    if (userResult.rowCount === 0) {
      log.warn("Admin not found in database", { 
        event: 'admin_not_found',
        reqId, 
        adminId 
      });
      return res.status(404).json({ success: false, message: "Admin not found" });
    }

    const branchId = userResult.rows[0].current_branch_id;

    const cacheKey = CacheKeys.variantDetails(variantId);
    let variant = await getCache(cacheKey);

    if (variant) {
      log.debug("Variant cache hit", { 
        event: 'variant_cache_hit',
        reqId, 
        adminId, 
        variantId 
      });
    } else {
      const { rows } = await pool.query(
        `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
         FROM product_variants pv
         INNER JOIN products p ON pv.product_id = p.product_id
         WHERE pv.variant_id = $1`,
        [variantId]
      );

      if (!rows.length) {
        log.warn("Variant not found in database", { 
          event: 'variant_not_found',
          reqId, 
          adminId, 
          variantId 
        });
        return res.status(404).json({ success: false, message: "Variant not found" });
      }

      variant = rows[0];
      await setCache(cacheKey, variant);
      
      log.debug("Variant cached", { 
        event: 'variant_cached',
        reqId, 
        adminId, 
        variantId 
      });
    }

    const itemName = `${variant.product_name} - ${variant.variant_name}`;

    let cart = await AdminCart.findOne({ branchId, adminId });
    if (!cart) cart = new AdminCart({ branchId, adminId, items: [] });

    const existingItem = cart.items.find(item => item.productId === variantId);

    if (existingItem) {
      existingItem.qty += qty;
      existingItem.price = variant.price;
      existingItem.note = note || existingItem.note;
    } else {
      cart.items.push({
        productId: variantId,
        name: itemName,
        variantName: variant.variant_name,
        qty,
        price: variant.price,
        note,
        image: variant.image || "",
      });
    }

    cart.lastModifiedBy = adminId;
    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('addItemToAdminCart', duration, { reqId, adminId });

    log.info("Item added to admin cart", {
      event: 'item_added_admin_cart',
      reqId,
      adminId,
      branchId,
      variantId,
      qty,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      adminId, 
      cartItems: cart.items.length 
    });

    return res.status(200).json({ success: true, message: "Item added to cart", cart });

  } catch (err) {
    const duration = Date.now() - startTime;
    
    log.error("Failed to add item to admin cart", {
      event: 'add_admin_cart_failed',
      reqId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    return res.status(500).json({ success: false, message: "Server error" });
  }
};



/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 S T A F F   -   A D D   T O   C A R T
//
//
//////////////////////////////////////////////////////////////////////////////////////// */


export const addItemToEmployeeCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { variantId, qty, note } = req.body;
    const { staffId, branchId } = req.staff;

    log.request.started(reqId, req.method, req.path, { staffId, variantId });

    if (!variantId || !qty || qty <= 0) {
      log.validation.failed('addItemToEmployeeCart', 'Invalid variantId or qty', { 
        reqId, 
        staffId, 
        variantId, 
        qty 
      });
      return res.status(400).json({
        success: false,
        message: "variantId & valid qty required",
      });
    }

    const cacheKey = CacheKeys.variantDetails(variantId);
    let variant = await getCache(cacheKey);

    if (variant) {
      log.debug("Variant cache hit", { 
        event: 'variant_cache_hit',
        reqId, 
        staffId, 
        variantId 
      });
    } else {
      const { rows } = await pool.query(
        `SELECT pv.variant_id, pv.variant_name, pv.price,
                p.product_name, p.image
         FROM product_variants pv
         INNER JOIN products p ON pv.product_id = p.product_id
         WHERE pv.variant_id = $1`,
        [variantId]
      );

      if (!rows.length) {
        log.warn("Variant not found in database", { 
          event: 'variant_not_found',
          reqId, 
          staffId, 
          variantId 
        });
        return res.status(404).json({
          success: false,
          message: "Variant not found",
        });
      }

      variant = rows[0];
      await setCache(cacheKey, variant);
      
      log.debug("Variant cached", { 
        event: 'variant_cached',
        reqId, 
        staffId, 
        variantId 
      });
    }

    const itemName = `${variant.product_name} - ${variant.variant_name}`;

    let cart = await StaffCart.findOne({ staffId, branchId });
    if (!cart) cart = new StaffCart({ staffId, branchId, items: [] });

    const existingItem = cart.items.find(
      (item) => item.productId === variantId
    );

    if (existingItem) {
      existingItem.qty += qty;
      existingItem.price = variant.price;
      if (note) existingItem.note = note;
    } else {
      cart.items.push({
        productId: variantId,
        name: itemName,
        qty,
        price: variant.price,
        note: note || "",
        image: variant.image || "",
      });
    }

    cart.lastModifiedBy = staffId;
    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('addItemToEmployeeCart', duration, { reqId, staffId });

    log.info("Item added to employee cart", {
      event: 'item_added_employee_cart',
      reqId,
      staffId,
      branchId,
      variantId,
      qty,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      staffId, 
      cartItems: cart.items.length 
    });

    return res.status(200).json({
      success: true,
      message: "Item added to cart ✅",
      cart,
    });

  } catch (err) {
    const duration = Date.now() - startTime;
    
    log.error("Failed to add item to employee cart", {
      event: 'add_employee_cart_failed',
      reqId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//           G U E S T   -   A D D   T O   C A R T
//
//
//////////////////////////////////////////////////////////////////////////////////////// */

export const addItemToGuestCartsss = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { variantId, qty, note, branchId, qrCode } = req.body;

    log.request.started(reqId, req.method, req.path, { branchId, variantId });

    if (!branchId || !variantId || !qty || qty <= 0) {
      log.validation.failed('addItemToGuestCart', 'Invalid input parameters', { 
        reqId, 
        branchId, 
        variantId, 
        qty 
      });
      return res.status(400).json({ success: false, message: "Invalid input" });
    }

    if (!qrCode) {
      log.validation.failed('addItemToGuestCart', 'QR code missing', { 
        reqId, 
        branchId 
      });
      return res.status(400).json({ success: false, message: "QR Code required" });
    }

    const qrData = await pool.query(
      "SELECT branch_id, business_id FROM qr_codes WHERE qr_code = $1",
      [qrCode]
    );

    if (qrData.rows.length === 0) {
      log.warn("Invalid QR code", { 
        event: 'invalid_qr_code',
        reqId, 
        branchId 
      });
      return res.status(404).json({ success: false, message: "Invalid QR code" });
    }

    const qrRow = qrData.rows[0];

    if (qrRow.branch_id) {
      if (qrRow.branch_id !== branchId) {
        log.warn("QR code branch mismatch", {
          event: 'qr_branch_mismatch',
          reqId,
          requestedBranch: branchId,
          qrBranch: qrRow.branch_id
        });
        return res.status(403).json({
          success: false,
          message: "QR tied to a different branch",
          correctBranchId: qrRow.branch_id,
        });
      }
    } else if (qrRow.business_id) {
      const branchCheck = await pool.query(
        "SELECT branch_id FROM branches WHERE branch_id = $1 AND business_id = $2",
        [branchId, qrRow.business_id]
      );

      if (branchCheck.rows.length === 0) {
        log.warn("Branch does not belong to business", {
          event: 'branch_business_mismatch',
          reqId,
          branchId,
          businessId: qrRow.business_id
        });
        return res.status(403).json({
          success: false,
          message: "Selected branch does not belong to this business",
        });
      }
    } else {
      log.error("QR code not linked to branch or business", { 
        event: 'qr_invalid_config',
        reqId 
      });
      return res.status(400).json({
        success: false,
        message: "QR linked neither to branch nor business",
      });
    }

    let guestCartToken = req.cookies?.guestCartToken;
    let guestCartId;

    if (guestCartToken) {
      try {
        const decoded = jwt.verify(guestCartToken, process.env.JWT_SECRET);
        guestCartId = decoded.guestId;
      } catch (err) {
        log.warn("Invalid guest cart token", { 
          event: 'invalid_guest_token',
          reqId 
        });
      }
    }

    if (!guestCartId) {
      guestCartId = crypto.randomBytes(16).toString("hex");

      const token = jwt.sign(
        { guestId: guestCartId },
        process.env.JWT_SECRET,
        { expiresIn: "3d" }
      );

      res.cookie("guestCartToken", token, {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 3 * 24 * 60 * 60 * 1000,
      });

      log.info("New guest cart created", { 
        event: 'guest_cart_created',
        reqId, 
        guestCartId 
      });
    }

    const cacheKey = CacheKeys.variantDetails(variantId);
    let variant = await getCache(cacheKey);

    if (variant) {
      log.debug("Variant cache hit", { 
        event: 'variant_cache_hit',
        reqId, 
        guestCartId, 
        variantId 
      });
    } else {
      const { rows } = await pool.query(
        `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
         FROM product_variants pv
         INNER JOIN products p ON pv.product_id = p.product_id
         WHERE pv.variant_id = $1`,
        [variantId]
      );

      if (!rows.length) {
        log.warn("Variant not found in database", { 
          event: 'variant_not_found',
          reqId, 
          guestCartId, 
          variantId 
        });
        return res.status(404).json({ success: false, message: "Variant not found" });
      }

      variant = rows[0];
      await setCache(cacheKey, variant);
      
      log.debug("Variant cached", { 
        event: 'variant_cached',
        reqId, 
        guestCartId, 
        variantId 
      });
    }

    const itemName = `${variant.product_name} - ${variant.variant_name}`;

    let existingCart = await GuestCart.findOne({ guestId: guestCartId });

    if (existingCart && existingCart.branchId !== branchId) {
      log.warn("Guest cart branch conflict", {
        event: 'guest_cart_branch_conflict',
        reqId,
        guestCartId,
        currentBranch: existingCart.branchId,
        newBranch: branchId,
        itemCount: existingCart.items.length
      });

      const currentBranch = await pool.query(
        `SELECT branch_name FROM branches WHERE branch_id = $1`,
        [existingCart.branchId]
      );
      const newBranch = await pool.query(
        `SELECT branch_name FROM branches WHERE branch_id = $1`,
        [branchId]
      );

      return res.status(409).json({
        success: false,
        needsConfirmation: true,
        message: "Cart contains items from a different outlet",
        currentBranchName: currentBranch.rows[0]?.branch_name,
        newBranchName: newBranch.rows[0]?.branch_name,
        itemCount: existingCart.items.length,
      });
    }

    let cart = await GuestCart.findOne({ branchId, guestId: guestCartId });

    if (!cart) {
      cart = new GuestCart({
        branchId,
        guestId: guestCartId,
        items: [],
        expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      });
    }

    const existingItem = cart.items.find((item) => item.productId === variantId);

    if (existingItem) {
      existingItem.qty += qty;
      existingItem.price = variant.price;
      existingItem.note = note || existingItem.note;
    } else {
      cart.items.push({
        productId: variantId,
        name: itemName,
        qty,
        price: variant.price,
        note,
        image: variant.image || "",
      });
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('addItemToGuestCart', duration, { reqId, guestCartId });

    log.info("Item added to guest cart", {
      event: 'item_added_guest_cart',
      reqId,
      guestCartId,
      branchId,
      variantId,
      qty,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      guestCartId, 
      cartItems: cart.items.length 
    });

    return res.status(200).json({
      success: true,
      message: "Item added to guest cart",
      cart,
    });

  } catch (err) {
    const duration = Date.now() - startTime;
    
    log.error("Failed to add item to guest cart", {
      event: 'add_guest_cart_failed',
      reqId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    return res.status(500).json({ success: false, message: "Server error" });
  }
};




// export const addItemToTableCart = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note, tableId } = req.body;
//     const { customer_id } = req.admin;
//     const adminId = customer_id;

//     log.request.started(reqId, req.method, req.path, { adminId, variantId, tableId });

//     if (!variantId || !qty || qty <= 0 || !tableId) {
//       log.validation.failed('addItemToTableCart', 'Invalid input', { reqId, adminId, variantId, qty, tableId });
//       return res.status(400).json({ success: false, message: "Invalid input" });
//     }

//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       return res.status(404).json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;

//     const cacheKey = CacheKeys.variantDetails(variantId);
//     let variant = await getCache(cacheKey);

//     if (variant) {
//       log.debug("Variant cache hit", { reqId, adminId, variantId });
//     } else {
//       const { rows } = await pool.query(
//         `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
//          FROM product_variants pv
//          INNER JOIN products p ON pv.product_id = p.product_id
//          WHERE pv.variant_id = $1`,
//         [variantId]
//       );

//       if (!rows.length) {
//         return res.status(404).json({ success: false, message: "Variant not found" });
//       }

//       variant = rows[0];
//       await setCache(cacheKey, variant);
//     }

//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     // TableCart use karo, adminId nahi tableId se find karo
//     let cart = await TableCart.findOne({ tableId });
//     // if (!cart) cart = new TableCart({ branchId, tableId, items: [] });
//     if (!cart) {
//   // table number fetch karo
//   const tableResult = await pool.query(
//     `SELECT table_no FROM qr_codes WHERE qr_code = $1`,
//     [tableId]
//   );
//   const tableNumber = tableResult.rows[0]?.table_no || null;
//   cart = new TableCart({ branchId, tableId, tableNumber, items: [] });
// }

//     const existingItem = cart.items.find(item => item.productId === variantId);

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       existingItem.note = note || existingItem.note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         qty,
//         price: variant.price,
//         note,
//         image: variant.image || "",
//       });
//     }

//     cart.lastModifiedBy = adminId;
//     await cart.save();

// // KDS Event
// try {
//   const kdsPayload = {
//     event: "kds:update",
//     type: "cart-update",
//     branchId,
//     tableId,
//     tableNumber: cart.tableNumber,
//     itemsTotalCount: cart.itemsTotalCount,
//     itemsCompletedCount: cart.itemsCompletedCount,
//     items: cart.items.map((item) => ({
//       productId: item.productId,
//       productName: item.name,
//       quantity: item.qty,
//       status: item.status,
//       customerNote: item.note || "",
//     })),
//   };
//   await redisPub.publish("KDS_EVENT", JSON.stringify(kdsPayload));
//   log.info("KDS cart event published", { reqId, tableId, tableNumber: cart.tableNumber });
// } catch (kdsErr) {
//   log.error("KDS cart event failed", { reqId, tableId, errorMessage: kdsErr.message });
// }

// // const duration = Date.now() - startTime;
//     const duration = Date.now() - startTime;
//     log.performance('addItemToTableCart', duration, { reqId, adminId });

//     log.info("Item added to table cart", {
//       event: 'item_added_table_cart',
//       reqId,
//       adminId,
//       branchId,
//       tableId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, {
//       adminId,
//       cartItems: cart.items.length
//     });

//     return res.status(200).json({ success: true, message: "Item added to table cart", cart });

//   } catch (err) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to add item to table cart", {
//       event: 'add_table_cart_failed',
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, {
//       error: err.message
//     });

//     return res.status(500).json({ success: false, message: "Server error" });
//   }
// };


export const addItemToTableCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { variantId, qty, note, tableId } = req.body;
    const { customer_id } = req.admin;
    const adminId = customer_id;

    log.request.started(reqId, req.method, req.path, { adminId, variantId, tableId });

    // 🔍 DEBUG: incoming data
    log.debug("Incoming request data", {
      reqId,
      variantId,
      qty,
      tableId,
      adminId
    });

    if (!variantId || !qty || qty <= 0 || !tableId) {
      log.validation.failed('addItemToTableCart', 'Invalid input', { reqId, adminId, variantId, qty, tableId });
      return res.status(400).json({ success: false, message: "Invalid input" });
    }

    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [adminId]
    );

    if (userResult.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Admin not found" });
    }

    const branchId = userResult.rows[0].current_branch_id;

    const cacheKey = CacheKeys.variantDetails(variantId);
    let variant = await getCache(cacheKey);

    if (variant) {
      log.debug("Variant cache hit", { reqId, adminId, variantId });
    } else {
      const { rows } = await pool.query(
        `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
         FROM product_variants pv
         INNER JOIN products p ON pv.product_id = p.product_id
         WHERE pv.variant_id = $1`,
        [variantId]
      );

      if (!rows.length) {
        return res.status(404).json({ success: false, message: "Variant not found" });
      }

      variant = rows[0];
      await setCache(cacheKey, variant);
    }

    const itemName = `${variant.product_name} - ${variant.variant_name}`;

    // ===============================
    // TABLE CART LOGIC
    // ===============================

    let cart = await TableCart.findOne({ tableId });

    if (!cart) {

      // 🔍 DEBUG: tableId before query
      log.debug("Fetching tableNumber from DB", {
        reqId,
        tableId
      });

      const tableResult = await pool.query(
        `SELECT table_no FROM qr_codes WHERE qr_code = $1`,
        [tableId]
      );

      // 🔍 DEBUG: DB result
      log.debug("QR lookup result", {
        reqId,
        tableId,
        rowCount: tableResult.rowCount,
        rows: tableResult.rows
      });

      const tableNumber = tableResult.rows[0]?.table_no || null;

      // 🔍 DEBUG: resolved tableNumber
      log.debug("Resolved tableNumber", {
        reqId,
        tableId,
        tableNumber
      });

      // ⚠️ extra warning
      if (!tableNumber) {
        log.warn("Table number is NULL after DB lookup", {
          reqId,
          tableId,
          dbRows: tableResult.rows
        });
      }

      cart = new TableCart({
        branchId,
        tableId,
        tableNumber,
        items: []
      });
    }

    const existingItem = cart.items.find(item => item.productId === variantId);

    if (existingItem) {
      existingItem.qty += qty;
      existingItem.price = variant.price;
      existingItem.note = note || existingItem.note;
    } else {
      cart.items.push({
        productId: variantId,
        name: itemName,
        qty,
        price: variant.price,
        note,
        image: variant.image || "",
      });
    }

    cart.lastModifiedBy = adminId;
    await cart.save();

    // ===============================
    // KDS EVENT
    // ===============================
    try {
      const kdsPayload = {
        event: "kds:update",
        type: "cart-update",
        branchId,
        tableId,
        tableNumber: cart.tableNumber,
        itemsTotalCount: cart.itemsTotalCount,
        itemsCompletedCount: cart.itemsCompletedCount,
        items: cart.items.map((item) => ({
          productId: item.productId,
          productName: item.name,
          quantity: item.qty,
          status: item.status,
          customerNote: item.note || "",
        })),
      };

      await redisPub.publish("KDS_EVENT", JSON.stringify(kdsPayload));

      log.info("KDS cart event published", {
        reqId,
        tableId,
        tableNumber: cart.tableNumber
      });

    } catch (kdsErr) {
      log.error("KDS cart event failed", {
        reqId,
        tableId,
        errorMessage: kdsErr.message
      });
    }

    const duration = Date.now() - startTime;

    log.performance('addItemToTableCart', duration, { reqId, adminId });

    log.info("Item added to table cart", {
      event: 'item_added_table_cart',
      reqId,
      adminId,
      branchId,
      tableId,
      variantId,
      qty,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, {
      adminId,
      cartItems: cart.items.length
    });

    return res.status(200).json({
      success: true,
      message: "Item added to table cart",
      cart
    });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to add item to table cart", {
      event: 'add_table_cart_failed',
      reqId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, {
      error: err.message
    });

    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};






























//with cashing
// import pool from "../data-source.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import crypto from "crypto";
// import jwt from "jsonwebtoken";
// import logger from "../utility/winston-log-order.js";
// import { getCache, setCache, CacheKeys } from "../conf/redis-caching.js";

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 A D M I N   -   A D D   T O   C A R T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const addItemToAdminCart = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note } = req.body;
//     const { customer_id } = req.admin;
//     const adminId = customer_id;

//     if (!variantId || !qty || qty <= 0) {
//       logger.warn("addItemToAdminCart: Validation failed", { reqId, adminId });
//       return res.status(400).json({ success: false, message: "Invalid input" });
//     }

//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       logger.warn("addItemToAdminCart: Not found", { reqId, adminId });
//       return res.status(404).json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;

//     // ✅ CACHE: Try to get variant details from cache first
//     const cacheKey = CacheKeys.variantDetails(variantId);
//     let variant = await getCache(cacheKey);

//     if (variant) {
//       logger.info("addItemToAdminCart: Cache hit for variant", { reqId, adminId, variantId });
//     } else {
//       // Cache miss - fetch from DB
//       const { rows } = await pool.query(
//         `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
//          FROM product_variants pv
//          INNER JOIN products p ON pv.product_id = p.product_id
//          WHERE pv.variant_id = $1`,
//         [variantId]
//       );

//       if (!rows.length) {
//         logger.warn("addItemToAdminCart: Not found", { reqId, adminId, variantId });
//         return res.status(404).json({ success: false, message: "Variant not found" });
//       }

//       variant = rows[0];
      
//       // Store in cache for future requests
//       await setCache(cacheKey, variant);
//       logger.info("addItemToAdminCart: Variant cached", { reqId, adminId, variantId });
//     }

//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     let cart = await AdminCart.findOne({ branchId, adminId });
//     if (!cart) cart = new AdminCart({ branchId, adminId, items: [] });

//     const existingItem = cart.items.find(item => item.productId === variantId);

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       existingItem.note = note || existingItem.note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         variantName: variant.variant_name,
//         qty,
//         price: variant.price,
//         note,
//         image: variant.image || "",
//       });
//     }

//     cart.lastModifiedBy = adminId;
//     await cart.save();

//     logger.info("addItemToAdminCart: Success", {
//       reqId,
//       adminId,
//       branchId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     return res.status(200).json({ success: true, message: "Item added to cart", cart });

//   } catch (err) {
//     logger.error("addItemToAdminCart: Failed", {
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ success: false, message: "Server error" });
//   }
// };



// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 S T A F F   -   A D D   T O   C A R T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */


// export const addItemToEmployeeCart = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note } = req.body;
//     const { staffId, branchId } = req.staff;

//     if (!variantId || !qty || qty <= 0) {
//       logger.warn("addItemToEmployeeCart: Validation failed", { reqId, staffId });
//       return res.status(400).json({
//         success: false,
//         message: "variantId & valid qty required",
//       });
//     }

//     // ✅ CACHE: Try to get variant details from cache first
//     const cacheKey = CacheKeys.variantDetails(variantId);
//     let variant = await getCache(cacheKey);

//     if (variant) {
//       logger.info("addItemToEmployeeCart: Cache hit for variant", { reqId, staffId, variantId });
//     } else {
//       // Cache miss - fetch from DB
//       const { rows } = await pool.query(
//         `SELECT pv.variant_id, pv.variant_name, pv.price,
//                 p.product_name, p.image
//          FROM product_variants pv
//          INNER JOIN products p ON pv.product_id = p.product_id
//          WHERE pv.variant_id = $1`,
//         [variantId]
//       );

//       if (!rows.length) {
//         logger.warn("addItemToEmployeeCart: Not found", { reqId, staffId, variantId });
//         return res.status(404).json({
//           success: false,
//           message: "Variant not found",
//         });
//       }

//       variant = rows[0];
      
//       // Store in cache for future requests
//       await setCache(cacheKey, variant);
//       logger.info("addItemToEmployeeCart: Variant cached", { reqId, staffId, variantId });
//     }

//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     let cart = await StaffCart.findOne({ staffId, branchId });
//     if (!cart) cart = new StaffCart({ staffId, branchId, items: [] });

//     const existingItem = cart.items.find(
//       (item) => item.productId === variantId
//     );

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       if (note) existingItem.note = note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         qty,
//         price: variant.price,
//         note: note || "",
//         image: variant.image || "",
//       });
//     }

//     cart.lastModifiedBy = staffId;
//     await cart.save();

//     logger.info("addItemToEmployeeCart: Success", {
//       reqId,
//       staffId,
//       branchId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     return res.status(200).json({
//       success: true,
//       message: "Item added to cart ✅",
//       cart,
//     });

//   } catch (err) {
//     logger.error("addItemToEmployeeCart: Failed", {
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //           G U E S T   -   A D D   T O   C A R T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const addItemToGuestCartsss = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note, branchId, qrCode } = req.body;

//     if (!branchId || !variantId || !qty || qty <= 0) {
//       logger.warn("addItemToGuestCartsss: Validation failed", { reqId, branchId });
//       return res.status(400).json({ success: false, message: "Invalid input" });
//     }

//     if (!qrCode) {
//       logger.warn("addItemToGuestCartsss: Validation failed", { reqId, branchId });
//       return res.status(400).json({ success: false, message: "QR Code required" });
//     }

//     const qrData = await pool.query(
//       "SELECT branch_id, business_id FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (qrData.rows.length === 0) {
//       logger.warn("addItemToGuestCartsss: Not found", { reqId, branchId });
//       return res.status(404).json({ success: false, message: "Invalid QR code" });
//     }

//     const qrRow = qrData.rows[0];

//     if (qrRow.branch_id) {
//       if (qrRow.branch_id !== branchId) {
//         logger.warn("addItemToGuestCartsss: Conflict", {
//           reqId,
//           requestedBranch: branchId,
//           qrBranch: qrRow.branch_id
//         });
//         return res.status(403).json({
//           success: false,
//           message: "QR tied to a different branch",
//           correctBranchId: qrRow.branch_id,
//         });
//       }
//     } else if (qrRow.business_id) {
//       const branchCheck = await pool.query(
//         "SELECT branch_id FROM branches WHERE branch_id = $1 AND business_id = $2",
//         [branchId, qrRow.business_id]
//       );

//       if (branchCheck.rows.length === 0) {
//         logger.warn("addItemToGuestCartsss: Conflict", {
//           reqId,
//           branchId,
//           businessId: qrRow.business_id
//         });
//         return res.status(403).json({
//           success: false,
//           message: "Selected branch does not belong to this business",
//         });
//       }
//     } else {
//       logger.error("addItemToGuestCartsss: Failed", { reqId });
//       return res.status(400).json({
//         success: false,
//         message: "QR linked neither to branch nor business",
//       });
//     }

//     let guestCartToken = req.cookies?.guestCartToken;
//     let guestCartId;

//     if (guestCartToken) {
//       try {
//         const decoded = jwt.verify(guestCartToken, process.env.JWT_SECRET);
//         guestCartId = decoded.guestId;
//       } catch (err) {
//         logger.warn("addItemToGuestCartsss: Conflict", { reqId });
//       }
//     }

//     if (!guestCartId) {
//       guestCartId = crypto.randomBytes(16).toString("hex");

//       const token = jwt.sign(
//         { guestId: guestCartId },
//         process.env.JWT_SECRET,
//         { expiresIn: "3d" }
//       );

//       res.cookie("guestCartToken", token, {
//         httpOnly: true,
//         secure: true,
//         sameSite: "lax",
//         maxAge: 3 * 24 * 60 * 60 * 1000,
//       });

//       logger.info("addItemToGuestCartsss: Success", { reqId, guestCartId });
//     }

//     // ✅ CACHE: Try to get variant details from cache first
//     const cacheKey = CacheKeys.variantDetails(variantId);
//     let variant = await getCache(cacheKey);

//     if (variant) {
//       logger.info("addItemToGuestCartsss: Cache hit for variant", { reqId, guestCartId, variantId });
//     } else {
//       // Cache miss - fetch from DB
//       const { rows } = await pool.query(
//         `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
//          FROM product_variants pv
//          INNER JOIN products p ON pv.product_id = p.product_id
//          WHERE pv.variant_id = $1`,
//         [variantId]
//       );

//       if (!rows.length) {
//         logger.warn("addItemToGuestCartsss: Not found", { reqId, guestCartId, variantId });
//         return res.status(404).json({ success: false, message: "Variant not found" });
//       }

//       variant = rows[0];
      
//       // Store in cache for future requests
//       await setCache(cacheKey, variant);
//       logger.info("addItemToGuestCartsss: Variant cached", { reqId, guestCartId, variantId });
//     }

//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     let existingCart = await GuestCart.findOne({ guestId: guestCartId });

//     if (existingCart && existingCart.branchId !== branchId) {
//       logger.warn("addItemToGuestCartsss: Conflict", {
//         reqId,
//         guestCartId,
//         currentBranch: existingCart.branchId,
//         newBranch: branchId,
//         itemCount: existingCart.items.length
//       });

//       const currentBranch = await pool.query(
//         `SELECT branch_name FROM branches WHERE branch_id = $1`,
//         [existingCart.branchId]
//       );
//       const newBranch = await pool.query(
//         `SELECT branch_name FROM branches WHERE branch_id = $1`,
//         [branchId]
//       );

//       return res.status(409).json({
//         success: false,
//         needsConfirmation: true,
//         message: "Cart contains items from a different outlet",
//         currentBranchName: currentBranch.rows[0]?.branch_name,
//         newBranchName: newBranch.rows[0]?.branch_name,
//         itemCount: existingCart.items.length,
//       });
//     }

//     let cart = await GuestCart.findOne({ branchId, guestId: guestCartId });

//     if (!cart) {
//       cart = new GuestCart({
//         branchId,
//         guestId: guestCartId,
//         items: [],
//         expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
//       });
//     }

//     const existingItem = cart.items.find((item) => item.productId === variantId);

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       existingItem.note = note || existingItem.note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         qty,
//         price: variant.price,
//         note,
//         image: variant.image || "",
//       });
//     }

//     await cart.save();

//     logger.info("addItemToGuestCartsss: Success", {
//       reqId,
//       guestCartId,
//       branchId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     return res.status(200).json({
//       success: true,
//       message: "Item added to guest cart",
//       cart,
//     });

//   } catch (err) {
//     logger.error("addItemToGuestCartsss: Failed", {
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ success: false, message: "Server error" });
//   }
// };


////main

// import pool from "../data-source.js";
// import AdminCart from "../models/mod-admincart.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import crypto from "crypto";
// import jwt from "jsonwebtoken";
// import logger from "../utility/winston-log-order.js";

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 A D M I N   -   A D D   T O   C A R T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const addItemToAdminCart = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note } = req.body;
//     const { customer_id } = req.admin;
//     const adminId = customer_id;

//     if (!variantId || !qty || qty <= 0) {
//       logger.warn("addItemToAdminCart: Validation failed", { reqId, adminId });
//       return res.status(400).json({ success: false, message: "Invalid input" });
//     }

//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       logger.warn("addItemToAdminCart: Not found", { reqId, adminId });
//       return res.status(404).json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;

//     const { rows } = await pool.query(
//       `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
//        FROM product_variants pv
//        INNER JOIN products p ON pv.product_id = p.product_id
//        WHERE pv.variant_id = $1`,
//       [variantId]
//     );

//     if (!rows.length) {
//       logger.warn("addItemToAdminCart: Not found", { reqId, adminId, variantId });
//       return res.status(404).json({ success: false, message: "Variant not found" });
//     }

//     const variant = rows[0];
//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     let cart = await AdminCart.findOne({ branchId, adminId });
//     if (!cart) cart = new AdminCart({ branchId, adminId, items: [] });

//     const existingItem = cart.items.find(item => item.productId === variantId);

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       existingItem.note = note || existingItem.note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         variantName: variant.variant_name,
//         qty,
//         price: variant.price,
//         note,
//         image: variant.image || "",
//       });
//     }

//     cart.lastModifiedBy = adminId;
//     await cart.save();

//     logger.info("addItemToAdminCart: Success", {
//       reqId,
//       adminId,
//       branchId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     return res.status(200).json({ success: true, message: "Item added to cart", cart });

//   } catch (err) {
//     logger.error("addItemToAdminCart: Failed", {
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ success: false, message: "Server error" });
//   }
// };



// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 S T A F F   -   A D D   T O   C A R T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */


// export const addItemToEmployeeCart = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note } = req.body;
//     const { staffId, branchId } = req.staff;

//     if (!variantId || !qty || qty <= 0) {
//       logger.warn("addItemToEmployeeCart: Validation failed", { reqId, staffId });
//       return res.status(400).json({
//         success: false,
//         message: "variantId & valid qty required",
//       });
//     }

//     const { rows } = await pool.query(
//       `SELECT pv.variant_id, pv.variant_name, pv.price,
//               p.product_name, p.image
//        FROM product_variants pv
//        INNER JOIN products p ON pv.product_id = p.product_id
//        WHERE pv.variant_id = $1`,
//       [variantId]
//     );

//     if (!rows.length) {
//       logger.warn("addItemToEmployeeCart: Not found", { reqId, staffId, variantId });
//       return res.status(404).json({
//         success: false,
//         message: "Variant not found",
//       });
//     }

//     const variant = rows[0];
//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     let cart = await StaffCart.findOne({ staffId, branchId });
//     if (!cart) cart = new StaffCart({ staffId, branchId, items: [] });

//     const existingItem = cart.items.find(
//       (item) => item.productId === variantId
//     );

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       if (note) existingItem.note = note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         qty,
//         price: variant.price,
//         note: note || "",
//         image: variant.image || "",
//       });
//     }

//     cart.lastModifiedBy = staffId;
//     await cart.save();

//     logger.info("addItemToEmployeeCart: Success", {
//       reqId,
//       staffId,
//       branchId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     return res.status(200).json({
//       success: true,
//       message: "Item added to cart ✅",
//       cart,
//     });

//   } catch (err) {
//     logger.error("addItemToEmployeeCart: Failed", {
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //           G U E S T   -   A D D   T O   C A R T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const addItemToGuestCartsss = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { variantId, qty, note, branchId, qrCode } = req.body;

//     if (!branchId || !variantId || !qty || qty <= 0) {
//       logger.warn("addItemToGuestCartsss: Validation failed", { reqId, branchId });
//       return res.status(400).json({ success: false, message: "Invalid input" });
//     }

//     if (!qrCode) {
//       logger.warn("addItemToGuestCartsss: Validation failed", { reqId, branchId });
//       return res.status(400).json({ success: false, message: "QR Code required" });
//     }

//     const qrData = await pool.query(
//       "SELECT branch_id, business_id FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (qrData.rows.length === 0) {
//       logger.warn("addItemToGuestCartsss: Not found", { reqId, branchId });
//       return res.status(404).json({ success: false, message: "Invalid QR code" });
//     }

//     const qrRow = qrData.rows[0];

//     if (qrRow.branch_id) {
//       if (qrRow.branch_id !== branchId) {
//         logger.warn("addItemToGuestCartsss: Conflict", {
//           reqId,
//           requestedBranch: branchId,
//           qrBranch: qrRow.branch_id
//         });
//         return res.status(403).json({
//           success: false,
//           message: "QR tied to a different branch",
//           correctBranchId: qrRow.branch_id,
//         });
//       }
//     } else if (qrRow.business_id) {
//       const branchCheck = await pool.query(
//         "SELECT branch_id FROM branches WHERE branch_id = $1 AND business_id = $2",
//         [branchId, qrRow.business_id]
//       );

//       if (branchCheck.rows.length === 0) {
//         logger.warn("addItemToGuestCartsss: Conflict", {
//           reqId,
//           branchId,
//           businessId: qrRow.business_id
//         });
//         return res.status(403).json({
//           success: false,
//           message: "Selected branch does not belong to this business",
//         });
//       }
//     } else {
//       logger.error("addItemToGuestCartsss: Failed", { reqId });
//       return res.status(400).json({
//         success: false,
//         message: "QR linked neither to branch nor business",
//       });
//     }

//     let guestCartToken = req.cookies?.guestCartToken;
//     let guestCartId;

//     if (guestCartToken) {
//       try {
//         const decoded = jwt.verify(guestCartToken, process.env.JWT_SECRET);
//         guestCartId = decoded.guestId;
//       } catch (err) {
//         logger.warn("addItemToGuestCartsss: Conflict", { reqId });
//       }
//     }

//     if (!guestCartId) {
//       guestCartId = crypto.randomBytes(16).toString("hex");

//       const token = jwt.sign(
//         { guestId: guestCartId },
//         process.env.JWT_SECRET,
//         { expiresIn: "3d" }
//       );

//       res.cookie("guestCartToken", token, {
//         httpOnly: true,
//         secure: true,
//         sameSite: "lax",
//         maxAge: 3 * 24 * 60 * 60 * 1000,
//       });

//       logger.info("addItemToGuestCartsss: Success", { reqId, guestCartId });
//     }

//     const { rows } = await pool.query(
//       `SELECT pv.product_id, pv.variant_name, pv.price, p.product_name, p.image
//        FROM product_variants pv
//        INNER JOIN products p ON pv.product_id = p.product_id
//        WHERE pv.variant_id = $1`,
//       [variantId]
//     );

//     if (!rows.length) {
//       logger.warn("addItemToGuestCartsss: Not found", { reqId, guestCartId, variantId });
//       return res.status(404).json({ success: false, message: "Variant not found" });
//     }

//     const variant = rows[0];
//     const itemName = `${variant.product_name} - ${variant.variant_name}`;

//     let existingCart = await GuestCart.findOne({ guestId: guestCartId });

//     if (existingCart && existingCart.branchId !== branchId) {
//       logger.warn("addItemToGuestCartsss: Conflict", {
//         reqId,
//         guestCartId,
//         currentBranch: existingCart.branchId,
//         newBranch: branchId,
//         itemCount: existingCart.items.length
//       });

//       const currentBranch = await pool.query(
//         `SELECT branch_name FROM branches WHERE branch_id = $1`,
//         [existingCart.branchId]
//       );
//       const newBranch = await pool.query(
//         `SELECT branch_name FROM branches WHERE branch_id = $1`,
//         [branchId]
//       );

//       return res.status(409).json({
//         success: false,
//         needsConfirmation: true,
//         message: "Cart contains items from a different outlet",
//         currentBranchName: currentBranch.rows[0]?.branch_name,
//         newBranchName: newBranch.rows[0]?.branch_name,
//         itemCount: existingCart.items.length,
//       });
//     }

//     let cart = await GuestCart.findOne({ branchId, guestId: guestCartId });

//     if (!cart) {
//       cart = new GuestCart({
//         branchId,
//         guestId: guestCartId,
//         items: [],
//         expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
//       });
//     }

//     const existingItem = cart.items.find((item) => item.productId === variantId);

//     if (existingItem) {
//       existingItem.qty += qty;
//       existingItem.price = variant.price;
//       existingItem.note = note || existingItem.note;
//     } else {
//       cart.items.push({
//         productId: variantId,
//         name: itemName,
//         qty,
//         price: variant.price,
//         note,
//         image: variant.image || "",
//       });
//     }

//     await cart.save();

//     logger.info("addItemToGuestCartsss: Success", {
//       reqId,
//       guestCartId,
//       branchId,
//       variantId,
//       qty,
//       totalItems: cart.items.length
//     });

//     return res.status(200).json({
//       success: true,
//       message: "Item added to guest cart",
//       cart,
//     });

//   } catch (err) {
//     logger.error("addItemToGuestCartsss: Failed", {
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ success: false, message: "Server error" });
//   }
// };