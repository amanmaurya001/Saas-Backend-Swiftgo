// ===================================================================================================
// PENDING-TO-CONFIRM QUEUE - Production Ready
// ===================================================================================================

import Queue from "bull";
import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../config/queue.js";
import { log } from "../utility/winston-log-payment.js";
import { validateJobData, pendingToConfirmSchema, checkJobDataSize, sanitizeJobData } from "../validator/val-payment-queues.js";

// ===================================
// QUEUE INITIALIZATION
// ===================================
export const pendingToConfirmQueue = new Queue(queueSettings.pendingToConfirm.name, {
  ...bullRedisConfig,
  defaultJobOptions,
  limiter: queueSettings.pendingToConfirm.limiter,
});

// ===================================
// ADD JOB HELPER
// ===================================
export async function addPendingToConfirmJob(jobData, options = {}) {
  try {
    // Validate input
    const validation = validateJobData(jobData, pendingToConfirmSchema);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.error}`);
    }

    // Check data size
    checkJobDataSize(jobData, 100); // 100KB limit

    // Sanitize data
    const sanitizedData = sanitizeJobData(validation.value);

    // Add job with options
    const job = await pendingToConfirmQueue.add(sanitizedData, {
      jobId: jobData.transactionId || `confirm-${jobData.pendingOrderId}`, // Prevent duplicates
      priority: options.priority || JobPriority.CRITICAL, // Payment confirmation is critical
      delay: options.delay || 0,
      ...options,
    });

    log.info("JOB_ADDED_TO_QUEUE", {
      queue: queueSettings.pendingToConfirm.name,
      jobId: job.id,
      pendingOrderId: jobData.pendingOrderId,
      transactionId: jobData.transactionId,
    });

    return job;
  } catch (err) {
    log.error("QUEUE_ADD_ERROR", {
      queue: queueSettings.pendingToConfirm.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// HEALTH CHECK
// ===================================
export async function getPendingToConfirmQueueHealth() {
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      pendingToConfirmQueue.getWaitingCount(),
      pendingToConfirmQueue.getActiveCount(),
      pendingToConfirmQueue.getCompletedCount(),
      pendingToConfirmQueue.getFailedCount(),
      pendingToConfirmQueue.getDelayedCount(),
    ]);

    return {
      queue: queueSettings.pendingToConfirm.name,
      status: "healthy",
      counts: { waiting, active, completed, failed, delayed },
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      queue: queueSettings.pendingToConfirm.name,
      status: "unhealthy",
      error: err.message,
      timestamp: new Date().toISOString(),
    };
  }
}

// ===================================
// EVENT LISTENERS
// ===================================
pendingToConfirmQueue.on("ready", () => {
  log.info("QUEUE_READY", { 
    queue: queueSettings.pendingToConfirm.name 
  });
});

pendingToConfirmQueue.on("error", (error) => {
  log.error("QUEUE_ERROR", {
    queue: queueSettings.pendingToConfirm.name,
    errorType: error.constructor.name,
    errorMessage: error.message
  });
});

pendingToConfirmQueue.on("failed", (job, err) => {
  log.error("JOB_FAILED", {
    queue: queueSettings.pendingToConfirm.name,
    jobId: job.id,
    errorType: err.constructor.name,
    errorMessage: err.message,
    attempts: job.attemptsMade
  });
});

pendingToConfirmQueue.on("completed", (job, result) => {
  log.info("JOB_COMPLETED", {
    queue: queueSettings.pendingToConfirm.name,
    jobId: job.id,
    result
  });
});

pendingToConfirmQueue.on("stalled", (job) => {
  log.warn("JOB_STALLED", {
    queue: queueSettings.pendingToConfirm.name,
    jobId: job.id,
    attempts: job.attemptsMade
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closePendingToConfirmQueue() {
  try {
    await pendingToConfirmQueue.close();
    log.info("QUEUE_CLOSED", { 
      queue: queueSettings.pendingToConfirm.name 
    });
  } catch (err) {
    log.error("QUEUE_CLOSE_ERROR", {
      queue: queueSettings.pendingToConfirm.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
  }
}

process.on("SIGTERM", closePendingToConfirmQueue);
process.on("SIGINT", closePendingToConfirmQueue);

log.info("QUEUE_INITIALIZED", { 
  queue: queueSettings.pendingToConfirm.name 
});