// ===================================================================================================
// ORDER COMPLETION THANK YOU QUEUE - Production Ready
// ===================================================================================================

import Queue from "bull";
import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../config/queue.js";
import { log } from "../utility/winston-log-worker.js";
import { validateJobData, orderCompletionSchema, checkJobDataSize, sanitizeJobData } from "../validator/val-worker.js";

// ===================================
// QUEUE INITIALIZATION
// ===================================
export const orderCompletionQueue = new Queue(queueSettings.orderCompletion.name, {
  ...bullRedisConfig,
  defaultJobOptions,
  limiter: queueSettings.orderCompletion.limiter,
});

// ===================================
// ADD JOB HELPER
// ===================================
export async function addOrderCompletionJob(completionData, options = {}) {
  try {
    // Validate input
    const validation = validateJobData(completionData, orderCompletionSchema);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.error}`);
    }

    // Check data size
    checkJobDataSize(completionData, 100); // 100KB limit

    // Sanitize data
    const sanitizedData = sanitizeJobData(validation.value);

    // Add job with options
    const job = await orderCompletionQueue.add(sanitizedData, {
      jobId: `completion-${completionData.orderId}`, // Prevent duplicates
      priority: options.priority || JobPriority.NORMAL,
      delay: options.delay || 0,
      ...options,
    });

    log.info("JOB_ADDED_TO_QUEUE", {
      queue: queueSettings.orderCompletion.name,
      jobId: job.id,
      orderId: completionData.orderId,
    });

    return job;
  } catch (err) {
    log.error("QUEUE_ADD_ERROR", {
      queue: queueSettings.orderCompletion.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// HEALTH CHECK
// ===================================
export async function getOrderCompletionQueueHealth() {
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      orderCompletionQueue.getWaitingCount(),
      orderCompletionQueue.getActiveCount(),
      orderCompletionQueue.getCompletedCount(),
      orderCompletionQueue.getFailedCount(),
      orderCompletionQueue.getDelayedCount(),
    ]);

    return {
      queue: queueSettings.orderCompletion.name,
      status: "healthy",
      counts: { waiting, active, completed, failed, delayed },
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      queue: queueSettings.orderCompletion.name,
      status: "unhealthy",
      error: err.message,
      timestamp: new Date().toISOString(),
    };
  }
}

// ===================================
// EVENT LISTENERS
// ===================================
orderCompletionQueue.on("ready", () => {
  log.info("QUEUE_READY", { 
    queue: queueSettings.orderCompletion.name 
  });
});

orderCompletionQueue.on("error", (error) => {
  log.error("QUEUE_ERROR", {
    queue: queueSettings.orderCompletion.name,
    errorType: error.constructor.name,
    errorMessage: error.message
  });
});

orderCompletionQueue.on("failed", (job, err) => {
  log.error("JOB_FAILED", {
    queue: queueSettings.orderCompletion.name,
    jobId: job.id,
    errorType: err.constructor.name,
    errorMessage: err.message,
    attempts: job.attemptsMade
  });
});

orderCompletionQueue.on("completed", (job, result) => {
  log.info("JOB_COMPLETED", {
    queue: queueSettings.orderCompletion.name,
    jobId: job.id,
    result
  });
});

orderCompletionQueue.on("stalled", (job) => {
  log.warn("JOB_STALLED", {
    queue: queueSettings.orderCompletion.name,
    jobId: job.id,
    attempts: job.attemptsMade
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closeOrderCompletionQueue() {
  try {
    await orderCompletionQueue.close();
    log.info("QUEUE_CLOSED", { 
      queue: queueSettings.orderCompletion.name 
    });
  } catch (err) {
    log.error("QUEUE_CLOSE_ERROR", {
      queue: queueSettings.orderCompletion.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
  }
}

process.on("SIGTERM", closeOrderCompletionQueue);
process.on("SIGINT", closeOrderCompletionQueue);

log.info("QUEUE_INITIALIZED", { 
  queue: queueSettings.orderCompletion.name 
});