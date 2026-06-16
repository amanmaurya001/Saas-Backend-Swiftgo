// ===================================================================================================
// SAVED PENDING ORDER QUEUE - Production Ready
// ===================================================================================================

import Queue from "bull";
import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../conf/queue.js";
import { log } from "../utility/winston-log-order.js"; // Changed import
import { validateJobData, savedpendingorderSchema, checkJobDataSize, sanitizeJobData } from "../Validation/val-worker.js";

// ===================================
// QUEUE INITIALIZATION
// ===================================
export const savedpendingorderQueue = new Queue(queueSettings.savedpendingorder.name, {
  ...bullRedisConfig,
  defaultJobOptions,
  limiter: queueSettings.savedpendingorder.limiter,
});

// ===================================
// ADD JOB HELPER
// ===================================
export async function addSavedPendingOrderJob(paymentData, options = {}) {
  try {
    // Validate input
    const validation = validateJobData(paymentData, savedpendingorderSchema);
    if (!validation.isValid) {
      log.validation.failed("addSavedPendingOrderJob", validation.error, { paymentData });
      throw new Error(`Validation failed: ${validation.error}`);
    }

    // Check data size
    checkJobDataSize(paymentData, 100);

    // Sanitize data
    const sanitizedData = sanitizeJobData(validation.value);

    // Add job with options
    const job = await savedpendingorderQueue.add(sanitizedData, {
      jobId: `savedpendingorder-${paymentData.orderId}`,
      priority: options.priority || JobPriority.HIGH,
      delay: options.delay || 0,
      ...options,
    });

    log.info("Job added to queue", {
      event: "JOB_ADDED",
      queue: queueSettings.savedpendingorder.name,
      jobId: job.id,
      orderId: paymentData.orderId,
      amount: paymentData.amount,
    });

    return job;
  } catch (err) {
    log.error("Queue add error", {
      event: "QUEUE_ADD_ERROR",
      queue: queueSettings.savedpendingorder.name,
      error: err.message,
      stack: err.stack
    });
    throw err;
  }
}

// ===================================
// HEALTH CHECK
// ===================================
export async function getSavedPendingOrderQueueHealth() {
  const startTime = Date.now();
  
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      savedpendingorderQueue.getWaitingCount(),
      savedpendingorderQueue.getActiveCount(),
      savedpendingorderQueue.getCompletedCount(),
      savedpendingorderQueue.getFailedCount(),
      savedpendingorderQueue.getDelayedCount(),
    ]);

    const duration = Date.now() - startTime;
    log.performance("getSavedPendingOrderQueueHealth", duration);

    return {
      queue: queueSettings.savedpendingorder.name,
      status: "healthy",
      counts: { waiting, active, completed, failed, delayed },
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    log.error("Queue health check failed", {
      event: "HEALTH_CHECK_FAILED",
      queue: queueSettings.savedpendingorder.name,
      error: err.message
    });
    
    return {
      queue: queueSettings.savedpendingorder.name,
      status: "unhealthy",
      error: err.message,
      timestamp: new Date().toISOString(),
    };
  }
}

// ===================================
// EVENT LISTENERS
// ===================================
savedpendingorderQueue.on("ready", () => {
  log.info("Queue ready", { 
    event: "QUEUE_READY",
    queue: queueSettings.savedpendingorder.name 
  });
});

savedpendingorderQueue.on("error", (error) => {
  log.error("Queue error", {
    event: "QUEUE_ERROR",
    queue: queueSettings.savedpendingorder.name,
    error: error.message,
    stack: error.stack
  });
});

savedpendingorderQueue.on("failed", (job, err) => {
  log.error("Job failed", {
    event: "JOB_FAILED",
    queue: queueSettings.savedpendingorder.name,
    jobId: job.id,
    error: err.message,
    attempts: job.attemptsMade
  });
});

savedpendingorderQueue.on("completed", (job, result) => {
  log.info("Job completed", {
    event: "JOB_COMPLETED",
    queue: queueSettings.savedpendingorder.name,
    jobId: job.id,
    result
  });
});

