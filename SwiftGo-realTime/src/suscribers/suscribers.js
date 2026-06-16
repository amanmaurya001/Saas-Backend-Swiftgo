import { redisPub } from "../conf/redis.js";
import { log } from "../utility/winston-loger-realtime.js";
import * as metrics from "../Prometheus/Prometheus.js";

export default function subscribers(redisSub, io) {
  const channels = [
    'ORDER_EVENT',
    'KDS_EVENT',
    'NOTIFICATION_EVENT',
    'KITCHEN_EVENT',
    'BILLING_EVENT',
    'STAFF_EVENT',
    'BRANCH_STATUS_EVENT',
    'PRINTING_EVENT',
    'RAZORPAY_EVENT'
  ];

  redisSub.subscribe(...channels, (err) => {
    if (err) {
      log.error('Redis subscribe error', { error: err.message, channels });
      metrics.trackSocketError('redis_subscribe_error');
    } else {
      log.info('Redis subscribed to channels', { channels });
    }
  });

  redisSub.on("message", (channel, msg) => {
    const eventStart = Date.now();
    
    try {
      const data = JSON.parse(msg);
      log.redisEvent(channel, { dataKeys: Object.keys(data) });
      
      // Track Redis event
      metrics.trackRedisEvent(channel);

      switch (channel) {
        case 'ORDER_EVENT':
          handleOrderEvent(io, data);
          break;

        case 'KDS_EVENT':
          handleKDSEvent(io, data);
          break;

        case 'NOTIFICATION_EVENT':
          handleNotificationEvent(io, data);
          break;

        case 'KITCHEN_EVENT':
          handleKitchenEvent(io, data);
          break;

        case 'BILLING_EVENT':
          handleBillingEvent(io, data);
          break;

        case 'STAFF_EVENT':
          handleStaffEvent(io, data);
          break;

        case 'BRANCH_STATUS_EVENT':
          handleBranchStatusEvent(io, data);
          break;

        case 'PRINTING_EVENT':
          handlePrintingEvent(io, data);
          break;

        case 'RAZORPAY_EVENT':
          handleRazorpayEvent(io, data);
          break;

        default:
          log.warn('Unknown Redis channel', { channel });
          metrics.trackSocketError('unknown_redis_channel');
      }
    } catch (error) {
      log.error('Error parsing Redis message', { 
        channel, 
        error: error.message,
        message: msg?.substring(0, 100) 
      });
      metrics.trackSocketError('redis_parse_error');
    } finally {
      const duration = (Date.now() - eventStart) / 1000;
      metrics.trackRedisEventProcessing(channel, duration);
    }
  });

  redisSub.on("error", (err) => {
    log.error('Redis subscriber error', { error: err.message });
    metrics.trackSocketError('redis_subscriber_error');
    metrics.updateRedisStatus('subscriber', false);
  });
  
  redisSub.on("ready", () => {
    log.info('Redis subscriber ready');
    metrics.updateRedisStatus('subscriber', true);
  });
  
  redisSub.on("end", () => {
    log.warn('Redis subscriber connection ended');
    metrics.updateRedisStatus('subscriber', false);
  });
}

// ============================================================
//  ORDER HANDLER
// ============================================================
function handleOrderEvent(io, data) {
  try {
    const { event, branchId, orderId } = data;

    if (branchId) {
      const room = `branch_${branchId}:order`;
      io.to(room).emit(event || 'order:update', data);
      log.debug('Order event emitted', { room, event });
      metrics.trackBranchEvent(branchId);
    }

    if (orderId) {
      const room = `order:${orderId}`;
      io.to(room).emit(event || 'order:update', data);
      log.debug('Order event emitted', { room, event });
    }
  } catch (err) {
    log.error('Error in handleOrderEvent', { error: err.message });
    metrics.trackSocketError('order_event_handler_error');
  }
}

// ============================================================
//  KDS HANDLER
// ============================================================
function handleKDSEvent(io, data) {
  try {
    const { event, branchId, orderId } = data;

    if (!branchId) {
      log.warn('KDS Event missing branchId', { event, orderId });
      return;
    }

    const room = `branch_${branchId}:kds`;

    if (event === "item-completed") {
      io.to(room).emit("item-completed", data);
      log.info('KDS item completed', { room, orderId });
    } else if (event === "order-completed") {
      io.to(room).emit("order-completed", data);
      log.info('KDS order completed', { room, orderId });
    } else {
      io.to(room).emit(event || 'kds:update', data);
      log.debug('KDS event emitted', { room, event });
    }
    
    metrics.trackBranchEvent(branchId);

    if (orderId) {
      const orderRoom = `order:${orderId}`;
      io.to(orderRoom).emit(event || 'kds:update', data);
    }
  } catch (err) {
    log.error('Error in handleKDSEvent', { error: err.message });
    metrics.trackSocketError('kds_event_handler_error');
  }
}

// ============================================================
//  NOTIFICATION HANDLER
// ============================================================
function handleNotificationEvent(io, data) {
  try {
    const { event, branchId, userId } = data;

    if (branchId) {
      const room = `branch_${branchId}:notification`;
      io.to(room).emit(event || 'notification', data);
      log.debug('Notification emitted to branch', { room });
      metrics.trackBranchEvent(branchId);
    }

    if (userId) {
      const room = `user:${userId}`;
      io.to(room).emit(event || 'notification', data);
      log.debug('Notification emitted to user', { room });
    }
  } catch (err) {
    log.error('Error in handleNotificationEvent', { error: err.message });
    metrics.trackSocketError('notification_event_handler_error');
  }
}

