// worker/order-completion-worker.js

import crypto from "crypto";
import Order from "../models/mod-orders.js";
import { orderCompletionQueue } from "../queue/Order-completion.js";
import { log } from "../utility/winston-log-worker.js";

// Decrypt function
function decryptPhone(encryptedPhone) {
  if (!encryptedPhone) return null;
  
  const [ivHex, encrypted] = encryptedPhone.split(':');
  const algorithm = 'aes-256-cbc';
  const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, 'hex');
  const iv = Buffer.from(ivHex, 'hex');
  
  const decipher = crypto.createDecipheriv(algorithm, key, iv);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
}

// Worker processor
orderCompletionQueue.process(async (job) => {
  const { orderId } = job.data;

  log.info("ORDER_COMPLETION_JOB_STARTED", {
    jobId: job.id,
    orderId
  });

  try {
    // Fetch order from MongoDB
    const order = await Order.findOne({ orderId })
      .select('customerPhone branch.branchName')
      .lean();

    if (!order) {
      throw new Error(`Order ${orderId} not found`);
    }

    // Decrypt customer phone
    const actualPhone = decryptPhone(order.customerPhone);
    
    // Thank you message
    const message = `Thank you for ordering food from ${order.branch.branchName} via SwiftGo. Order successfully fulfilled of Order ID: ${orderId}`;

    // Console log
    console.log(message);
    console.log(`Phone: ${actualPhone}`);

    log.info("ORDER_COMPLETION_PROCESSED", {
      jobId: job.id,
      orderId,
      branchName: order.branch.branchName,
      phone: actualPhone
    });

    return { success: true, orderId };
  } catch (err) {
    log.error("ORDER_COMPLETION_FAILED", {
      jobId: job.id,
      orderId,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
});

log.info("ORDER_COMPLETION_WORKER_INITIALIZED");