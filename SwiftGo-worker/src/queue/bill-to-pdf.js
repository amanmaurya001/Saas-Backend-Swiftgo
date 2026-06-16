// ===================================================================================================
// BILL GENERATION QUEUE - Production Ready
// ===================================================================================================

import Queue from "bull";
import { bullRedisConfig, defaultJobOptions, queueSettings, JobPriority } from "../config/queue.js";
import { log } from "../utility/winston-log-worker.js";
import { validateJobData, billGenerationSchema, checkJobDataSize, sanitizeJobData } from "../validator/val-worker.js";

// ===================================
// QUEUE INITIALIZATION
// ===================================
export const billQueue = new Queue(queueSettings.billGeneration.name, {
  ...bullRedisConfig,
  defaultJobOptions: {
    ...defaultJobOptions,
    timeout: 60000, // 60 seconds for PDF generation (more time needed)
  },
  limiter: queueSettings.billGeneration.limiter,
});

// ===================================
// ADD JOB HELPER
// ===================================
export async function addBillJob(billData, options = {}) {
  try {
    // Handle both string and object input
    const jobData = typeof billData === 'string' ? { orderId: billData } : billData;
    
    // Validate input
    const validation = validateJobData(jobData, billGenerationSchema);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.error}`);
    }

    // Check data size
    checkJobDataSize(jobData, 100); // 100KB limit

    // Sanitize data
    const sanitizedData = sanitizeJobData(validation.value);

    // Add job with options
    const job = await billQueue.add(sanitizedData, {
      jobId: `bill-${jobData.orderId}`, // Prevent duplicates
      priority: options.priority || JobPriority.NORMAL,
      delay: options.delay || 0,
      ...options,
    });

    log.info("JOB_ADDED_TO_QUEUE", {
      queue: queueSettings.billGeneration.name,
      jobId: job.id,
      orderId: jobData.orderId,
    });

    return job;
  } catch (err) {
    log.error("QUEUE_ADD_ERROR", {
      queue: queueSettings.billGeneration.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// HEALTH CHECK
// ===================================
export async function getBillQueueHealth() {
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      billQueue.getWaitingCount(),
      billQueue.getActiveCount(),
      billQueue.getCompletedCount(),
      billQueue.getFailedCount(),
      billQueue.getDelayedCount(),
    ]);

    return {
      queue: queueSettings.billGeneration.name,
      status: "healthy",
      counts: { waiting, active, completed, failed, delayed },
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      queue: queueSettings.billGeneration.name,
      status: "unhealthy",
      error: err.message,
      timestamp: new Date().toISOString(),
    };
  }
}

// ===================================
// EVENT LISTENERS
// ===================================
billQueue.on("ready", () => {
  log.info("QUEUE_READY", { 
    queue: queueSettings.billGeneration.name 
  });
});

billQueue.on("error", (error) => {
  log.error("QUEUE_ERROR", {
    queue: queueSettings.billGeneration.name,
    errorType: error.constructor.name,
    errorMessage: error.message
  });
});

billQueue.on("failed", (job, err) => {
  log.error("JOB_FAILED", {
    queue: queueSettings.billGeneration.name,
    jobId: job.id,
    errorType: err.constructor.name,
    errorMessage: err.message,
    attempts: job.attemptsMade
  });
});

billQueue.on("completed", (job, result) => {
  log.info("JOB_COMPLETED", {
    queue: queueSettings.billGeneration.name,
    jobId: job.id,
    result
  });
});

billQueue.on("stalled", (job) => {
  log.warn("JOB_STALLED", {
    queue: queueSettings.billGeneration.name,
    jobId: job.id,
    attempts: job.attemptsMade
  });
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closeBillQueue() {
  try {
    await billQueue.close();
    log.info("QUEUE_CLOSED", { 
      queue: queueSettings.billGeneration.name 
    });
  } catch (err) {
    log.error("QUEUE_CLOSE_ERROR", {
      queue: queueSettings.billGeneration.name,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
  }
}

process.on("SIGTERM", closeBillQueue);
process.on("SIGINT", closeBillQueue);

log.info("QUEUE_INITIALIZED", { 
  queue: queueSettings.billGeneration.name 
});