// worker/bill-notification-worker.js

import crypto from "crypto";
import { billNotificationQueue } from "../queue/bill-notification.js";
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
billNotificationQueue.process(async (job) => {
  const { orderId, customerPhone, billId, serveType, branchName } = job.data;

  log.info("BILL_NOTIFICATION_JOB_STARTED", {
    jobId: job.id,
    orderId,
    billId
  });

  try {
    // Decrypt phone
    const actualPhone = decryptPhone(customerPhone);
    
    // Build bill URL
    const billUrl = `http://localhost:4004/download-bill/${billId}`;

    // Create message
    const message = `Dear Guest,

Your ${serveType} service with Order ID: ${orderId} at ${branchName} via SwiftGo has been placed.


Thanks for opting our ${serveType} service at ${branchName}.

Get your bill at: ${billUrl}`;

    // Console log
    console.log(`📨 Message:\n${message}`);

    log.info("BILL_NOTIFICATION_PROCESSED", {
      jobId: job.id,
      orderId,
      billUrl,
      serveType,
      branchName
    });

    return { success: true, orderId };
  } catch (err) {
    log.error("BILL_NOTIFICATION_FAILED", {
      jobId: job.id,
      orderId,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
});


// // Worker processor
// billNotificationQueue.process(async (job) => {
//   const { orderId, customerPhone, billId } = job.data;

//   log.info("BILL_NOTIFICATION_JOB_STARTED", {
//     jobId: job.id,
//     orderId,
//     billId
//   });

//   try {
//     // Decrypt phone
//     const actualPhone = decryptPhone(customerPhone);
    
//     // Build bill URL
//     const billUrl = `http://localhost:4004/download-bill/${billId}`;

//     // Console log
//     console.log(`📱 Bill URL: ${billUrl}`);
//     console.log(`📞 Decrypted Phone: ${actualPhone}`);

//     log.info("BILL_NOTIFICATION_PROCESSED", {
//       jobId: job.id,
//       orderId,
//       billUrl,
//       phone: actualPhone
//     });

//     return { success: true, orderId };
//   } catch (err) {
//     log.error("BILL_NOTIFICATION_FAILED", {
//       jobId: job.id,
//       orderId,
//       errorType: err.constructor.name,
//       errorMessage: err.message
//     });
//     throw err;
//   }
// });

// log.info("BILL_NOTIFICATION_WORKER_INITIALIZED");