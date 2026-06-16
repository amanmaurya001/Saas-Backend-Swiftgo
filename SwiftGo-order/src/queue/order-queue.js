// ===================================================================================================
// MAIN ORDER QUEUE - Production Ready
// ===================================================================================================

import Queue from "bull";
import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../conf/queue.js";
import { log } from "../utility/winston-log-order.js"; // Changed import
import { validateJobData, mainOrderSchema, checkJobDataSize, sanitizeJobData } from "../Validation/val-worker.js";

// ===================================
// QUEUE INITIALIZATION
// ===================================
export const mainOrderQueue = new Queue(queueSettings.mainOrder.name, {
  ...bullRedisConfig,
  defaultJobOptions,
  limiter: queueSettings.mainOrder.limiter,
});

// ===================================
// ADD JOB HELPER
// ===================================
export async function addMainOrderJob(orderData, options = {}) {
  try {
    // Validate input
    const validation = validateJobData(orderData, mainOrderSchema);
    if (!validation.isValid) {
      log.validation.failed("addMainOrderJob", validation.error, { orderData });
      throw new Error(`Validation failed: ${validation.error}`);
    }

    // Check data size
    checkJobDataSize(orderData, 100);

    // Sanitize data
    const sanitizedData = sanitizeJobData(validation.value);

    // Add job with options
    const job = await mainOrderQueue.add(sanitizedData, {
      jobId: `order-${orderData.orderId}`,
      priority: options.priority || JobPriority.NORMAL,
      delay: options.delay || 0,
      ...options,
    });

    log.info("Job added to queue", {
      event: "JOB_ADDED",
      queue: queueSettings.mainOrder.name,
      jobId: job.id,
      orderId: orderData.orderId,
      userId: orderData.userId,
    });

    return job;
  } catch (err) {
    log.error("Queue add error", {
      event: "QUEUE_ADD_ERROR",
      queue: queueSettings.mainOrder.name,
      error: err.message,
      stack: err.stack
    });
    throw err;
  }
}

// ===================================
// HEALTH CHECK
// ===================================
export async function getMainOrderQueueHealth() {
  const startTime = Date.now();
  
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      mainOrderQueue.getWaitingCount(),
      mainOrderQueue.getActiveCount(),
      mainOrderQueue.getCompletedCount(),
      mainOrderQueue.getFailedCount(),
      mainOrderQueue.getDelayedCount(),
    ]);

    const duration = Date.now() - startTime;
    log.performance("getMainOrderQueueHealth", duration);

    return {
      queue: queueSettings.mainOrder.name,
      status: "healthy",
      counts: { waiting, active, completed, failed, delayed },
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    log.error("Queue health check failed", {
      event: "HEALTH_CHECK_FAILED",
      queue: queueSettings.mainOrder.name,
      error: err.message
    });
    
    return {
      queue: queueSettings.mainOrder.name,
      status: "unhealthy",
      error: err.message,
      timestamp: new Date().toISOString(),
    };
  }
}

// ===================================
// EVENT LISTENERS
// ===================================
mainOrderQueue.on("ready", () => {
  log.info("Queue ready", { 
    event: "QUEUE_READY",
    queue: queueSettings.mainOrder.name 
  });
});

mainOrderQueue.on("error", (error) => {
  log.error("Queue error", {
    event: "QUEUE_ERROR",
    queue: queueSettings.mainOrder.name,
    error: error.message,
    stack: error.stack
  });
});

mainOrderQueue.on("failed", (job, err) => {
  log.error("Job failed", {
    event: "JOB_FAILED",
    queue: queueSettings.mainOrder.name,
    jobId: job.id,
    error: err.message,
    attempts: job.attemptsMade
  });
});

mainOrderQueue.on("completed", (job, result) => {
  log.info("Job completed", {
    event: "JOB_COMPLETED",
    queue: queueSettings.mainOrder.name,
    jobId: job.id,
    result
  });
});

