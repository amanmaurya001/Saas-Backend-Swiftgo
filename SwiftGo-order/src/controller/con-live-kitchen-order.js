import Order from "../models/mod-orders.js";
import redis from "../conf/redis-caching.js";
import { log } from "../utility/winston-log-order.js";
import TableCart from "../models/mod-tablecart.js";
import { addOrderCompletionJob } from '../queue/Order-completion.js';
import crypto from "crypto";
function decryptField(value) {
  if (!value) return null;
  try {
    const algorithm = "aes-256-cbc";
    const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, "hex");
    const iv  = Buffer.from(process.env.PHONE_ENCRYPTION_IV, "hex");
    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    let decrypted = decipher.update(value, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch {
    return null;
  }
}

// export const getPendingOrders = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { branchId } = req.params;

//     log.request.started(reqId, req.method, req.path, { branchId });

//     if (!branchId) {
//       log.validation.failed('getPendingOrders', 'Branch ID missing', { reqId });
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);
//       return res.status(400).json({ success: false, message: "Branch ID is required" });
//     }

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       orderStatus: "pending"
//     })
//       .select("-__v")
//       .sort({ createdAt: 1 })
//       .lean();

//     // Decrypt sensitive fields
//     orders.forEach(order => {
//       if (order.orderServeType === "delivery" && order.deliveryDetails) {
//         order.deliveryDetails.customerName    = decryptField(order.deliveryDetails.customerName);
//         order.deliveryDetails.deliveryAddress = decryptField(order.deliveryDetails.deliveryAddress);
//         order.deliveryDetails.landmark        = decryptField(order.deliveryDetails.landmark);
//       }
//       if (order.customerPhone) {
//         order.customerPhone = decryptField(order.customerPhone);
//       }
//     });

//     const duration = Date.now() - startTime;
//     log.performance('getPendingOrders', duration, { reqId, branchId });
//     log.info("Pending orders fetched", { event: 'pending_orders_fetched', reqId, branchId, count: orders.length });
//     log.request.completed(reqId, req.method, req.path, 200, duration, { branchId, orderCount: orders.length });

//     return res.status(200).json({ success: true, count: orders.length, data: orders });

//   } catch (error) {
//     const duration = Date.now() - startTime;
//     log.error("Failed to fetch pending orders", {
//       event: 'get_pending_orders_failed', reqId,
//       branchId: req.params.branchId, error: error.message, stack: error.stack
//     });
//     log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
//     return res.status(500).json({ success: false, message: "Failed to fetch pending orders", error: error.message });
//   }
// };



export const getPendingOrders = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { branchId } = req.params;

    log.request.started(reqId, req.method, req.path, { branchId });

    if (!branchId) {
      log.validation.failed('getPendingOrders', 'Branch ID missing', { reqId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "Branch ID is required" });
    }

    const orders = await Order.find({
      "branch.branchId": branchId,
      orderStatus: "pending"
    })
      .select("-__v")
      .sort({ createdAt: 1 })
      .lean();

    // Decrypt sensitive fields
    orders.forEach(order => {
      if (order.orderServeType === "delivery" && order.deliveryDetails) {
        order.deliveryDetails.customerName    = decryptField(order.deliveryDetails.customerName);
        order.deliveryDetails.deliveryAddress = decryptField(order.deliveryDetails.deliveryAddress);
        order.deliveryDetails.landmark        = decryptField(order.deliveryDetails.landmark);
      }
      if (order.customerPhone) {
        order.customerPhone = decryptField(order.customerPhone);
      }
    });

    // TableCarts fetch karo - sirf jinme items hain
    const tableCarts = await TableCart.find({
      branchId,
      "items.0": { $exists: true }
    }).lean();
const filteredTableCarts = tableCarts.filter(cart =>
  !cart.items.every(item => item.status === "completed")
);
    // TableCarts ko order format me convert karo
   const tableCartOrders = filteredTableCarts.map((cart) => ({
      orderId: null,
      orderServeType: "table",
      serveNo: `TN-${cart.tableNumber}`,
      tableNumber: cart.tableNumber,
      tableId: cart.tableId,
      itemsTotalCount: cart.itemsTotalCount,
      itemsCompletedCount: cart.itemsCompletedCount,
      createdAt: cart.updatedAt,
     createdBy: { role: "admin" },
      items: cart.items.map((item) => ({
        productId: item.productId,
        productName: item.name,
        quantity: item.qty,
        status: item.status,
        customerNote: item.note || "",
      })),
    }));

    const allData = [...orders, ...tableCartOrders];

    const duration = Date.now() - startTime;
    log.performance('getPendingOrders', duration, { reqId, branchId });
    log.info("Pending orders fetched", { event: 'pending_orders_fetched', reqId, branchId, count: allData.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { branchId, orderCount: allData.length });

    return res.status(200).json({ success: true, count: allData.length, data: allData });

  } catch (error) {
    const duration = Date.now() - startTime;
    log.error("Failed to fetch pending orders", {
      event: 'get_pending_orders_failed', reqId,
      branchId: req.params.branchId, error: error.message, stack: error.stack
    });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
    return res.status(500).json({ success: false, message: "Failed to fetch pending orders", error: error.message });
  }
};



/**
 * @desc    Get all pending orders for a specific branch
 * @route   GET /api/kitchen/orders/:branchId
 * @access  Private (Kitchen Staff)
 */
// export const getPendingOrders = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { branchId } = req.params;

//     log.request.started(reqId, req.method, req.path, { branchId });

//     if (!branchId) {
//       log.validation.failed('getPendingOrders', 'Branch ID missing', { reqId });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Branch ID is required"
//       });
//     }

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       orderStatus: "pending"
//     })
//       .select("-__v")
//       .sort({ createdAt: 1 })
//       .lean();

//     const duration = Date.now() - startTime;
//     log.performance('getPendingOrders', duration, { reqId, branchId });

//     log.info("Pending orders fetched", {
//       event: 'pending_orders_fetched',
//       reqId,
//       branchId,
//       count: orders.length
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, { 
//       branchId, 
//       orderCount: orders.length 
//     });

//     return res.status(200).json({
//       success: true,
//       count: orders.length,
//       data: orders
//     });

//   } catch (error) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to fetch pending orders", {
//       event: 'get_pending_orders_failed',
//       reqId,
//       branchId: req.params.branchId,
//       error: error.message,
//       stack: error.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: error.message 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Failed to fetch pending orders",
//       error: error.message
//     });
//   }
// };

// /**
//  * @desc    Mark order item as completed
//  * @route   POST /api/orders/item-complete
//  * @access  Private (Kitchen Staff)
//  */
// export const orderItemComplete = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { orderId, itemIndex } = req.body;

//     log.request.started(reqId, req.method, req.path, { orderId, itemIndex });

//     if (!orderId || itemIndex === undefined || itemIndex < 0) {
//       log.validation.failed('orderItemComplete', 'Invalid orderId or itemIndex', { 
//         reqId, 
//         orderId, 
//         itemIndex 
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Valid orderId and itemIndex are required"
//       });
//     }

//     const order = await Order.findOne({ orderId });

//     if (!order) {
//       log.warn("Order not found", {
//         event: 'order_not_found',
//         reqId,
//         orderId
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 404, duration);

//       return res.status(404).json({
//         success: false,
//         message: "Order not found"
//       });
//     }

//     const branchId = order.branch?.branchId;

//     if (!order.items[itemIndex]) {
//       log.warn("Invalid item index", {
//         event: 'invalid_item_index',
//         reqId,
//         orderId,
//         itemIndex,
//         totalItems: order.items.length
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Invalid item index"
//       });
//     }

//     if (order.items[itemIndex].status === "completed") {
//       log.warn("Item already completed", {
//         event: 'item_already_completed',
//         reqId,
//         orderId,
//         itemIndex
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 409, duration);

//       return res.status(409).json({
//         success: false,
//         message: "Item already completed"
//       });
//     }

//     const updateResult = await Order.findOneAndUpdate(
//       {
//         orderId,
//         [`items.${itemIndex}.status`]: "pending"
//       },
//       {
//         $set: { [`items.${itemIndex}.status`]: "completed" },
//         $inc: { itemsCompletedCount: 1 }
//       },
//       {
//         new: true,
//         runValidators: true
//       }
//     );

//     if (!updateResult) {
//       log.warn("Item status changed or order not found", {
//         event: 'item_status_changed',
//         reqId,
//         orderId,
//         itemIndex
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 409, duration);

//       return res.status(409).json({
//         success: false,
//         message: "Item status changed or order not found, please refresh"
//       });
//     }

//     let orderCompleted = false;
//     if (updateResult.itemsCompletedCount >= updateResult.itemsTotalCount) {
//       await Order.updateOne(
//         { orderId },
//         {
//           $set: { orderStatus: "done" },
//           $push: {
//             statusHistory: {
//               status: "done",
//               timestamp: new Date()
//             }
//           }
//         }
//       );
//       updateResult.orderStatus = "done";
//       orderCompleted = true;

//       log.info("Order fully completed", {
//         event: 'order_completed',
//         reqId,
//         orderId,
//         branchId,
//         totalItems: updateResult.itemsTotalCount
//       });
//     }

//     // ========================================
//     // REDIS PUBLISH
//     // ========================================
//     try {
//       const itemUpdatePayload = {
//         event: "item-completed",
//         type: "item-completed",
//         orderId: updateResult.orderId,
//         branchId: branchId,
//         itemIndex,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         timestamp: new Date().toISOString()
//       };

//       await redis.publish(
//         "KDS_EVENT",
//         JSON.stringify(itemUpdatePayload)
//       );

//       log.debug("Redis event published", {
//         event: 'redis_published',
//         reqId,
//         eventType: 'item-completed',
//         orderId
//       });

//       if (orderCompleted) {
//         const orderCompletePayload = {
//           event: "order-completed",
//           orderId: updateResult.orderId,
//           branchId: branchId,
//           orderServeType: updateResult.orderServeType,
//           serveNo: updateResult.serveNo,
//           completedAt: new Date().toISOString()
//         };

//         await redis.publish(
//           "KDS_EVENT",
//           JSON.stringify(orderCompletePayload)
//         );

//         log.debug("Redis event published", {
//           event: 'redis_published',
//           reqId,
//           eventType: 'order-completed',
//           orderId
//         });
//       }

//     } catch (redisErr) {
//       log.error("Redis publish failed", {
//         event: 'redis_publish_failed',
//         reqId,
//         orderId,
//         error: redisErr.message,
//         stack: redisErr.stack
//       });
//     }

//     const duration = Date.now() - startTime;
//     log.performance('orderItemComplete', duration, { reqId, orderId });

//     log.info("Order item marked as completed", {
//       event: 'item_completed',
//       reqId,
//       orderId: updateResult.orderId,
//       branchId: branchId,
//       itemIndex,
//       itemsCompletedCount: updateResult.itemsCompletedCount,
//       itemsTotalCount: updateResult.itemsTotalCount,
//       orderCompleted
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, { 
//       orderId, 
//       orderCompleted 
//     });

//     return res.json({
//       success: true,
//       message: orderCompleted ? "Order completed!" : "Item marked as completed",
//       data: {
//         orderId: updateResult.orderId,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         orderCompleted
//       }
//     });

//   } catch (error) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to mark item as completed", {
//       event: 'item_complete_failed',
//       reqId,
//       orderId: req.body.orderId,
//       itemIndex: req.body.itemIndex,
//       error: error.message,
//       stack: error.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: error.message 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       ...(process.env.NODE_ENV === "development" && { error: error.message })
//     });
//   }
// };




export const orderItemComplete = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { orderId, itemIndex, tableId } = req.body;

    log.request.started(reqId, req.method, req.path, { orderId, itemIndex, tableId });

    if (itemIndex === undefined || itemIndex < 0) {
      const duration = Date.now() - startTime;
      return res.status(400).json({ success: false, message: "Valid itemIndex is required" });
    }

    // ============================
    // TABLE CART FLOW
    // ============================
    if (!orderId && tableId) {
      const cart = await TableCart.findOne({ tableId });

      if (!cart) return res.status(404).json({ success: false, message: "Cart not found" });
      if (!cart.items[itemIndex]) return res.status(400).json({ success: false, message: "Invalid item index" });
      if (cart.items[itemIndex].status === "completed") return res.status(409).json({ success: false, message: "Item already completed" });

      cart.items[itemIndex].status = "completed";
      await cart.save();

      const cartCompleted = cart.itemsCompletedCount >= cart.itemsTotalCount;

      try {
        await redis.publish("KDS_EVENT", JSON.stringify({
          event: "item-completed",
          type: "item-completed",
          orderId: null,
          tableId,
          tableNumber: cart.tableNumber,
          branchId: cart.branchId,
          itemIndex,
          itemsCompletedCount: cart.itemsCompletedCount,
          itemsTotalCount: cart.itemsTotalCount,
          orderStatus: cartCompleted ? "done" : "pending",
          timestamp: new Date().toISOString()
        }));

        // ✅ TABLE CART → usually dine-in, so allowed
        if (cartCompleted) {
          await redis.publish("KDS_EVENT", JSON.stringify({
            event: "order-completed",
            orderId: null,
            tableId,
            tableNumber: cart.tableNumber,
            branchId: cart.branchId,
            completedAt: new Date().toISOString()
          }));
        }
      } catch (redisErr) {
        log.error("Redis publish failed", { reqId, tableId, error: redisErr.message });
      }

      const duration = Date.now() - startTime;
      log.performance('orderItemComplete', duration, { reqId, tableId });

      return res.json({
        success: true,
        message: cartCompleted ? "All items completed!" : "Item marked as completed",
        data: {
          tableId,
          itemsCompletedCount: cart.itemsCompletedCount,
          itemsTotalCount: cart.itemsTotalCount,
          orderStatus: cartCompleted ? "done" : "pending",
          orderCompleted: cartCompleted
        }
      });
    }

    // ============================
    // ORDER FLOW
    // ============================
    if (!orderId) {
      return res.status(400).json({ success: false, message: "orderId or tableId is required" });
    }

    const order = await Order.findOne({ orderId });

    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    const branchId = order.branch?.branchId;

    if (!order.items[itemIndex]) return res.status(400).json({ success: false, message: "Invalid item index" });
    if (order.items[itemIndex].status === "completed") return res.status(409).json({ success: false, message: "Item already completed" });

    const updateResult = await Order.findOneAndUpdate(
      { orderId, [`items.${itemIndex}.status`]: "pending" },
      {
        $set: { [`items.${itemIndex}.status`]: "completed" },
        $inc: { itemsCompletedCount: 1 }
      },
      { new: true, runValidators: true }
    );

    if (!updateResult) {
      return res.status(409).json({
        success: false,
        message: "Item status changed or order not found, please refresh"
      });
    }

    // 🔥 KEY CHANGE
    const isDelivery = updateResult.orderServeType === "delivery";

    let orderCompleted = false;
// !isDelivery && 
    if (updateResult.itemsCompletedCount >= updateResult.itemsTotalCount) {
      await Order.updateOne(
        { orderId },
        {
          $set: { orderStatus: "done" },
          $push: { statusHistory: { status: "done", timestamp: new Date() } }
        }
      );

      updateResult.orderStatus = "done";
      orderCompleted = true;

      // ✅ only for non-delivery
      if (updateResult.orderNotificationMethod === 'whatsapp' && updateResult.customerPhone) {
        try {
          await addOrderCompletionJob({ orderId: updateResult.orderId });
        } catch (queueErr) {
          log.error("Failed to queue completion notification", {
            reqId,
            orderId,
            error: queueErr.message
          });
        }
      }
    }




    try {
  await redis.publish("KDS_EVENT", JSON.stringify({
    event: "item-completed",
    type: "item-completed",
    orderId: updateResult.orderId,
    branchId,
    itemIndex,
    itemsCompletedCount: updateResult.itemsCompletedCount,
    itemsTotalCount: updateResult.itemsTotalCount,
    orderStatus: updateResult.orderStatus,
    timestamp: new Date().toISOString()
  }));

  if (orderCompleted) {
    await redis.publish("KDS_EVENT", JSON.stringify({
      event: "order-completed",
      orderId: updateResult.orderId,
      branchId,
      orderServeType: updateResult.orderServeType,
      serveNo: updateResult.serveNo,
      completedAt: new Date().toISOString()
    }));
  }

} catch (redisErr) {
  log.error("Redis publish failed", { reqId, orderId, error: redisErr.message });
}
    // try {
    //   await redis.publish("KDS_EVENT", JSON.stringify({
    //     event: "item-completed",
    //     type: "item-completed",
    //     orderId: updateResult.orderId,
    //     branchId,
    //     itemIndex,
    //     itemsCompletedCount: updateResult.itemsCompletedCount,
    //     itemsTotalCount: updateResult.itemsTotalCount,
    //     orderStatus: updateResult.orderStatus,
    //     timestamp: new Date().toISOString()
    //   }));

    //      await redis.publish("KDS_EVENT", JSON.stringify({
    //       event: "order-completed",
    //       orderId: updateResult.orderId,
    //       branchId,
    //       orderServeType: updateResult.orderServeType,
    //       serveNo: updateResult.serveNo,
    //       completedAt: new Date().toISOString()
    //     }));
    //   // ❌ delivery me skip
    //   // if (orderCompleted && !isDelivery) {
    //   //   await redis.publish("KDS_EVENT", JSON.stringify({
    //   //     event: "order-completed",
    //   //     orderId: updateResult.orderId,
    //   //     branchId,
    //   //     orderServeType: updateResult.orderServeType,
    //   //     serveNo: updateResult.serveNo,
    //   //     completedAt: new Date().toISOString()
    //   //   }));
    //   // }

    // } catch (redisErr) {
    //   log.error("Redis publish failed", { reqId, orderId, error: redisErr.message });
    // }

    const duration = Date.now() - startTime;
    log.performance('orderItemComplete', duration, { reqId, orderId });

    return res.json({
      success: true,
      message: orderCompleted ? "Order completed!" : "Item marked as completed",
      data: {
        orderId: updateResult.orderId,
        itemsCompletedCount: updateResult.itemsCompletedCount,
        itemsTotalCount: updateResult.itemsTotalCount,
        orderStatus: updateResult.orderStatus,
        orderCompleted
      }
    });

  } catch (error) {
    const duration = Date.now() - startTime;

    log.error("Failed to mark item as completed", {
      reqId,
      orderId: req.body.orderId,
      error: error.message,
      stack: error.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, {
      error: error.message
    });

    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

// export const orderItemComplete = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { orderId, itemIndex, tableId } = req.body;

//     log.request.started(reqId, req.method, req.path, { orderId, itemIndex, tableId });

//     if (itemIndex === undefined || itemIndex < 0) {
//       const duration = Date.now() - startTime;
//       return res.status(400).json({ success: false, message: "Valid itemIndex is required" });
//     }

//     // ============================
//     // TABLE CART FLOW
//     // ============================
//     if (!orderId && tableId) {
//       const cart = await TableCart.findOne({ tableId });

//       if (!cart) return res.status(404).json({ success: false, message: "Cart not found" });
//       if (!cart.items[itemIndex]) return res.status(400).json({ success: false, message: "Invalid item index" });
//       if (cart.items[itemIndex].status === "completed") return res.status(409).json({ success: false, message: "Item already completed" });

//       cart.items[itemIndex].status = "completed";
//       await cart.save(); // pre-save middleware counts update karega

//       const cartCompleted = cart.itemsCompletedCount >= cart.itemsTotalCount;

//       try {
//         await redis.publish("KDS_EVENT", JSON.stringify({
//           event: "item-completed",
//           type: "item-completed",
//           orderId: null,
//           tableId,
//           tableNumber: cart.tableNumber,
//           branchId: cart.branchId,
//           itemIndex,
//           itemsCompletedCount: cart.itemsCompletedCount,
//           itemsTotalCount: cart.itemsTotalCount,
//           orderStatus: cartCompleted ? "done" : "pending",
//           timestamp: new Date().toISOString()
//         }));

//         if (cartCompleted) {
//           await redis.publish("KDS_EVENT", JSON.stringify({
//             event: "order-completed",
//             orderId: null,
//             tableId,
//             tableNumber: cart.tableNumber,
//             branchId: cart.branchId,
//             completedAt: new Date().toISOString()
//           }));
//         }
//       } catch (redisErr) {
//         log.error("Redis publish failed", { reqId, tableId, error: redisErr.message });
//       }

//       const duration = Date.now() - startTime;
//       log.performance('orderItemComplete', duration, { reqId, tableId });

//       return res.json({
//         success: true,
//         message: cartCompleted ? "All items completed!" : "Item marked as completed",
//         data: {
//           tableId,
//           itemsCompletedCount: cart.itemsCompletedCount,
//           itemsTotalCount: cart.itemsTotalCount,
//           orderStatus: cartCompleted ? "done" : "pending",
//           orderCompleted: cartCompleted
//         }
//       });
//     }

//     // ============================
//     // ORDER FLOW (existing)
//     // ============================
//     if (!orderId) {
//       return res.status(400).json({ success: false, message: "orderId or tableId is required" });
//     }

//     const order = await Order.findOne({ orderId });

//     if (!order) return res.status(404).json({ success: false, message: "Order not found" });

//     const branchId = order.branch?.branchId;

//     if (!order.items[itemIndex]) return res.status(400).json({ success: false, message: "Invalid item index" });
//     if (order.items[itemIndex].status === "completed") return res.status(409).json({ success: false, message: "Item already completed" });

//     const updateResult = await Order.findOneAndUpdate(
//       { orderId, [`items.${itemIndex}.status`]: "pending" },
//       {
//         $set: { [`items.${itemIndex}.status`]: "completed" },
//         $inc: { itemsCompletedCount: 1 }
//       },
//       { new: true, runValidators: true }
//     );

//     if (!updateResult) return res.status(409).json({ success: false, message: "Item status changed or order not found, please refresh" });

//     let orderCompleted = false;
//     if (updateResult.itemsCompletedCount >= updateResult.itemsTotalCount) {
//       await Order.updateOne(
//         { orderId },
//         {
//           $set: { orderStatus: "done" },
//           $push: { statusHistory: { status: "done", timestamp: new Date() } }
//         }
//       );
//       updateResult.orderStatus = "done";
//       orderCompleted = true;

//       if (updateResult.orderNotificationMethod === 'whatsapp' && updateResult.customerPhone) {
//         try {
//           await addOrderCompletionJob({ orderId: updateResult.orderId });
//         } catch (queueErr) {
//           log.error("Failed to queue completion notification", { reqId, orderId, error: queueErr.message });
//         }
//       }
//     }

//     try {
//       await redis.publish("KDS_EVENT", JSON.stringify({
//         event: "item-completed",
//         type: "item-completed",
//         orderId: updateResult.orderId,
//         branchId,
//         itemIndex,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         timestamp: new Date().toISOString()
//       }));

//       if (orderCompleted) {
//         await redis.publish("KDS_EVENT", JSON.stringify({
//           event: "order-completed",
//           orderId: updateResult.orderId,
//           branchId,
//           orderServeType: updateResult.orderServeType,
//           serveNo: updateResult.serveNo,
//           completedAt: new Date().toISOString()
//         }));
//       }
//     } catch (redisErr) {
//       log.error("Redis publish failed", { reqId, orderId, error: redisErr.message });
//     }

//     const duration = Date.now() - startTime;
//     log.performance('orderItemComplete', duration, { reqId, orderId });

//     return res.json({
//       success: true,
//       message: orderCompleted ? "Order completed!" : "Item marked as completed",
//       data: {
//         orderId: updateResult.orderId,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         orderCompleted
//       }
//     });

//   } catch (error) {
//     const duration = Date.now() - startTime;
//     log.error("Failed to mark item as completed", { reqId, orderId: req.body.orderId, error: error.message, stack: error.stack });
//     log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
//     return res.status(500).json({ success: false, message: "Internal server error" });
//   }
// };





















//////////////////
// export const orderItemComplete = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { orderId, itemIndex } = req.body;

//     log.request.started(reqId, req.method, req.path, { orderId, itemIndex });

//     if (!orderId || itemIndex === undefined || itemIndex < 0) {
//       log.validation.failed('orderItemComplete', 'Invalid orderId or itemIndex', { 
//         reqId, 
//         orderId, 
//         itemIndex 
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Valid orderId and itemIndex are required"
//       });
//     }

//     const order = await Order.findOne({ orderId });

//     if (!order) {
//       log.warn("Order not found", {
//         event: 'order_not_found',
//         reqId,
//         orderId
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 404, duration);

//       return res.status(404).json({
//         success: false,
//         message: "Order not found"
//       });
//     }

//     const branchId = order.branch?.branchId;

//     if (!order.items[itemIndex]) {
//       log.warn("Invalid item index", {
//         event: 'invalid_item_index',
//         reqId,
//         orderId,
//         itemIndex,
//         totalItems: order.items.length
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 400, duration);

//       return res.status(400).json({
//         success: false,
//         message: "Invalid item index"
//       });
//     }

//     if (order.items[itemIndex].status === "completed") {
//       log.warn("Item already completed", {
//         event: 'item_already_completed',
//         reqId,
//         orderId,
//         itemIndex
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 409, duration);

//       return res.status(409).json({
//         success: false,
//         message: "Item already completed"
//       });
//     }

//     const updateResult = await Order.findOneAndUpdate(
//       {
//         orderId,
//         [`items.${itemIndex}.status`]: "pending"
//       },
//       {
//         $set: { [`items.${itemIndex}.status`]: "completed" },
//         $inc: { itemsCompletedCount: 1 }
//       },
//       {
//         new: true,
//         runValidators: true
//       }
//     );

//     if (!updateResult) {
//       log.warn("Item status changed or order not found", {
//         event: 'item_status_changed',
//         reqId,
//         orderId,
//         itemIndex
//       });
      
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 409, duration);

//       return res.status(409).json({
//         success: false,
//         message: "Item status changed or order not found, please refresh"
//       });
//     }

//     let orderCompleted = false;
//     if (updateResult.itemsCompletedCount >= updateResult.itemsTotalCount) {
//       await Order.updateOne(
//         { orderId },
//         {
//           $set: { orderStatus: "done" },
//           $push: {
//             statusHistory: {
//               status: "done",
//               timestamp: new Date()
//             }
//           }
//         }
//       );
//       updateResult.orderStatus = "done";
//       orderCompleted = true;

//       log.info("Order fully completed", {
//         event: 'order_completed',
//         reqId,
//         orderId,
//         branchId,
//         totalItems: updateResult.itemsTotalCount
//       });

//       // ✅ CHECK FOR WHATSAPP NOTIFICATION
//       if (updateResult.orderNotificationMethod === 'whatsapp' && updateResult.customerPhone) {
//         try {
//           await addOrderCompletionJob({ orderId: updateResult.orderId });
          
//           log.info("Order completion notification queued", {
//             event: 'completion_notification_queued',
//             reqId,
//             orderId: updateResult.orderId
//           });
//         } catch (queueErr) {
//           log.error("Failed to queue completion notification", {
//             event: 'completion_notification_queue_failed',
//             reqId,
//             orderId: updateResult.orderId,
//             error: queueErr.message
//           });
//           // Don't fail the request if notification fails
//         }
//       }
//     }

//     // ========================================
//     // REDIS PUBLISH
//     // ========================================
//     try {
//       const itemUpdatePayload = {
//         event: "item-completed",
//         type: "item-completed",
//         orderId: updateResult.orderId,
//         branchId: branchId,
//         itemIndex,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         timestamp: new Date().toISOString()
//       };

//       await redis.publish(
//         "KDS_EVENT",
//         JSON.stringify(itemUpdatePayload)
//       );

//       log.debug("Redis event published", {
//         event: 'redis_published',
//         reqId,
//         eventType: 'item-completed',
//         orderId
//       });

//       if (orderCompleted) {
//         const orderCompletePayload = {
//           event: "order-completed",
//           orderId: updateResult.orderId,
//           branchId: branchId,
//           orderServeType: updateResult.orderServeType,
//           serveNo: updateResult.serveNo,
//           completedAt: new Date().toISOString()
//         };

//         await redis.publish(
//           "KDS_EVENT",
//           JSON.stringify(orderCompletePayload)
//         );

//         log.debug("Redis event published", {
//           event: 'redis_published',
//           reqId,
//           eventType: 'order-completed',
//           orderId
//         });
//       }

//     } catch (redisErr) {
//       log.error("Redis publish failed", {
//         event: 'redis_publish_failed',
//         reqId,
//         orderId,
//         error: redisErr.message,
//         stack: redisErr.stack
//       });
//     }

//     const duration = Date.now() - startTime;
//     log.performance('orderItemComplete', duration, { reqId, orderId });

//     log.info("Order item marked as completed", {
//       event: 'item_completed',
//       reqId,
//       orderId: updateResult.orderId,
//       branchId: branchId,
//       itemIndex,
//       itemsCompletedCount: updateResult.itemsCompletedCount,
//       itemsTotalCount: updateResult.itemsTotalCount,
//       orderCompleted
//     });

//     log.request.completed(reqId, req.method, req.path, 200, duration, { 
//       orderId, 
//       orderCompleted 
//     });

//     return res.json({
//       success: true,
//       message: orderCompleted ? "Order completed!" : "Item marked as completed",
//       data: {
//         orderId: updateResult.orderId,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         orderCompleted
//       }
//     });

//   } catch (error) {
//     const duration = Date.now() - startTime;

//     log.error("Failed to mark item as completed", {
//       event: 'item_complete_failed',
//       reqId,
//       orderId: req.body.orderId,
//       itemIndex: req.body.itemIndex,
//       error: error.message,
//       stack: error.stack
//     });

//     log.request.completed(reqId, req.method, req.path, 500, duration, { 
//       error: error.message 
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       ...(process.env.NODE_ENV === "development" && { error: error.message })
//     });
//   }
// };































// centrized redis
// import Order from "../models/mod-orders.js";
// import redis from "../conf/redis-caching.js";
// import logger from "../utility/winston-log-order.js";
// import crypto from "crypto";

// /**
//  * @desc    Get all pending orders for a specific branch
//  * @route   GET /api/kitchen/orders/:branchId
//  * @access  Private (Kitchen Staff)
//  */
// export const getPendingOrders = async (req, res) => {
//   try {
//     const { branchId } = req.params;

//     if (!branchId) {
//       logger.warn("GetPendingOrders: Validation failed");
//       return res.status(400).json({
//         success: false,
//         message: "Branch ID is required"
//       });
//     }

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       orderStatus: "pending"
//     })
//       .select("-__v")
//       .sort({ createdAt: 1 })
//       .lean();

//     logger.info("GetPendingOrders: Success", {
//       branchId,
//       count: orders.length
//     });

//     return res.status(200).json({
//       success: true,
//       count: orders.length,
//       data: orders
//     });

//   } catch (error) {
//     logger.error("GetPendingOrders: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     return res.status(500).json({
//       success: false,
//       message: "Failed to fetch pending orders",
//       error: error.message
//     });
//   }
// };

// /**
//  * @desc    Mark order item as completed
//  * @route   POST /api/orders/item-complete
//  * @access  Private (Kitchen Staff)
//  */
// export const orderItemComplete = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { orderId, itemIndex } = req.body;

//     if (!orderId || itemIndex === undefined || itemIndex < 0) {
//       logger.warn("OrderItemComplete: Validation failed", { reqId, orderId, itemIndex });
//       return res.status(400).json({
//         success: false,
//         message: "Valid orderId and itemIndex are required"
//       });
//     }

//     const order = await Order.findOne({ orderId });

//     if (!order) {
//       logger.warn("OrderItemComplete: Not found", { reqId, orderId });
//       return res.status(404).json({
//         success: false,
//         message: "Order not found"
//       });
//     }

//     const branchId = order.branch?.branchId;

//     if (!order.items[itemIndex]) {
//       logger.warn("OrderItemComplete: Invalid item index", { reqId, orderId, itemIndex });
//       return res.status(400).json({
//         success: false,
//         message: "Invalid item index"
//       });
//     }

//     if (order.items[itemIndex].status === "completed") {
//       logger.warn("OrderItemComplete: Item already completed", { reqId, orderId, itemIndex });
//       return res.status(409).json({
//         success: false,
//         message: "Item already completed"
//       });
//     }

//     const updateResult = await Order.findOneAndUpdate(
//       {
//         orderId,
//         [`items.${itemIndex}.status`]: "pending"
//       },
//       {
//         $set: { [`items.${itemIndex}.status`]: "completed" },
//         $inc: { itemsCompletedCount: 1 }
//       },
//       {
//         new: true,
//         runValidators: true
//       }
//     );

//     if (!updateResult) {
//       logger.warn("OrderItemComplete: Item status changed or order not found", { reqId, orderId, itemIndex });
//       return res.status(409).json({
//         success: false,
//         message: "Item status changed or order not found, please refresh"
//       });
//     }

//     let orderCompleted = false;
//     if (updateResult.itemsCompletedCount >= updateResult.itemsTotalCount) {
//       await Order.updateOne(
//         { orderId },
//         {
//           $set: { orderStatus: "done" },
//           $push: {
//             statusHistory: {
//               status: "done",
//               timestamp: new Date()
//             }
//           }
//         }
//       );
//       updateResult.orderStatus = "done";
//       orderCompleted = true;
//     }

//     try {
//       const itemUpdatePayload = {
//         event: "item-completed",
//         type: "item-completed",
//         orderId: updateResult.orderId,
//         branchId: branchId,
//         itemIndex,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         timestamp: new Date().toISOString()
//       };

//       await redis.publish(
//         "KDS_EVENT",
//         JSON.stringify(itemUpdatePayload)
//       );

//       if (orderCompleted) {
//         const orderCompletePayload = {
//           event: "order-completed",
//           orderId: updateResult.orderId,
//           branchId: branchId,
//           orderServeType: updateResult.orderServeType,
//           serveNo: updateResult.serveNo,
//           completedAt: new Date().toISOString()
//         };

//         await redis.publish(
//           "KDS_EVENT",
//           JSON.stringify(orderCompletePayload)
//         );
//       }

//     } catch (redisErr) {
//       logger.error("OrderItemComplete: Redis publish error", {
//         reqId,
//         error: redisErr.message,
//         stack: redisErr.stack
//       });
//     }

//     logger.info("OrderItemComplete: Success", {
//       reqId,
//       orderId: updateResult.orderId,
//       branchId: branchId,
//       itemIndex,
//       itemsCompletedCount: updateResult.itemsCompletedCount,
//       itemsTotalCount: updateResult.itemsTotalCount,
//       orderCompleted
//     });

//     return res.json({
//       success: true,
//       message: orderCompleted ? "Order completed!" : "Item marked as completed",
//       data: {
//         orderId: updateResult.orderId,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         orderCompleted
//       }
//     });

//   } catch (error) {
//     logger.error("OrderItemComplete: Failed", {
//       reqId,
//       error: error.message,
//       stack: error.stack
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       ...(process.env.NODE_ENV === "development" && { error: error.message })
//     });
//   }
// };



// non centrized redis

// import Order from "../models/mod-orders.js";
// import redisClient from "../conf/redis.js";
// import logger from "../utility/winston-log-order.js";
// import crypto from "crypto";

// /**
//  * @desc    Get all pending orders for a specific branch
//  * @route   GET /api/kitchen/orders/:branchId
//  * @access  Private (Kitchen Staff)
//  */
// export const getPendingOrders = async (req, res) => {
//   try {
//     const { branchId } = req.params;