// ============================================================
//  KITCHEN HANDLER
// ============================================================
function handleKitchenEvent(io, data) {
  try {
    const { event, branchId } = data;

    if (branchId) {
      const room = `branch_${branchId}:kitchen`;
      io.to(room).emit(event || 'kitchen:update', data);
      log.debug('Kitchen event emitted', { room, event });
      metrics.trackBranchEvent(branchId);
    }
  } catch (err) {
    log.error('Error in handleKitchenEvent', { error: err.message });
    metrics.trackSocketError('kitchen_event_handler_error');
  }
}

// ============================================================
//  BILLING HANDLER
// ============================================================
function handleBillingEvent(io, data) {
  try {
    const { event, branchId, orderId } = data;

    if (branchId) {
      const room = `branch_${branchId}:billing`;
      io.to(room).emit(event || 'billing:update', data);
      log.debug('Billing event emitted to branch', { room, event });
      metrics.trackBranchEvent(branchId);
    }

    if (orderId) {
      const room = `order:${orderId}`;
      io.to(room).emit(event || 'billing:update', data);
      log.debug('Billing event emitted to order', { room });
    }
  } catch (err) {
    log.error('Error in handleBillingEvent', { error: err.message });
    metrics.trackSocketError('billing_event_handler_error');
  }
}

// ============================================================
//  STAFF HANDLER
// ============================================================
function handleStaffEvent(io, data) {
  try {
    const { event, branchId } = data;

    const room = branchId
      ? `branch_${branchId}:staff_management`
      : `staff_management`;

    io.to(room).emit(event || "staff:update", data);
    log.debug('Staff event emitted', { room, event });
    
    if (branchId) {
      metrics.trackBranchEvent(branchId);
    }
  } catch (err) {
    log.error('Error in handleStaffEvent', { error: err.message });
    metrics.trackSocketError('staff_event_handler_error');
  }
}

// ============================================================
//  BRANCH STATUS HANDLER
// ============================================================
function handleBranchStatusEvent(io, data) {
  try {
    const { event, branchId, status } = data;

    if (branchId) {
      const room = `branch_${branchId}:status`;
      io.to(room).emit(event || 'branch:status', data);
      log.info('Branch status event emitted', { room, event, status });
      metrics.trackBranchEvent(branchId);
    }

    const globalRoom = 'all_branches:status';
    io.to(globalRoom).emit(event || 'branch:status', data);
  } catch (err) {
    log.error('Error in handleBranchStatusEvent', { error: err.message });
    metrics.trackSocketError('branch_status_event_handler_error');
  }
}

// ============================================================
//  PRINTING HANDLER
// ============================================================
function handlePrintingEvent(io, data) {
  try {
    const { event, branchId, id, printerId, orderId, jobId } = data;

    if (!branchId || !id) {
      log.warn('Printing event dropped', { 
        reason: 'Missing branchId or userId', 
        branchId, 
        id 
      });
      return;
    }

    const printingRoom = `branch_${branchId}:user_${id}:printing`;
    io.to(printingRoom).emit(event || 'print:update', data);
    log.info('Printing event emitted', { room: printingRoom, event });
    
    metrics.trackBranchEvent(branchId);

    if (printerId) {
      io.to(`printer:${printerId}`).emit(event || 'print:update', data);
    }

    if (orderId) {
      io.to(`order:${orderId}`).emit(event || 'print:update', data);
    }

    if (jobId) {
      io.to(`print_job:${jobId}`).emit(event || 'print:update', data);
    }
  } catch (err) {
    log.error('Error in handlePrintingEvent', { error: err.message });
    metrics.trackSocketError('printing_event_handler_error');
  }
}

// ============================================================
//  RAZORPAY HANDLER
// ============================================================
function handleRazorpayEvent(io, data) {
  try {
    const { event, orderId } = data;

    if (orderId) {
      const room = `init_data:order_${orderId}`;
      io.to(room).emit(event || 'razorpay:update', data);
      log.info('Razorpay event emitted', { room, event, orderId });
    }
  } catch (err) {
    log.error('Error in handleRazorpayEvent', { error: err.message });
    metrics.trackSocketError('razorpay_event_handler_error');
  }
}
// import { redisPub } from "../conf/redis.js";
// import { log } from "../utility/winston-loger-realtime.js";

// export default function subscribers(redisSub, io) {
//   const channels = [
//     'ORDER_EVENT',
//     'KDS_EVENT',
//     'NOTIFICATION_EVENT',
//     'KITCHEN_EVENT',
//     'BILLING_EVENT',
//     'STAFF_EVENT',
//     'BRANCH_STATUS_EVENT',
//     'PRINTING_EVENT',
//     'RAZORPAY_EVENT'
//   ];

//   redisSub.subscribe(...channels, (err) => {
//     if (err) {
//       log.error('Redis subscribe error', { error: err.message, channels });
//     } else {
//       log.info('Redis subscribed to channels', { channels });
//     }
//   });

//   redisSub.on("message", (channel, msg) => {
//     try {
//       const data = JSON.parse(msg);
//       log.redisEvent(channel, { dataKeys: Object.keys(data) });

//       switch (channel) {
//         case 'ORDER_EVENT':
//           handleOrderEvent(io, data);
//           break;

//         case 'KDS_EVENT':
//           handleKDSEvent(io, data);
//           break;

//         case 'NOTIFICATION_EVENT':
//           handleNotificationEvent(io, data);
//           break;

