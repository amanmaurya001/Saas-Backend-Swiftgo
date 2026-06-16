import pool from "../data-source.js";
import AdminCart from "../models/mod-admincart.js";
import Order from "../models/mod-orders.js";
import TableCart from "../models/mod-tablecart.js";
import StaffCart from "../models/mod-staffCart.js";
import GuestCart from "../models/mod-guestCart.js";
import { log } from "../utility/winston-log-order.js";
import crypto from "crypto";

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 A D M I N
//
//
//////////////////////////////////////////////////////////////////////////////////////// */

export const updateAdminCartQuantity = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId, action } = req.body;
  const { customer_id } = req.admin;
  const adminId = customer_id;

  log.request.started(reqId, req.method, req.path, { adminId, productId, action });

  if (!productId || !action) {
    log.validation.failed('updateAdminCartQuantity', 'Missing productId or action', { 
      reqId, 
      adminId 
    });
    
    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({ success: false, message: "Missing productId or action" });
  }

  try {
    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [adminId]
    );

    if (userResult.rowCount === 0) {
      log.warn("Admin not found", {
        event: 'admin_not_found',
        reqId,
        adminId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Admin not found" });
    }

    const branchId = userResult.rows[0].current_branch_id;

    const cart = await AdminCart.findOne({ adminId, branchId });
    if (!cart) {
      log.warn("Cart not found", {
        event: 'cart_not_found',
        reqId,
        adminId,
        branchId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Cart not found" });
    }

    const item = cart.items.find(i => i.productId === productId);
    if (!item) {
      log.warn("Item not found in cart", {
        event: 'item_not_in_cart',
        reqId,
        adminId,
        branchId,
        productId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Item not found in cart" });
    }

    const oldQty = item.qty;

    if (action === "increment") {
      item.qty += 1;
    } else if (action === "decrement" && item.qty > 1) {
      item.qty -= 1;
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('updateAdminCartQuantity', duration, { reqId, adminId });

    log.info("Admin cart quantity updated", {
      event: 'cart_qty_updated',
      reqId,
      adminId,
      branchId,
      productId,
      action,
      oldQty,
      newQty: item.qty
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      adminId, 
      qty: item.qty 
    });

    res.json({ success: true, qty: item.qty });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to update admin cart quantity", {
      event: 'update_cart_qty_failed',
      reqId,
      adminId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.json({ success: false, message: "Server error" });
  }
};



/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 S T A F F
//
//
//////////////////////////////////////////////////////////////////////////////////////// */
export const updateEmployeeCartQuantity = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId, action } = req.body;
  const { staffId, branchId } = req.staff;

  log.request.started(reqId, req.method, req.path, { staffId, productId, action });

  if (!productId || !action) {
    log.validation.failed('updateEmployeeCartQuantity', 'Missing productId or action', { 
      reqId, 
      staffId, 
      branchId 
    });
    
    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({ success: false, message: "productId & action required" });
  }

  try {
    const cart = await StaffCart.findOne({ staffId, branchId });
    if (!cart) {
      log.warn("Cart not found", {
        event: 'cart_not_found',
        reqId,
        staffId,
        branchId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Cart not found" });
    }

    const item = cart.items.find(i => i.productId === productId);
    if (!item) {
      log.warn("Item not found in cart", {
        event: 'item_not_in_cart',
        reqId,
        staffId,
        branchId,
        productId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Item not found" });
    }

    const oldQty = item.qty;

    if (action === "increment") {
      item.qty += 1;
    } else if (action === "decrement" && item.qty > 1) {
      item.qty -= 1;
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('updateEmployeeCartQuantity', duration, { reqId, staffId });

    log.info("Employee cart quantity updated", {
      event: 'cart_qty_updated',
      reqId,
      staffId,
      branchId,
      productId,
      action,
      oldQty,
      newQty: item.qty
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      staffId, 
      qty: item.qty 
    });

    res.json({ success: true, qty: item.qty });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to update employee cart quantity", {
      event: 'update_cart_qty_failed',
      reqId,
      staffId,
      branchId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.json({ success: false, message: "Server error" });
  }
};

/*///////////////////////////////////////////////////////////////////////////////////////
//                                                                                    
//                                                                                
//                 G U E S T
//
//
//////////////////////////////////////////////////////////////////////////////////////// */

export const updateGuestCartQuantity = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId, action } = req.body;
  const guestId = req.guest?.guestId;

  log.request.started(reqId, req.method, req.path, { guestId, productId, action });

  if (!guestId) {
    log.validation.failed('updateGuestCartQuantity', 'Guest ID not found', { reqId });
    
    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({
      success: false,
      message: "Guest ID not found",
    });
  }

  if (!productId) {
    log.validation.failed('updateGuestCartQuantity', 'Missing productId', { 
      reqId, 
      guestId 
    });
    
    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({
      success: false,
      message: "Missing productId",
    });
  }

  try {
    const cart = await GuestCart.findOne({ guestId });
    if (!cart) {
      log.warn("Cart not found", {
        event: 'cart_not_found',
        reqId,
        guestId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({
        success: false,
        message: "Cart not found",
      });
    }

    const item = cart.items.find(i => i.productId === productId);
    if (!item) {
      log.warn("Item not found in cart", {
        event: 'item_not_in_cart',
        reqId,
        guestId,
        productId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({
        success: false,
        message: "Item not found in cart",
      });
    }

    const oldQty = item.qty;

    if (action === "increment") {
      item.qty += 1;
    } else if (action === "decrement" && item.qty > 1) {
      item.qty -= 1;
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('updateGuestCartQuantity', duration, { reqId, guestId });

    log.info("Guest cart quantity updated", {
      event: 'cart_qty_updated',
      reqId,
      guestId,
      productId,
      action,
      oldQty,
      newQty: item.qty
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      guestId, 
      qty: item.qty 
    });

    res.json({
      success: true,
      qty: item.qty,
    });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to update guest cart quantity", {
      event: 'update_cart_qty_failed',
      reqId,
      guestId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.json({
      success: false,
      message: "Server error",
    });
  }
};



export const updateTableCartQuantity = async (req, res) => {
  try {
    const { productId, action, tableId } = req.body;

    if (!productId || !action || !tableId) {
      return res.json({ success: false, message: "Missing productId, action or tableId" });
    }

    const cart = await TableCart.findOne({ tableId });
    if (!cart) return res.json({ success: false, message: "Cart not found" });

    const item = cart.items.find((i) => i.productId === productId);
    if (!item) return res.json({ success: false, message: "Item not found in cart" });

    if (action === "increment") {
      item.qty += 1;
    } else if (action === "decrement" && item.qty > 1) {
      item.qty -= 1;
    }

    await cart.save();

    res.json({ success: true, qty: item.qty });

  } catch (err) {
    res.json({ success: false, message: "Server error", error: err.message });
  }
};
// import pool from "../data-source.js";
// import AdminCart from "../models/mod-admincart.js";
// import Order from "../models/mod-orders.js";
// import StaffCart from "../models/mod-staffCart.js";
// import GuestCart from "../models/mod-guestCart.js";
// import logger from "../utility/winston-log-order.js";
// import crypto from "crypto";

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 A D M I N
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const updateAdminCartQuantity = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { productId, action } = req.body;
//   const { customer_id } = req.admin; // JWT se
//   const adminId = customer_id;

//   if (!productId || !action) {
//     logger.warn("updateAdminCartQuantity: Validation failed", { reqId, adminId });
//     return res.json({ success: false, message: "Missing productId or action" });
//   }

//   try {
//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       logger.warn("updateAdminCartQuantity: Not found", { reqId, adminId });
//       return res.json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;

//     const cart = await AdminCart.findOne({ adminId, branchId });
//     if (!cart) {
//       logger.warn("updateAdminCartQuantity: Not found", { reqId, adminId, branchId });
//       return res.json({ success: false, message: "Cart not found" });
//     }

//     const item = cart.items.find(i => i.productId === productId);
//     if (!item) {
//       logger.warn("updateAdminCartQuantity: Not found", { reqId, adminId, branchId, productId });
//       return res.json({ success: false, message: "Item not found in cart" });
//     }

//     if (action === "increment") {
//       item.qty += 1;
//     } else if (action === "decrement" && item.qty > 1) {
//       item.qty -= 1;
//     }

//     await cart.save();

//     logger.info("updateAdminCartQuantity: Success", {
//       reqId,
//       adminId,
//       branchId,
//       productId,
//       qty: item.qty
//     });

//     res.json({ success: true, qty: item.qty });

//   } catch (err) {
//     logger.error("updateAdminCartQuantity: Failed", {
//       reqId,
//       adminId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.json({ success: false, message: "Server error" });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 S T A F F
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */
// export const updateEmployeeCartQuantity = async (req, res) => {
//   const { productId, action } = req.body;
//   const { staffId, branchId } = req.staff; // ✅ From middleware

//   if (!productId || !action) {
//     logger.warn("updateEmployeeCartQuantity: Validation failed", { staffId, branchId });
//     return res.json({ success: false, message: "productId & action required" });
//   }

//   try {
//     const cart = await StaffCart.findOne({ staffId, branchId });
//     if (!cart) {
//       logger.warn("updateEmployeeCartQuantity: Not found", { staffId, branchId });
//       return res.json({ success: false, message: "Cart not found" });
//     }

//     const item = cart.items.find(i => i.productId === productId);
//     if (!item) {
//       logger.warn("updateEmployeeCartQuantity: Not found", { staffId, branchId, productId });
//       return res.json({ success: false, message: "Item not found" });
//     }

//     if (action === "increment") {
//       item.qty += 1;
//     } else if (action === "decrement" && item.qty > 1) {
//       item.qty -= 1;
//     }

//     await cart.save();

//     logger.info("updateEmployeeCartQuantity: Success", {
//       staffId,
//       branchId,
//       productId,
//       qty: item.qty
//     });

//     res.json({ success: true, qty: item.qty });

//   } catch (err) {
//     logger.error("updateEmployeeCartQuantity: Failed", {
//       staffId,
//       branchId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.json({ success: false, message: "Server error" });
//   }
// };

// export const updateGuestCartQuantity = async (req, res) => {
//   const { productId, action } = req.body;
//   const guestId = req.guest?.guestId; // ✅ NEW middleware se aayega

//   if (!guestId) {
//     logger.warn("updateGuestCartQuantity: Validation failed");
//     return res.json({
//       success: false,
//       message: "Guest ID not found",
//     });
//   }

//   if (!productId) {
//     logger.warn("updateGuestCartQuantity: Validation failed", { guestId });
//     return res.json({
//       success: false,
//       message: "Missing productId",
//     });
//   }

//   try {
//     const cart = await GuestCart.findOne({ guestId });
//     if (!cart) {
//       logger.warn("updateGuestCartQuantity: Not found", { guestId });
//       return res.json({
//         success: false,
//         message: "Cart not found",
//       });
//     }

//     const item = cart.items.find(i => i.productId === productId);
//     if (!item) {
//       logger.warn("updateGuestCartQuantity: Not found", { guestId, productId });
//       return res.json({
//         success: false,
//         message: "Item not found in cart",
//       });
//     }

//     if (action === "increment") {
//       item.qty += 1;
//     } else if (action === "decrement" && item.qty > 1) {
//       item.qty -= 1;
//     }

//     await cart.save();

//     logger.info("updateGuestCartQuantity: Success", {
//       guestId,
//       productId,
//       qty: item.qty
//     });

//     res.json({
//       success: true,
//       qty: item.qty,
//     });

//   } catch (err) {
//     logger.error("updateGuestCartQuantity: Failed", {
//       guestId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };
