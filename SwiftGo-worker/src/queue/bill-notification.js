// ===================================================================================================
// BILL NOTIFICATION QUEUE - Production Ready
// ===================================================================================================

import Queue from "bull";
import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../config/queue.js";
import { log } from "../utility/winston-log-worker.js";
import { validateJobData, billNotificationSchema, checkJobDataSize, sanitizeJobData } from "../validator/val-worker.js";

// ===================================
// QUEUE INITIALIZATION
// ===================================
export const billNotificationQueue = new Queue(queueSettings.billNotification.name, {
  ...bullRedisConfig,
  defaultJobOptions,
  limiter: queueSettings.billNotification.limiter,
});

// ===================================
// ADD JOB HELPER
// ===================================
export async function addBillNotificationJob(notificationData, options = {}) {
  try {
    // Validate input
    const validation = validateJobData(notificationData, billNotificationSchema);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.error}`);
    }

    // Check data size
    checkJobDataSize(notificationData, 100); // 100KB limit

    // Sanitize data
    const sanitizedData = sanitizeJobData(validation.value);

    // Add job with options
    const job = await billNotificationQueue.add(sanitizedData, {
      jobId: `notification-${notificationData.orderId}`, // Prevent duplicates
      priority: options.priority || JobPriority.NORMAL,
      delay: options.delay || 0,
      ...options,
    });

    log.info("JOB_ADDED_TO_QUEUE", {
      queue: queueSettings.billNotification.name,
      jobId: job.id,
      orderId: notificationData.orderId,
      userId: notificationData.userId,
    });

    return job;
  } catch (err) {
    log.error("QUEUE_ADD_ERROR", {
      queue: queueSettings.billNotification.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// HEALTH CHECK
// ===================================
export async function getBillNotificationQueueHealth() {
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      billNotificationQueue.getWaitingCount(),
      billNotificationQueue.getActiveCount(),
      billNotificationQueue.getCompletedCount(),
      billNotificationQueue.getFailedCount(),
      billNotificationQueue.getDelayedCount(),
    ]);

    return {
      queue: queueSettings.billNotification.name,
      status: "healthy",
      counts: { waiting, active, completed, failed, delayed },
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      queue: queueSettings.billNotification.name,
      status: "unhealthy",
      error: err.message,
      timestamp: new Date().toISOString(),
    };
  }
}

// ===================================
// EVENT LISTENERS
// ===================================
billNotificationQueue.on("ready", () => {
  log.info("QUEUE_READY", { 
    queue: queueSettings.billNotification.name 
  });
});

billNotificationQueue.on("error", (error) => {
  log.error("QUEUE_ERROR", {
    queue: queueSettings.billNotification.name,
    errorType: error.constructor.name,
    errorMessage: error.message
  });
});

billNotificationQueue.on("failed", (job, err) => {
  log.error("JOB_FAILED", {
    queue: queueSettings.billNotification.name,
    jobId: job.id,
    errorType: err.constructor.name,
    errorMessage: err.message,
    attempts: job.attemptsMade
  });
});

billNotificationQueue.on("completed", (job, result) => {
  log.info("JOB_COMPLETED", {
    queue: queueSettings.billNotification.name,
    jobId: job.id,
    result
  });
});

billNotificationQueue.on("stalled", (job) => {
  log.warn("JOB_STALLED", {
    queue: queueSettings.billNotification.name,
    jobId: job.id,
    attempts: job.attemptsMade
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closeBillNotificationQueue() {
  try {
    await billNotificationQueue.close();
    log.info("QUEUE_CLOSED", { 
      queue: queueSettings.billNotification.name 
    });
  } catch (err) {
    log.error("QUEUE_CLOSE_ERROR", {
      queue: queueSettings.billNotification.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
  }
}

process.on("SIGTERM", closeBillNotificationQueue);
process.on("SIGINT", closeBillNotificationQueue);

log.info("QUEUE_INITIALIZED", { 
  queue: queueSettings.billNotification.name 
});