//         case 'KITCHEN_EVENT':
//           handleKitchenEvent(io, data);
//           break;

//         case 'BILLING_EVENT':
//           handleBillingEvent(io, data);
//           break;

//         case 'STAFF_EVENT':
//           handleStaffEvent(io, data);
//           break;

//         case 'BRANCH_STATUS_EVENT':
//           handleBranchStatusEvent(io, data);
//           break;

//         case 'PRINTING_EVENT':
//           handlePrintingEvent(io, data);
//           break;

//         case 'RAZORPAY_EVENT':
//           handleRazorpayEvent(io, data);
//           break;

//         default:
//           log.warn('Unknown Redis channel', { channel });
//       }
//     } catch (error) {
//       log.error('Error parsing Redis message', { 
//         channel, 
//         error: error.message,
//         message: msg?.substring(0, 100) 
//       });
//     }
//   });

//   redisSub.on("error", (err) => {
//     log.error('Redis subscriber error', { error: err.message });
//   });
// }

// // ============================================================
// //  ORDER HANDLER
// // ============================================================
// function handleOrderEvent(io, data) {
//   try {
//     const { event, branchId, orderId } = data;

//     if (branchId) {
//       const room = `branch_${branchId}:order`;
//       io.to(room).emit(event || 'order:update', data);
//       log.debug('Order event emitted', { room, event });
//     }

//     if (orderId) {
//       const room = `order:${orderId}`;
//       io.to(room).emit(event || 'order:update', data);
//       log.debug('Order event emitted', { room, event });
//     }
//   } catch (err) {
//     log.error('Error in handleOrderEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  KDS HANDLER
// // ============================================================
// function handleKDSEvent(io, data) {
//   try {
//     const { event, branchId, orderId } = data;

//     if (!branchId) {
//       log.warn('KDS Event missing branchId', { event, orderId });
//       return;
//     }

//     const room = `branch_${branchId}:kds`;

//     if (event === "item-completed") {
//       io.to(room).emit("item-completed", data);
//       log.info('KDS item completed', { room, orderId });
//     } else if (event === "order-completed") {
//       io.to(room).emit("order-completed", data);
//       log.info('KDS order completed', { room, orderId });
//     } else {
//       io.to(room).emit(event || 'kds:update', data);
//       log.debug('KDS event emitted', { room, event });
//     }

//     if (orderId) {
//       const orderRoom = `order:${orderId}`;
//       io.to(orderRoom).emit(event || 'kds:update', data);
//     }
//   } catch (err) {
//     log.error('Error in handleKDSEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  NOTIFICATION HANDLER
// // ============================================================
// function handleNotificationEvent(io, data) {
//   try {
//     const { event, branchId, userId } = data;

//     if (branchId) {
//       const room = `branch_${branchId}:notification`;
//       io.to(room).emit(event || 'notification', data);
//       log.debug('Notification emitted to branch', { room });
//     }

//     if (userId) {
//       const room = `user:${userId}`;
//       io.to(room).emit(event || 'notification', data);
//       log.debug('Notification emitted to user', { room });
//     }
//   } catch (err) {
//     log.error('Error in handleNotificationEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  KITCHEN HANDLER
// // ============================================================
// function handleKitchenEvent(io, data) {
//   try {
//     const { event, branchId } = data;

//     if (branchId) {
//       const room = `branch_${branchId}:kitchen`;
//       io.to(room).emit(event || 'kitchen:update', data);
//       log.debug('Kitchen event emitted', { room, event });
//     }
//   } catch (err) {
//     log.error('Error in handleKitchenEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  BILLING HANDLER
// // ============================================================
// function handleBillingEvent(io, data) {
//   try {
//     const { event, branchId, orderId } = data;

//     if (branchId) {
//       const room = `branch_${branchId}:billing`;
//       io.to(room).emit(event || 'billing:update', data);
//       log.debug('Billing event emitted to branch', { room, event });
//     }

//     if (orderId) {
//       const room = `order:${orderId}`;
//       io.to(room).emit(event || 'billing:update', data);
//       log.debug('Billing event emitted to order', { room });
//     }
//   } catch (err) {
//     log.error('Error in handleBillingEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  STAFF HANDLER
// // ============================================================
// function handleStaffEvent(io, data) {
//   try {
//     const { event, branchId } = data;

//     const room = branchId
//       ? `branch_${branchId}:staff_management`
//       : `staff_management`;

//     io.to(room).emit(event || "staff:update", data);
//     log.debug('Staff event emitted', { room, event });
//   } catch (err) {
//     log.error('Error in handleStaffEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  BRANCH STATUS HANDLER
// // ============================================================
// function handleBranchStatusEvent(io, data) {
//   try {
//     const { event, branchId, status } = data;

//     if (branchId) {
//       const room = `branch_${branchId}:status`;
//       io.to(room).emit(event || 'branch:status', data);
//       log.info('Branch status event emitted', { room, event, status });
//     }

//     const globalRoom = 'all_branches:status';
//     io.to(globalRoom).emit(event || 'branch:status', data);
//   } catch (err) {
//     log.error('Error in handleBranchStatusEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  PRINTING HANDLER
// // ============================================================
// function handlePrintingEvent(io, data) {
//   try {
//     const { event, branchId, id, printerId, orderId, jobId } = data;

//     if (!branchId || !id) {
//       log.warn('Printing event dropped', { 
//         reason: 'Missing branchId or userId', 
//         branchId, 
//         id 
//       });
//       return;
//     }

//     const printingRoom = `branch_${branchId}:user_${id}:printing`;
//     io.to(printingRoom).emit(event || 'print:update', data);
//     log.info('Printing event emitted', { room: printingRoom, event });

//     if (printerId) {
//       io.to(`printer:${printerId}`).emit(event || 'print:update', data);
//     }

//     if (orderId) {
//       io.to(`order:${orderId}`).emit(event || 'print:update', data);
//     }

//     if (jobId) {
//       io.to(`print_job:${jobId}`).emit(event || 'print:update', data);
//     }
//   } catch (err) {
//     log.error('Error in handlePrintingEvent', { error: err.message });
//   }
// }

// // ============================================================
// //  RAZORPAY HANDLER
// // ============================================================
// async function handleRazorpayEvent(io, data) {
//   try {
//     const { event, orderId } = data;

//     if (!orderId) {
//       log.warn('Razorpay event dropped', { reason: 'Missing orderId' });
//       return;
//     }

//     const initDataRoom = `init_data:order_${orderId}`;
//     const redisKey = `razor_init_data:${orderId}`;

//     try {
//       await redisPub.setex(redisKey, 60, JSON.stringify(data));
//       io.to(initDataRoom).emit(event || 'razorpay:update', data);
      
//       log.info('Razorpay event processed', { 
//         room: initDataRoom, 
//         event, 
//         redisKey,
//         ttl: 60 
//       });
//     } catch (err) {
//       log.error('Razorpay Redis storage failed', { 
//         redisKey, 
//         error: err.message 
//       });
//       io.to(initDataRoom).emit(event || 'razorpay:update', data);
//     }
//   } catch (err) {
//     log.error('Error in handleRazorpayEvent', { error: err.message });
//   }
// }
// import { redisPub } from "../conf/redis.js";

// export default function subscribers(redisSub, io) {
//   const channels = [
//     'ORDER_EVENT',
//     'KDS_EVENT',
//     'NOTIFICATION_EVENT',
//     'KITCHEN_EVENT',
//     'BILLING_EVENT',
//     'STAFF_EVENT',
//     'BRANCH_STATUS_EVENT',
//     'PRINTING_EVENT',
//     'RAZORPAY_EVENT'
//   ];

//   redisSub.subscribe(...channels, (err) => {
//     if (err) {
//       console.error("❌ Redis subscribe error:", err);
//     } else {
//       console.log(`📡 Subscribed to channels: ${channels.join(', ')}`);
//     }
//   });

//   redisSub.on("message", (channel, msg) => {
//     console.log(`📨 Message on channel: ${channel}`);
    
//     try {
//       const data = JSON.parse(msg);

//       switch (channel) {
//         case 'ORDER_EVENT':
//           handleOrderEvent(io, data);
//           break;

//         case 'KDS_EVENT':
//           handleKDSEvent(io, data);
//           break;

//         case 'NOTIFICATION_EVENT':
//           handleNotificationEvent(io, data);
//           break;

//         case 'KITCHEN_EVENT':
//           handleKitchenEvent(io, data);
//           break;

//         case 'BILLING_EVENT':
//           handleBillingEvent(io, data);
//           break;

//         case 'STAFF_EVENT':
//           handleStaffEvent(io, data);
//           break;

//         case 'BRANCH_STATUS_EVENT':
//           handleBranchStatusEvent(io, data);
//           break;

//         case 'PRINTING_EVENT':
//           handlePrintingEvent(io, data);
//           break;

//         case 'RAZORPAY_EVENT':
//           handleRazorpayEvent(io, data);
//           break;

//         default:
//           console.log(`⚠️ Unknown channel: ${channel}`);
//       }
//     } catch (error) {
//       console.error("❌ Error parsing message:", error);
//     }
//   });

//   redisSub.on("error", (err) => {
//     console.error("❌ Redis error:", err);
//   });
// }

// // ============================================================
// //  ORDER HANDLER
// // ============================================================
// function handleOrderEvent(io, data) {
//   const { event, branchId, orderId } = data;

//   if (branchId) {
//     const room = `branch_${branchId}:order`;
//     io.to(room).emit(event || 'order:update', data);
//     console.log(`✅ ORDER → ${room}, Event: ${event}`);
//   }

//   if (orderId) {
//     const room = `order:${orderId}`;
//     io.to(room).emit(event || 'order:update', data);
//     console.log(`✅ ORDER → ${room}, Event: ${event}`);
//   }
// }

// // ============================================================
// //  KDS HANDLER
// // ============================================================
// function handleKDSEvent(io, data) {
//   const { event, branchId, orderId } = data;

//   if (!branchId) {
//     console.warn("⚠️ KDS Event missing branchId:", data);
//     return;
//   }

//   const room = `branch_${branchId}:kds`;

//   if (event === "item-completed") {
//     io.to(room).emit("item-completed", data);
//     console.log(`✅ KDS → ${room} - Item Completed for Order: ${orderId}`);
//   } else if (event === "order-completed") {
//     io.to(room).emit("order-completed", data);
//     console.log(`🎉 KDS → ${room} - Order Completed, Removing: ${orderId}`);
//   } else {
//     io.to(room).emit(event || 'kds:update', data);
//     console.log(`✅ KDS → ${room}, Event: ${event || 'kds:update'}`);
//   }

//   if (orderId) {
//     const orderRoom = `order:${orderId}`;
//     io.to(orderRoom).emit(event || 'kds:update', data);
//     console.log(`✅ KDS → ${orderRoom}`);
//   }
// }

// // ============================================================
// //  NOTIFICATION HANDLER
// // ============================================================
// function handleNotificationEvent(io, data) {
//   const { event, branchId, userId } = data;

//   if (branchId) {
//     const room = `branch_${branchId}:notification`;
//     io.to(room).emit(event || 'notification', data);
//     console.log(`✅ NOTIFICATION → ${room}`);
//   }

//   if (userId) {
//     const room = `user:${userId}`;
//     io.to(room).emit(event || 'notification', data);
//     console.log(`✅ NOTIFICATION → ${room}`);
//   }
// }

// // ============================================================
// //  KITCHEN HANDLER
// // ============================================================
// function handleKitchenEvent(io, data) {
//   const { event, branchId } = data;

//   if (branchId) {
//     const room = `branch_${branchId}:kitchen`;
//     io.to(room).emit(event || 'kitchen:update', data);
//     console.log(`✅ KITCHEN → ${room}, Event: ${event}`);
//   }
// }

// // ============================================================
// //  BILLING HANDLER
// // ============================================================
// function handleBillingEvent(io, data) {
//   const { event, branchId, orderId } = data;

//   if (branchId) {
//     const room = `branch_${branchId}:billing`;
//     io.to(room).emit(event || 'billing:update', data);
//     console.log(`✅ BILLING → ${room}, Event: ${event}`);
//   }

//   if (orderId) {
//     const room = `order:${orderId}`;
//     io.to(room).emit(event || 'billing:update', data);
//     console.log(`✅ BILLING → ${room}`);
//   }
// }

// // ============================================================
// //  STAFF HANDLER
// // ============================================================
// function handleStaffEvent(io, data) {
//   const { event, branchId } = data;

//   const room = branchId
//     ? `branch_${branchId}:staff_management`
//     : `staff_management`;

//   io.to(room).emit(event || "staff:update", data);
//   console.log(`✅ STAFF → ${room}, Event: ${event}`);
// }

// // ============================================================
// //  BRANCH STATUS HANDLER
// // ============================================================
// function handleBranchStatusEvent(io, data) {
//   const { event, branchId, status } = data;

//   if (branchId) {
//     const room = `branch_${branchId}:status`;
//     io.to(room).emit(event || 'branch:status', data);
//     console.log(`✅ BRANCH_STATUS → ${room}, Event: ${event}, Status: ${status}`);
//   }

//   const globalRoom = 'all_branches:status';
//   io.to(globalRoom).emit(event || 'branch:status', data);
//   console.log(`✅ BRANCH_STATUS → ${globalRoom}, Event: ${event}`);
// }

// // ============================================================
// //  🖨️ PRINTING HANDLER
// // ============================================================
// function handlePrintingEvent(io, data) {
//   const { event, branchId, id, printerId, orderId, jobId } = data;

//   if (!branchId || !id) {
//     console.warn("❌ PRINTING_EVENT DROPPED (branchId & userId required)", data);
//     return;
//   }

//   const printingRoom = `branch_${branchId}:user_${id}:printing`;
//   io.to(printingRoom).emit(event || 'print:update', data);
//   console.log(`✅ PRINTING → ${printingRoom}, Event: ${event}`);

//   if (printerId) {
//     io.to(`printer:${printerId}`).emit(event || 'print:update', data);
//   }

//   if (orderId) {
//     io.to(`order:${orderId}`).emit(event || 'print:update', data);
//   }

//   if (jobId) {
//     io.to(`print_job:${jobId}`).emit(event || 'print:update', data);
//   }
// }

// // ============================================================
// //  💳 RAZORPAY HANDLER (NEW - WITH REDIS STORAGE)
// // ============================================================
// async function handleRazorpayEvent(io, data) {
//   const { event, orderId } = data;

//   if (!orderId) {
//     console.warn("❌ RAZORPAY_EVENT DROPPED (orderId required)", data);
//     return;
//   }

//   const initDataRoom = `init_data:order_${orderId}`;
//   const redisKey = `razor_init_data:${orderId}`;

//   try {
//     // ✅ Store in Redis (1 minute TTL)
//     await redisPub.setex(redisKey, 60, JSON.stringify(data));
    
//     // ✅ Emit to Socket room
//     io.to(initDataRoom).emit(event || 'razorpay:update', data);
    
//     console.log(`✅ RAZORPAY → ${initDataRoom}, Event: ${event}`);
//     console.log(`💾 RAZORPAY → Stored in Redis: ${redisKey} (60s TTL)`);
//   } catch (err) {
//     console.error("❌ RAZORPAY_EVENT - Redis storage failed:", err.message);
    
//     // Still emit even if storage fails
//     io.to(initDataRoom).emit(event || 'razorpay:update', data);
//     console.log(`⚠️ RAZORPAY → ${initDataRoom} (emitted without storage)`);
//   }
// }

// // // ==============================
// // //  SUBSCRIBERS.JS (UPDATED WITH RAZORPAY EVENT)
// // // ==============================
// // export default function subscribers(redisSub, io) {

// //   const channels = [
// //     'ORDER_EVENT',
// //     'KDS_EVENT',
// //     'NOTIFICATION_EVENT',
// //     'KITCHEN_EVENT',
// //     'BILLING_EVENT',
// //     'STAFF_EVENT',
// //     'BRANCH_STATUS_EVENT',
// //     'PRINTING_EVENT',
// //     'RAZORPAY_EVENT'  // ✅ NEW
// //   ];

// //   redisSub.subscribe(...channels, (err) => {
// //     if (err) {
// //       console.error("❌ Redis subscribe error:", err);
// //     } else {
// //       console.log(`📡 Subscribed to channels: ${channels.join(', ')}`);
// //     }
// //   });

// //   redisSub.on("message", (channel, msg) => {
// //     console.log(`📨 Message on channel: ${channel}`);
    
// //     try {
// //       const data = JSON.parse(msg);

// //       switch (channel) {
// //         case 'ORDER_EVENT':
// //           handleOrderEvent(io, data);
// //           break;

// //         case 'KDS_EVENT':
// //           handleKDSEvent(io, data);
// //           break;

// //         case 'NOTIFICATION_EVENT':
// //           handleNotificationEvent(io, data);
// //           break;

// //         case 'KITCHEN_EVENT':
// //           handleKitchenEvent(io, data);
// //           break;

// //         case 'BILLING_EVENT':
// //           handleBillingEvent(io, data);
// //           break;

// //         case 'STAFF_EVENT':
// //           handleStaffEvent(io, data);
// //           break;

// //         case 'BRANCH_STATUS_EVENT':
// //           handleBranchStatusEvent(io, data);
// //           break;

// //         case 'PRINTING_EVENT':
// //           handlePrintingEvent(io, data);
// //           break;

// //         case 'RAZORPAY_EVENT':  // ✅ NEW
// //           handleRazorpayEvent(io, data);
// //           break;

// //         default:
// //           console.log(`⚠️ Unknown channel: ${channel}`);
// //       }
// //     } catch (error) {
// //       console.error("❌ Error parsing message:", error);
// //     }
// //   });

// //   redisSub.on("error", (err) => {
// //     console.error("❌ Redis error:", err);
// //   });
// // }


// // // ============================================================
// // //  ORDER HANDLER
// // // ============================================================
// // function handleOrderEvent(io, data) {
// //   const { event, branchId, orderId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:order`;
// //     io.to(room).emit(event || 'order:update', data);
// //     console.log(`✅ ORDER → ${room}, Event: ${event}`);
// //   }

// //   if (orderId) {
// //     const room = `order:${orderId}`;
// //     io.to(room).emit(event || 'order:update', data);
// //     console.log(`✅ ORDER → ${room}, Event: ${event}`);
// //   }
// // }


// // // ============================================================
// // //  UPDATED KDS HANDLER (ITEM COMPLETED + ORDER COMPLETED)
// // // ============================================================
// // function handleKDSEvent(io, data) {
// //   const { event, branchId, orderId } = data;

// //   if (!branchId) {
// //     console.warn("⚠️ KDS Event missing branchId:", data);
// //     return;
// //   }

// //   const room = `branch_${branchId}:kds`;

// //   // 🔹 ITEM COMPLETED - Update progress
// //   if (event === "item-completed") {
// //     io.to(room).emit("item-completed", data);
// //     console.log(`✅ KDS → ${room} - Item Completed for Order: ${orderId}`);
// //   }
  
// //   // 🎉 ORDER COMPLETED - Remove from KDS
// //   else if (event === "order-completed") {
// //     io.to(room).emit("order-completed", data);
// //     console.log(`🎉 KDS → ${room} - Order Completed, Removing: ${orderId}`);
// //   }
  
// //   // 🔥 NEW ORDER or other KDS updates
// //   else {
// //     io.to(room).emit(event || 'kds:update', data);
// //     console.log(`✅ KDS → ${room}, Event: ${event || 'kds:update'}`);
// //   }

// //   // Also emit to order-specific room if needed
// //   if (orderId) {
// //     const orderRoom = `order:${orderId}`;
// //     io.to(orderRoom).emit(event || 'kds:update', data);
// //     console.log(`✅ KDS → ${orderRoom}`);
// //   }
// // }


// // // ============================================================
// // //  NOTIFICATION HANDLER
// // // ============================================================
// // function handleNotificationEvent(io, data) {
// //   const { event, branchId, userId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:notification`;
// //     io.to(room).emit(event || 'notification', data);
// //     console.log(`✅ NOTIFICATION → ${room}`);
// //   }

// //   if (userId) {
// //     const room = `user:${userId}`;
// //     io.to(room).emit(event || 'notification', data);
// //     console.log(`✅ NOTIFICATION → ${room}`);
// //   }
// // }


// // // ============================================================
// // //  KITCHEN HANDLER
// // // ============================================================
// // function handleKitchenEvent(io, data) {
// //   const { event, branchId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:kitchen`;
// //     io.to(room).emit(event || 'kitchen:update', data);
// //     console.log(`✅ KITCHEN → ${room}, Event: ${event}`);
// //   }
// // }


// // // ============================================================
// // //  BILLING HANDLER
// // // ============================================================
// // function handleBillingEvent(io, data) {
// //   const { event, branchId, orderId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:billing`;
// //     io.to(room).emit(event || 'billing:update', data);
// //     console.log(`✅ BILLING → ${room}, Event: ${event}`);
// //   }

// //   if (orderId) {
// //     const room = `order:${orderId}`;
// //     io.to(room).emit(event || 'billing:update', data);
// //     console.log(`✅ BILLING → ${room}`);
// //   }
// // }


// // // ============================================================
// // //  STAFF HANDLER
// // // ============================================================
// // function handleStaffEvent(io, data) {
// //   const { event, branchId } = data;

// //   const room = branchId
// //     ? `branch_${branchId}:staff_management`
// //     : `staff_management`;

// //   io.to(room).emit(event || "staff:update", data);
// //   console.log(`✅ STAFF → ${room}, Event: ${event}`);
// // }


// // // ============================================================
// // //  BRANCH STATUS HANDLER
// // // ============================================================
// // function handleBranchStatusEvent(io, data) {
// //   const { event, branchId, status } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:status`;
// //     io.to(room).emit(event || 'branch:status', data);
// //     console.log(`✅ BRANCH_STATUS → ${room}, Event: ${event}, Status: ${status}`);
// //   }

// //   const globalRoom = 'all_branches:status';
// //   io.to(globalRoom).emit(event || 'branch:status', data);
// //   console.log(`✅ BRANCH_STATUS → ${globalRoom}, Event: ${event}`);
// // }


// // // ============================================================
// // //  🖨️ PRINTING HANDLER (STRICT: branchId + userId REQUIRED)
// // // ============================================================
// // function handlePrintingEvent(io, data) {
// //   const {
// //     event,
// //     branchId,
// //     id,  // ✅ This is userId from createdBy.id
// //     printerId,
// //     orderId,
// //     jobId
// //   } = data;

// //   // 🔒 HARD VALIDATION - Both branchId and id (userId) MUST be present
// //   if (!branchId || !id) {
// //     console.warn("❌ PRINTING_EVENT DROPPED (branchId & userId required)", data);
// //     return;
// //   }

// //   // ✅ Combined room: branch + user (BOTH REQUIRED)
// //   const printingRoom = `branch_${branchId}:user_${id}:printing`;
// //   io.to(printingRoom).emit(event || 'print:update', data);
// //   console.log(`✅ PRINTING → ${printingRoom}, Event: ${event}`);

// //   // Optional: Emit to other rooms if needed
// //   if (printerId) {
// //     io.to(`printer:${printerId}`).emit(event || 'print:update', data);
// //   }

// //   if (orderId) {
// //     io.to(`order:${orderId}`).emit(event || 'print:update', data);
// //   }

// //   if (jobId) {
// //     io.to(`print_job:${jobId}`).emit(event || 'print:update', data);
// //   }
// // }


// // // ============================================================
// // //  💳 RAZORPAY HANDLER (orderId REQUIRED)
// // // ============================================================
// // function handleRazorpayEvent(io, data) {
// //   const { event, orderId } = data;

// //   // 🔒 VALIDATION - orderId MUST be present
// //   if (!orderId) {
// //     console.warn("❌ RAZORPAY_EVENT DROPPED (orderId required)", data);
// //     return;
// //   }

// //   // ✅ Init data room with orderId
// //   const initDataRoom = `init_data:order_${orderId}`;
// //   io.to(initDataRoom).emit(event || 'razorpay:update', data);
// //   console.log(`✅ RAZORPAY → ${initDataRoom}, Event: ${event}`);
// // }

// // // ==============================
// // //  SUBSCRIBERS.JS (UPDATED WITH PRINTING EVENT)
// // // ==============================
// // export default function subscribers(redisSub, io) {

// //   const channels = [
// //     'ORDER_EVENT',
// //     'KDS_EVENT',
// //     'NOTIFICATION_EVENT',
// //     'KITCHEN_EVENT',
// //     'BILLING_EVENT',
// //     'STAFF_EVENT',
// //     'BRANCH_STATUS_EVENT',
// //     'PRINTING_EVENT'  // ✅ NEW
// //   ];

// //   redisSub.subscribe(...channels, (err) => {
// //     if (err) {
// //       console.error("❌ Redis subscribe error:", err);
// //     } else {
// //       console.log(`📡 Subscribed to channels: ${channels.join(', ')}`);
// //     }
// //   });

// //   redisSub.on("message", (channel, msg) => {
// //     console.log(`📨 Message on channel: ${channel}`);
    
// //     try {
// //       const data = JSON.parse(msg);

// //       switch (channel) {
// //         case 'ORDER_EVENT':
// //           handleOrderEvent(io, data);
// //           break;

// //         case 'KDS_EVENT':
// //           handleKDSEvent(io, data);
// //           break;

// //         case 'NOTIFICATION_EVENT':
// //           handleNotificationEvent(io, data);
// //           break;

// //         case 'KITCHEN_EVENT':
// //           handleKitchenEvent(io, data);
// //           break;

// //         case 'BILLING_EVENT':
// //           handleBillingEvent(io, data);
// //           break;

// //         case 'STAFF_EVENT':
// //           handleStaffEvent(io, data);
// //           break;

// //         case 'BRANCH_STATUS_EVENT':
// //           handleBranchStatusEvent(io, data);
// //           break;

// //         case 'PRINTING_EVENT':  // ✅ NEW
// //           handlePrintingEvent(io, data);
// //           break;

// //         default:
// //           console.log(`⚠️ Unknown channel: ${channel}`);
// //       }
// //     } catch (error) {
// //       console.error("❌ Error parsing message:", error);
// //     }
// //   });

// //   redisSub.on("error", (err) => {
// //     console.error("❌ Redis error:", err);
// //   });
// // }


// // // ============================================================
// // //  ORDER HANDLER
// // // ============================================================
// // function handleOrderEvent(io, data) {
// //   const { event, branchId, orderId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:order`;
// //     io.to(room).emit(event || 'order:update', data);
// //     console.log(`✅ ORDER → ${room}, Event: ${event}`);
// //   }

// //   if (orderId) {
// //     const room = `order:${orderId}`;
// //     io.to(room).emit(event || 'order:update', data);
// //     console.log(`✅ ORDER → ${room}, Event: ${event}`);
// //   }
// // }