//     if (!branchId) {
//       logger.warn("GetPendingOrders: Validation failed");
//       return res.status(400).json({
//         success: false,
//         message: "Branch ID is required"
//       });
//     }

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       orderStatus: "pending"
//     })
//       .select("-__v")
//       .sort({ createdAt: 1 })
//       .lean();

//     logger.info("GetPendingOrders: Success", {
//       branchId,
//       count: orders.length
//     });

//     return res.status(200).json({
//       success: true,
//       count: orders.length,
//       data: orders
//     });

//   } catch (error) {
//     logger.error("GetPendingOrders: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     return res.status(500).json({
//       success: false,
//       message: "Failed to fetch pending orders",
//       error: error.message
//     });
//   }
// };

// /**
//  * @desc    Mark order item as completed
//  * @route   POST /api/orders/item-complete
//  * @access  Private (Kitchen Staff)
//  */
// export const orderItemComplete = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { orderId, itemIndex } = req.body;

//     if (!orderId || itemIndex === undefined || itemIndex < 0) {
//       logger.warn("OrderItemComplete: Validation failed", { reqId, orderId, itemIndex });
//       return res.status(400).json({
//         success: false,
//         message: "Valid orderId and itemIndex are required"
//       });
//     }

//     const order = await Order.findOne({ orderId });

//     if (!order) {
//       logger.warn("OrderItemComplete: Not found", { reqId, orderId });
//       return res.status(404).json({
//         success: false,
//         message: "Order not found"
//       });
//     }

//     const branchId = order.branch?.branchId;

//     if (!order.items[itemIndex]) {
//       logger.warn("OrderItemComplete: Invalid item index", { reqId, orderId, itemIndex });
//       return res.status(400).json({
//         success: false,
//         message: "Invalid item index"
//       });
//     }

//     if (order.items[itemIndex].status === "completed") {
//       logger.warn("OrderItemComplete: Item already completed", { reqId, orderId, itemIndex });
//       return res.status(409).json({
//         success: false,
//         message: "Item already completed"
//       });
//     }

//     const updateResult = await Order.findOneAndUpdate(
//       {
//         orderId,
//         [`items.${itemIndex}.status`]: "pending"
//       },
//       {
//         $set: { [`items.${itemIndex}.status`]: "completed" },
//         $inc: { itemsCompletedCount: 1 }
//       },
//       {
//         new: true,
//         runValidators: true
//       }
//     );

//     if (!updateResult) {
//       logger.warn("OrderItemComplete: Item status changed or order not found", { reqId, orderId, itemIndex });
//       return res.status(409).json({
//         success: false,
//         message: "Item status changed or order not found, please refresh"
//       });
//     }

//     let orderCompleted = false;
//     if (updateResult.itemsCompletedCount >= updateResult.itemsTotalCount) {
//       await Order.updateOne(
//         { orderId },
//         {
//           $set: { orderStatus: "done" },
//           $push: {
//             statusHistory: {
//               status: "done",
//               timestamp: new Date()
//             }
//           }
//         }
//       );
//       updateResult.orderStatus = "done";
//       orderCompleted = true;
//     }

//     try {
//       const itemUpdatePayload = {
//         event: "item-completed",
//         type: "item-completed",
//         orderId: updateResult.orderId,
//         branchId: branchId,
//         itemIndex,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         timestamp: new Date().toISOString()
//       };

//       await redisClient.publish(
//         "KDS_EVENT",
//         JSON.stringify(itemUpdatePayload)
//       );

//       if (orderCompleted) {
//         const orderCompletePayload = {
//           event: "order-completed",
//           orderId: updateResult.orderId,
//           branchId: branchId,
//           orderServeType: updateResult.orderServeType,
//           serveNo: updateResult.serveNo,
//           completedAt: new Date().toISOString()
//         };

//         await redisClient.publish(
//           "KDS_EVENT",
//           JSON.stringify(orderCompletePayload)
//         );
//       }

//     } catch (redisErr) {
//       logger.error("OrderItemComplete: Redis publish error", {
//         reqId,
//         error: redisErr.message,
//         stack: redisErr.stack
//       });
//     }

//     logger.info("OrderItemComplete: Success", {
//       reqId,
//       orderId: updateResult.orderId,
//       branchId: branchId,
//       itemIndex,
//       itemsCompletedCount: updateResult.itemsCompletedCount,
//       itemsTotalCount: updateResult.itemsTotalCount,
//       orderCompleted
//     });

//     return res.json({
//       success: true,
//       message: orderCompleted ? "Order completed!" : "Item marked as completed",
//       data: {
//         orderId: updateResult.orderId,
//         itemsCompletedCount: updateResult.itemsCompletedCount,
//         itemsTotalCount: updateResult.itemsTotalCount,
//         orderStatus: updateResult.orderStatus,
//         orderCompleted
//       }
//     });

//   } catch (error) {
//     logger.error("OrderItemComplete: Failed", {
//       reqId,
//       error: error.message,
//       stack: error.stack
//     });

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       ...(process.env.NODE_ENV === "development" && { error: error.message })
//     });
//   }
// };