savedpendingorderQueue.on("stalled", (job) => {
  log.warn("Job stalled", {
    event: "JOB_STALLED",
    queue: queueSettings.savedpendingorder.name,
    jobId: job.id,
    attempts: job.attemptsMade
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closeSavedPendingOrderQueue() {
  try {
    await savedpendingorderQueue.close();
    log.info("Queue closed", { 
      event: "QUEUE_CLOSED",
      queue: queueSettings.savedpendingorder.name 
    });
  } catch (err) {
    log.error("Queue close error", {
      event: "QUEUE_CLOSE_ERROR",
      queue: queueSettings.savedpendingorder.name,
      error: err.message
    });
  }
}

process.on("SIGTERM", closeSavedPendingOrderQueue);
process.on("SIGINT", closeSavedPendingOrderQueue);

log.info("Queue initialized", { 
  event: "QUEUE_INITIALIZED",
  queue: queueSettings.savedpendingorder.name 
});
// // ===================================================================================================
// // SAVED PENDING ORDER QUEUE - Production Ready
// // ===================================================================================================

// import Queue from "bull";
// import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../conf/queue.js";
// import { log } from "../utility/winston-log-worker.js";
// import { validateJobData, savedpendingorderSchema, checkJobDataSize, sanitizeJobData } from "../Validation/val-worker.js";

// // ===================================
// // QUEUE INITIALIZATION
// // ===================================
// export const savedpendingorderQueue = new Queue(queueSettings.savedpendingorder.name, {
//   ...bullRedisConfig,
//   defaultJobOptions,
//   limiter: queueSettings.savedpendingorder.limiter,
// });

// // ===================================
// // ADD JOB HELPER
// // ===================================
// export async function addSavedPendingOrderJob(paymentData, options = {}) {
//   try {
//     // Validate input
//     const validation = validateJobData(paymentData, savedpendingorderSchema);
//     if (!validation.isValid) {
//       throw new Error(`Validation failed: ${validation.error}`);
//     }

//     // Check data size
//     checkJobDataSize(paymentData, 100); // 100KB limit

//     // Sanitize data
//     const sanitizedData = sanitizeJobData(validation.value);

//     // Add job with options
//     const job = await savedpendingorderQueue.add(sanitizedData, {
//       jobId: `savedpendingorder-${paymentData.orderId}`, // Prevent duplicates
//       priority: options.priority || JobPriority.HIGH, // Payment jobs are high priority
//       delay: options.delay || 0,
//       ...options,
//     });

//     log.info("JOB_ADDED_TO_QUEUE", {
//       queue: queueSettings.savedpendingorder.name,
//       jobId: job.id,
//       orderId: paymentData.orderId,
//       amount: paymentData.amount,
//     });

//     return job;
//   } catch (err) {
//     log.error("QUEUE_ADD_ERROR", {
//       queue: queueSettings.savedpendingorder.name,
//       errorType: err.constructor.name,
//       errorMessage: err.message
//     });
//     throw err;
//   }
// }

// // ===================================
// // HEALTH CHECK
// // ===================================
// export async function getSavedPendingOrderQueueHealth() {
//   try {
//     const [waiting, active, completed, failed, delayed] = await Promise.all([
//       savedpendingorderQueue.getWaitingCount(),
//       savedpendingorderQueue.getActiveCount(),
//       savedpendingorderQueue.getCompletedCount(),
//       savedpendingorderQueue.getFailedCount(),
//       savedpendingorderQueue.getDelayedCount(),
//     ]);

//     return {
//       queue: queueSettings.savedpendingorder.name,
//       status: "healthy",
//       counts: { waiting, active, completed, failed, delayed },
//       timestamp: new Date().toISOString(),
//     };
//   } catch (err) {
//     return {
//       queue: queueSettings.savedpendingorder.name,
//       status: "unhealthy",
//       error: err.message,
//       timestamp: new Date().toISOString(),
//     };
//   }
// }

// // ===================================
// // EVENT LISTENERS
// // ===================================
// savedpendingorderQueue.on("ready", () => {
//   log.info("QUEUE_READY", { 
//     queue: queueSettings.savedpendingorder.name 
//   });
// });

// savedpendingorderQueue.on("error", (error) => {
//   log.error("QUEUE_ERROR", {
//     queue: queueSettings.savedpendingorder.name,
//     errorType: error.constructor.name,
//     errorMessage: error.message
//   });
// });

// savedpendingorderQueue.on("failed", (job, err) => {
//   log.error("JOB_FAILED", {
//     queue: queueSettings.savedpendingorder.name,
//     jobId: job.id,
//     errorType: err.constructor.name,
//     errorMessage: err.message,
//     attempts: job.attemptsMade
//   });
// });

// savedpendingorderQueue.on("completed", (job, result) => {
//   log.info("JOB_COMPLETED", {
//     queue: queueSettings.savedpendingorder.name,
//     jobId: job.id,
//     result
//   });
// });

// savedpendingorderQueue.on("stalled", (job) => {
//   log.warn("JOB_STALLED", {
//     queue: queueSettings.savedpendingorder.name,
//     jobId: job.id,
//     attempts: job.attemptsMade
//   });
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// export async function closeSavedPendingOrderQueue() {
//   try {
//     await savedpendingorderQueue.close();
//     log.info("QUEUE_CLOSED", { 
//       queue: queueSettings.savedpendingorder.name 
//     });
//   } catch (err) {
//     log.error("QUEUE_CLOSE_ERROR", {
//       queue: queueSettings.savedpendingorder.name,
//       errorType: err.constructor.name,
//       errorMessage: err.message
//     });
//   }
// }

// process.on("SIGTERM", closeSavedPendingOrderQueue);
// process.on("SIGINT", closeSavedPendingOrderQueue);

// log.info("QUEUE_INITIALIZED", { 
//   queue: queueSettings.savedpendingorder.name 
// });