// // // ============================================================
// // //  🆕 UPDATED KDS HANDLER (ITEM COMPLETED + ORDER COMPLETED)
// // // ============================================================
// // function handleKDSEvent(io, data) {
// //   const { event, branchId, orderId } = data;

// //   if (!branchId) {
// //     console.warn("⚠️ KDS Event missing branchId:", data);
// //     return;
// //   }

// //   const room = `branch_${branchId}:kds`;

// //   // 🔹 ITEM COMPLETED - Update progress
// //   if (event === "item-completed") {
// //     io.to(room).emit("item-completed", data);
// //     console.log(`✅ KDS → ${room} - Item Completed for Order: ${orderId}`);
// //   }
  
// //   // 🎉 ORDER COMPLETED - Remove from KDS
// //   else if (event === "order-completed") {
// //     io.to(room).emit("order-completed", data);
// //     console.log(`🎉 KDS → ${room} - Order Completed, Removing: ${orderId}`);
// //   }
  
// //   // 🔥 NEW ORDER or other KDS updates
// //   else {
// //     io.to(room).emit(event || 'kds:update', data);
// //     console.log(`✅ KDS → ${room}, Event: ${event || 'kds:update'}`);
// //   }

// //   // Also emit to order-specific room if needed
// //   if (orderId) {
// //     const orderRoom = `order:${orderId}`;
// //     io.to(orderRoom).emit(event || 'kds:update', data);
// //     console.log(`✅ KDS → ${orderRoom}`);
// //   }
// // }


// // // ============================================================
// // //  NOTIFICATION HANDLER
// // // ============================================================
// // function handleNotificationEvent(io, data) {
// //   const { event, branchId, userId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:notification`;
// //     io.to(room).emit(event || 'notification', data);
// //     console.log(`✅ NOTIFICATION → ${room}`);
// //   }

// //   if (userId) {
// //     const room = `user:${userId}`;
// //     io.to(room).emit(event || 'notification', data);
// //     console.log(`✅ NOTIFICATION → ${room}`);
// //   }
// // }


// // // ============================================================
// // //  KITCHEN HANDLER
// // // ============================================================
// // function handleKitchenEvent(io, data) {
// //   const { event, branchId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:kitchen`;
// //     io.to(room).emit(event || 'kitchen:update', data);
// //     console.log(`✅ KITCHEN → ${room}, Event: ${event}`);
// //   }
// // }


// // // ============================================================
// // //  BILLING HANDLER
// // // ============================================================
// // function handleBillingEvent(io, data) {
// //   const { event, branchId, orderId } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:billing`;
// //     io.to(room).emit(event || 'billing:update', data);
// //     console.log(`✅ BILLING → ${room}, Event: ${event}`);
// //   }

// //   if (orderId) {
// //     const room = `order:${orderId}`;
// //     io.to(room).emit(event || 'billing:update', data);
// //     console.log(`✅ BILLING → ${room}`);
// //   }
// // }


// // // ============================================================
// // //  STAFF HANDLER
// // // ============================================================
// // function handleStaffEvent(io, data) {
// //   const { event, branchId } = data;

// //   const room = branchId
// //     ? `branch_${branchId}:staff_management`
// //     : `staff_management`;

// //   io.to(room).emit(event || "staff:update", data);
// //   console.log(`✅ STAFF → ${room}, Event: ${event}`);
// // }


// // // ============================================================
// // //  BRANCH STATUS HANDLER
// // // ============================================================
// // function handleBranchStatusEvent(io, data) {
// //   const { event, branchId, status } = data;

// //   if (branchId) {
// //     const room = `branch_${branchId}:status`;
// //     io.to(room).emit(event || 'branch:status', data);
// //     console.log(`✅ BRANCH_STATUS → ${room}, Event: ${event}, Status: ${status}`);
// //   }

// //   const globalRoom = 'all_branches:status';
// //   io.to(globalRoom).emit(event || 'branch:status', data);
// //   console.log(`✅ BRANCH_STATUS → ${globalRoom}, Event: ${event}`);
// // }



// // // ============================================================
// // //  🖨️ PRINTING HANDLER (STRICT: branchId + userId REQUIRED)
// // // ============================================================
// // function handlePrintingEvent(io, data) {
// //   const {
// //     event,
// //     branchId,
// //     id,  // ✅ This is userId from createdBy.id
// //     printerId,
// //     orderId,
// //     jobId
// //   } = data;

// //   // 🔒 HARD VALIDATION - Both branchId and id (userId) MUST be present
// //   if (!branchId || !id) {
// //     console.warn("❌ PRINTING_EVENT DROPPED (branchId & userId required)", data);
// //     return;
// //   }

// //   // ✅ Combined room: branch + user (BOTH REQUIRED)
// //   const printingRoom = `branch_${branchId}:user_${id}:printing`;
// //   io.to(printingRoom).emit(event || 'print:update', data);
// //   console.log(`✅ PRINTING → ${printingRoom}, Event: ${event}`);

// //   // Optional: Emit to other rooms if needed
// //   if (printerId) {
// //     io.to(`printer:${printerId}`).emit(event || 'print:update', data);
// //   }

// //   if (orderId) {
// //     io.to(`order:${orderId}`).emit(event || 'print:update', data);
// //   }

// //   if (jobId) {
// //     io.to(`print_job:${jobId}`).emit(event || 'print:update', data);
// //   }
// // }




