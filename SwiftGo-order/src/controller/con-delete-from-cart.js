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
export const removeProductFromAdminCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId } = req.body;
  const { customer_id } = req.admin;
  const adminId = customer_id;

  log.request.started(reqId, req.method, req.path, { adminId, productId });

  if (!productId) {
    log.validation.failed('removeProductFromAdminCart', 'Missing productId', { 
      reqId, 
      adminId 
    });

    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({ success: false, message: "Missing productId" });
  }

  try {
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

    const initialLength = cart.items.length;
    cart.items = cart.items.filter(item => item.productId !== productId);

    if (cart.items.length === initialLength) {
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

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('removeProductFromAdminCart', duration, { reqId, adminId });

    log.info("Item removed from admin cart", {
      event: 'item_removed_admin_cart',
      reqId,
      adminId,
      branchId,
      productId,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      adminId, 
      remainingItems: cart.items.length 
    });

    res.json({ success: true, message: "Item removed from cart", cart });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to remove item from admin cart", {
      event: 'remove_admin_cart_failed',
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

export const removeProductFromEmployeeCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId } = req.body;
  const { staffId, branchId } = req.staff;

  log.request.started(reqId, req.method, req.path, { staffId, productId });

  if (!productId) {
    log.validation.failed('removeProductFromEmployeeCart', 'Missing productId', { 
      reqId, 
      staffId 
    });

    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({ success: false, message: "productId required" });
  }

  try {
    let cart = await StaffCart.findOne({ staffId, branchId });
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

    const initialLength = cart.items.length;
    cart.items = cart.items.filter(item => item.productId !== productId);

    if (cart.items.length === initialLength) {
      log.warn("Item not found in cart", { 
        event: 'item_not_in_cart',
        reqId, 
        staffId, 
        branchId, 
        productId 
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Item not found in cart" });
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('removeProductFromEmployeeCart', duration, { reqId, staffId });

    log.info("Item removed from employee cart", {
      event: 'item_removed_employee_cart',
      reqId,
      staffId,
      branchId,
      productId,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      staffId, 
      remainingItems: cart.items.length 
    });

    res.json({ success: true, message: "Item removed ✅", cart });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to remove item from employee cart", {
      event: 'remove_employee_cart_failed',
      reqId,
      staffId,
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

export const removeProductFromGuestCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId } = req.body;
  const guestId = req.guest?.guestId;

  log.request.started(reqId, req.method, req.path, { guestId, productId });

  if (!guestId) {
    log.validation.failed('removeProductFromGuestCart', 'Missing guestId', { 
      reqId 
    });

    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 401, duration);

    return res.json({ success: false, message: "Guest ID not found" });
  }

  if (!productId) {
    log.validation.failed('removeProductFromGuestCart', 'Missing productId', { 
      reqId, 
      guestId 
    });

    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);

    return res.json({ success: false, message: "productId required" });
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

      return res.json({ success: false, message: "Cart not found" });
    }

    const initialLength = cart.items.length;
    cart.items = cart.items.filter(item => item.productId !== productId);

    if (cart.items.length === initialLength) {
      log.warn("Item not found in cart", { 
        event: 'item_not_in_cart',
        reqId, 
        guestId, 
        productId 
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.json({ success: false, message: "Item not found in cart" });
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('removeProductFromGuestCart', duration, { reqId, guestId });

    log.info("Item removed from guest cart", {
      event: 'item_removed_guest_cart',
      reqId,
      guestId,
      productId,
      totalItems: cart.items.length
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      guestId, 
      remainingItems: cart.items.length 
    });

    res.json({ success: true, message: "Item removed ✅", cart });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to remove item from guest cart", {
      event: 'remove_guest_cart_failed',
      reqId,
      guestId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.json({ success: false, message: "Server error" });
  }
};







export const removeProductFromTableCart = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId, tableId } = req.body;

  log.request.started(reqId, req.method, req.path, { tableId, productId });

  if (!productId || !tableId) {
    log.validation.failed('removeProductFromTableCart', 'Missing productId or tableId', { reqId, tableId });
    const duration = Date.now() - startTime;
    log.request.completed(reqId, req.method, req.path, 400, duration);
    return res.json({ success: false, message: "Missing productId or tableId" });
  }

  try {
    const cart = await TableCart.findOne({ tableId });
    if (!cart) {
      log.warn("Cart not found", { event: 'cart_not_found', reqId, tableId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);
      return res.json({ success: false, message: "Cart not found" });
    }

    const initialLength = cart.items.length;
    cart.items = cart.items.filter((item) => item.productId !== productId);

    if (cart.items.length === initialLength) {
      log.warn("Item not found in cart", { event: 'item_not_in_cart', reqId, tableId, productId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);
      return res.json({ success: false, message: "Item not found in cart" });
    }

    await cart.save();

    const duration = Date.now() - startTime;
    log.performance('removeProductFromTableCart', duration, { reqId, tableId });
    log.info("Item removed from table cart", {
      event: 'item_removed_table_cart',
      reqId,
      tableId,
      productId,
      remainingItems: cart.items.length
    });
    log.request.completed(reqId, req.method, req.path, 200, duration, {
      tableId,
      remainingItems: cart.items.length
    });

    res.json({ success: true, message: "Item removed from cart" });

  } catch (err) {
    const duration = Date.now() - startTime;
    log.error("Failed to remove item from table cart", {
      event: 'remove_table_cart_failed',
      reqId,
      tableId,
      error: err.message,
      stack: err.stack
    });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: err.message });
    res.json({ success: false, message: "Server error" });
  }
};


// import pool from "../data-source.js";
// import AdminCart from "../models/mod-admincart.js";
// import Order from "../models/mod-orders.js";
// import StaffCart from "../models/mod-staffCart.js";
// import logger from "../utility/winston-log-order.js";
// import crypto from "crypto";
// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //                 A D M I N
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */
// export const removeProductFromAdminCart = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { productId } = req.body;
//   const { customer_id } = req.admin; // JWT se
//   const adminId = customer_id;

//   if (!productId) {
//     logger.warn("removeProductFromAdminCart: Validation failed", { reqId, adminId });
//     return res.json({ success: false, message: "Missing productId" });
//   }

//   try {
//     const userResult = await pool.query(
//       `SELECT current_branch_id FROM users WHERE customer_id = $1`,
//       [adminId]
//     );

//     if (userResult.rowCount === 0) {
//       logger.warn("removeProductFromAdminCart: Not found", { reqId, adminId });
//       return res.json({ success: false, message: "Admin not found" });
//     }

//     const branchId = userResult.rows[0].current_branch_id;

//     const cart = await AdminCart.findOne({ adminId, branchId });
//     if (!cart) {
//       logger.warn("removeProductFromAdminCart: Not found", { reqId, adminId, branchId });
//       return res.json({ success: false, message: "Cart not found" });
//     }

//     const initialLength = cart.items.length;
//     cart.items = cart.items.filter(item => item.productId !== productId);

//     if (cart.items.length === initialLength) {
//       logger.warn("removeProductFromAdminCart: Not found", { reqId, adminId, branchId, productId });
//       return res.json({ success: false, message: "Item not found in cart" });
//     }

//     await cart.save();
//     logger.info("removeProductFromAdminCart: Success", {
//       reqId,
//       adminId,
//       branchId,
//       productId,
//       totalItems: cart.items.length
//     });
//     res.json({ success: true, message: "Item removed from cart", cart });

//   } catch (err) {
//     logger.error("removeProductFromAdminCart: Failed", {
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

// export const removeProductFromEmployeeCart = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { productId } = req.body;
//   const { staffId, branchId } = req.staff;

//   if (!productId) {
//     logger.warn("removeProductFromEmployeeCart: Validation failed", { reqId, staffId });
//     return res.json({ success: false, message: "productId required" });
//   }

//   try {
//     let cart = await StaffCart.findOne({ staffId, branchId });
//     if (!cart) {
//       logger.warn("removeProductFromEmployeeCart: Not found", { reqId, staffId, branchId });
//       return res.json({ success: false, message: "Cart not found" });
//     }

//     const initialLength = cart.items.length;
//     cart.items = cart.items.filter(item => item.productId !== productId);

//     if (cart.items.length === initialLength) {
//       logger.warn("removeProductFromEmployeeCart: Not found", { reqId, staffId, branchId, productId });
//       return res.json({ success: false, message: "Item not found in cart" });
//     }

//     await cart.save();
//     logger.info("removeProductFromEmployeeCart: Success", {
//       reqId,
//       staffId,
//       branchId,
//       productId,
//       totalItems: cart.items.length
//     });
//     res.json({ success: true, message: "Item removed ✅", cart });

//   } catch (err) {
//     logger.error("removeProductFromEmployeeCart: Failed", {
//       reqId,
//       staffId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.json({ success: false, message: "Server error" });
//   }
// };