mainOrderQueue.on("stalled", (job) => {
  log.warn("Job stalled", {
    event: "JOB_STALLED",
    queue: queueSettings.mainOrder.name,
    jobId: job.id,
    attempts: job.attemptsMade
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closeMainOrderQueue() {
  try {
    await mainOrderQueue.close();
    log.info("Queue closed", { 
      event: "QUEUE_CLOSED",
      queue: queueSettings.mainOrder.name 
    });
  } catch (err) {
    log.error("Queue close error", {
      event: "QUEUE_CLOSE_ERROR",
      queue: queueSettings.mainOrder.name,
      error: err.message
    });
  }
}

process.on("SIGTERM", closeMainOrderQueue);
process.on("SIGINT", closeMainOrderQueue);

log.info("Queue initialized", { 
  event: "QUEUE_INITIALIZED",
  queue: queueSettings.mainOrder.name 
});

// // ===================================================================================================
// // MAIN ORDER QUEUE - Production Ready
// // ===================================================================================================

// import Queue from "bull";
// import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../conf/queue.js";
// import { log } from "../utility/winston-log-worker.js";
// import { validateJobData, mainOrderSchema, checkJobDataSize, sanitizeJobData } from "../Validation/val-worker.js";

// // ===================================
// // QUEUE INITIALIZATION
// // ===================================
// export const mainOrderQueue = new Queue(queueSettings.mainOrder.name, {
//   ...bullRedisConfig,
//   defaultJobOptions,
//   limiter: queueSettings.mainOrder.limiter,
// });

// // ===================================
// // ADD JOB HELPER
// // ===================================
// export async function addMainOrderJob(orderData, options = {}) {
//   try {
//     // Validate input
//     const validation = validateJobData(orderData, mainOrderSchema);
//     if (!validation.isValid) {
//       throw new Error(`Validation failed: ${validation.error}`);
//     }

//     // Check data size
//     checkJobDataSize(orderData, 100); // 100KB limit

//     // Sanitize data
//     const sanitizedData = sanitizeJobData(validation.value);

//     // Add job with options
//     const job = await mainOrderQueue.add(sanitizedData, {
//       jobId: `order-${orderData.orderId}`, // Prevent duplicates
//       priority: options.priority || JobPriority.NORMAL,
//       delay: options.delay || 0,
//       ...options,
//     });

//     log.info("JOB_ADDED_TO_QUEUE", {
//       queue: queueSettings.mainOrder.name,
//       jobId: job.id,
//       orderId: orderData.orderId,
//       userId: orderData.userId,
//     });

//     return job;
//   } catch (err) {
//     log.error("QUEUE_ADD_ERROR", {
//       queue: queueSettings.mainOrder.name,
//       errorType: err.constructor.name,
//       errorMessage: err.message
//     });
//     throw err;
//   }
// }

// // ===================================
// // HEALTH CHECK
// // ===================================
// export async function getMainOrderQueueHealth() {
//   try {
//     const [waiting, active, completed, failed, delayed] = await Promise.all([
//       mainOrderQueue.getWaitingCount(),
//       mainOrderQueue.getActiveCount(),
//       mainOrderQueue.getCompletedCount(),
//       mainOrderQueue.getFailedCount(),
//       mainOrderQueue.getDelayedCount(),
//     ]);

//     return {
//       queue: queueSettings.mainOrder.name,
//       status: "healthy",
//       counts: { waiting, active, completed, failed, delayed },
//       timestamp: new Date().toISOString(),
//     };
//   } catch (err) {
//     return {
//       queue: queueSettings.mainOrder.name,
//       status: "unhealthy",
//       error: err.message,
//       timestamp: new Date().toISOString(),
//     };
//   }
// }

// // ===================================
// // EVENT LISTENERS
// // ===================================
// mainOrderQueue.on("ready", () => {
//   log.info("QUEUE_READY", { 
//     queue: queueSettings.mainOrder.name 
//   });
// });

// mainOrderQueue.on("error", (error) => {
//   log.error("QUEUE_ERROR", {
//     queue: queueSettings.mainOrder.name,
//     errorType: error.constructor.name,
//     errorMessage: error.message
//   });
// });

// mainOrderQueue.on("failed", (job, err) => {
//   log.error("JOB_FAILED", {
//     queue: queueSettings.mainOrder.name,
//     jobId: job.id,
//     errorType: err.constructor.name,
//     errorMessage: err.message,
//     attempts: job.attemptsMade
//   });
// });

// mainOrderQueue.on("completed", (job, result) => {
//   log.info("JOB_COMPLETED", {
//     queue: queueSettings.mainOrder.name,
//     jobId: job.id,
//     result
//   });
// });

// mainOrderQueue.on("stalled", (job) => {
//   log.warn("JOB_STALLED", {
//     queue: queueSettings.mainOrder.name,
//     jobId: job.id,
//     attempts: job.attemptsMade
//   });
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// export async function closeMainOrderQueue() {
//   try {
//     await mainOrderQueue.close();
//     log.info("QUEUE_CLOSED", { 
//       queue: queueSettings.mainOrder.name 
//     });
//   } catch (err) {
//     log.error("QUEUE_CLOSE_ERROR", {
//       queue: queueSettings.mainOrder.name,
//       errorType: err.constructor.name,
//       errorMessage: err.message
//     });
//   }
// }

// process.on("SIGTERM", closeMainOrderQueue);
// process.on("SIGINT", closeMainOrderQueue);

// log.info("QUEUE_INITIALIZED", { 
//   queue: queueSettings.mainOrder.name 
// });