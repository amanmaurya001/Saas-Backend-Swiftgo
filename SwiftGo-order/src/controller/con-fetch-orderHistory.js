import Order from "../models/mod-orders.js";
import { log } from "../utility/winston-log-order.js";
import crypto from "crypto";

// Grouping Helper
function getDateLabel(date) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  today.setHours(0, 0, 0, 0);
  yesterday.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);

  if (date.getTime() === today.getTime()) return "Today";
  if (date.getTime() === yesterday.getTime()) return "Yesterday";

  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function groupOrdersByDate(orders) {
  const grouped = [];
  let currentDate = null;
  let group = null;

  orders.forEach(order => {
    const orderDate = new Date(order.createdAt);
    const key = orderDate.toISOString().split("T")[0];

    if (key !== currentDate) {
      if (group) grouped.push(group);

      group = {
        date: key,
        dateLabel: getDateLabel(orderDate),
        orders: []
      };

      currentDate = key;
    }

    group.orders.push(order);
  });

  if (group) grouped.push(group);
  return grouped;
}

export const getOrderHistory = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { branchId, page = 1, limit = 20 } = req.body;

    log.request.started(reqId, req.method, req.path, { branchId, page, limit });

    const query = {
      "branch.branchId": branchId,
      orderStatus: "done"
    };

    const total = await Order.countDocuments(query);

    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select({
        orderId: 1,
        serveNo: 1,
        orderServeType: 1,
        orderStatus: 1,
        createdAt: 1,
        "billingDetails.total": 1,
        itemsTotalCount: 1,
        itemsCompletedCount: 1
      });

    const groupedOrders = groupOrdersByDate(orders);

    const duration = Date.now() - startTime;
    log.performance('getOrderHistory', duration, { reqId, branchId });

    log.info("Order history retrieved", {
      event: 'order_history_retrieved',
      reqId,
      branchId,
      currentPage: page,
      ordersReturned: groupedOrders.reduce((sum, g) => sum + g.orders.length, 0),
      totalOrders: total
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      branchId, 
      ordersReturned: orders.length 
    });

    res.status(200).json({
      orders: groupedOrders,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalOrders: total,
        ordersPerPage: limit
      }
    });

  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to get order history", {
      event: 'get_order_history_failed',
      reqId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    return res.status(500).json({ message: "Server Error" });
  }
};

export const getOrderById = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { orderId } = req.params;

    log.request.started(reqId, req.method, req.path, { orderId });

    const order = await Order.findOne({ orderId });

    if (!order) {
      log.warn("Order not found", { 
        event: 'order_not_found',
        reqId,
        orderId 
      });

      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.status(404).json({ message: "Not Found" });
    }

    const duration = Date.now() - startTime;
    log.performance('getOrderById', duration, { reqId, orderId });

    log.info("Order retrieved by ID", {
      event: 'order_retrieved',
      reqId,
      orderId
    });

    log.request.completed(reqId, req.method, req.path, 200, duration, { 
      orderId 
    });

    res.status(200).json(order);
  } catch (err) {
    const duration = Date.now() - startTime;

    log.error("Failed to get order by ID", {
      event: 'get_order_failed',
      reqId,
      orderId: req.params.orderId,
      error: err.message,
      stack: err.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: err.message 
    });

    res.status(500).json({ message: "Server Error" });
  }
};

// import Order from "../models/mod-orders.js";
// import logger from "../utility/winston-log-order.js";

// // Grouping Helper
// function getDateLabel(date) {
//   const today = new Date();
//   const yesterday = new Date(today);
//   yesterday.setDate(yesterday.getDate() - 1);

//   today.setHours(0, 0, 0, 0);
//   yesterday.setHours(0, 0, 0, 0);
//   date.setHours(0, 0, 0, 0);

//   if (date.getTime() === today.getTime()) return "Today";
//   if (date.getTime() === yesterday.getTime()) return "Yesterday";

//   return date.toLocaleDateString('en-IN', {
//     weekday: 'short',
//     day: 'numeric',
//     month: 'short',
//     year: 'numeric'
//   });
// }

// function groupOrdersByDate(orders) {
//   const grouped = [];
//   let currentDate = null;
//   let group = null;

//   orders.forEach(order => {
//     const orderDate = new Date(order.createdAt);
//     const key = orderDate.toISOString().split("T")[0];

//     if (key !== currentDate) {
//       if (group) grouped.push(group);

//       group = {
//         date: key,
//         dateLabel: getDateLabel(orderDate),
//         orders: []
//       };

//       currentDate = key;
//     }

//     group.orders.push(order);
//   });

//   if (group) grouped.push(group);
//   return grouped;
// }

// export const getOrderHistory = async (req, res) => {
//   try {
//     const { branchId, page = 1, limit = 20 } = req.body;

//     const query = {
//       "branch.branchId": branchId,
//       orderStatus: "done"
//     };

//     const total = await Order.countDocuments(query);

//     const orders = await Order.find(query)
//       .sort({ createdAt: -1 })
//       .skip((page - 1) * limit)
//       .limit(limit)
//       .select({
//   orderId: 1,
//   serveNo: 1,
//   orderServeType: 1,
//   orderStatus: 1,          // ✅ Add this
//   createdAt: 1,
//   "billingDetails.total": 1,  // ✅ Change finalAmount → total
//   itemsTotalCount: 1,
//   itemsCompletedCount: 1
// });
//     const groupedOrders = groupOrdersByDate(orders);

//     logger.info("getOrderHistory: Success", {
//       branchId,
//       currentPage: page,
//       ordersReturned: groupedOrders.reduce((sum, g) => sum + g.orders.length, 0),
//       totalOrders: total
//     });

//     res.status(200).json({
//       orders: groupedOrders,
//       pagination: {
//         currentPage: page,
//         totalPages: Math.ceil(total / limit),
//         totalOrders: total,
//         ordersPerPage: limit
//       }
//     });

//   } catch (err) {
//     logger.error("getOrderHistory: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ message: "Server Error" });
//   }
// };

// export const getOrderById = async (req, res) => {
//   try {
//     const { orderId } = req.params;
//     const order = await Order.findOne({ orderId });

//     if (!order) {
//       logger.warn("getOrderById: Not found", { orderId });
//       return res.status(404).json({ message: "Not Found" });
//     }

//     logger.info("getOrderById: Success", {
//       orderId
//     });

//     res.status(200).json(order);
//   } catch (err) {
//     logger.error("getOrderById: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ message: "Server Error" });
//   }
// };
