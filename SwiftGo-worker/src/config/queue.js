// ===================================================================================================
// COMMON QUEUE CONFIGURATION - Production Ready
// ===================================================================================================

import dotenv from "dotenv";

dotenv.config();

// ===================================
// BULL QUEUE REDIS CONFIG
// ===================================
export const bullRedisConfig = {
  redis: {
    host: process.env.REDIS_HOST || "127.0.0.1",
    port: parseInt(process.env.REDIS_PORT) || 6379,
    maxRetriesPerRequest: null, // Bull requires this
  },
};

// ===================================
// DEFAULT JOB OPTIONS
// ===================================
export const defaultJobOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 2000, // 2s, 4s, 8s
  },
  removeOnComplete: {
    age: 3600, // Keep completed jobs for 1 hour
    count: 1000, // Keep last 1000 completed jobs
  },
  removeOnFail: false, // Keep failed jobs for debugging
  timeout: 30000, // 30 seconds job timeout
};

// ===================================
// QUEUE-SPECIFIC SETTINGS
// ===================================
export const queueSettings = {
  mainOrder: {
    name: "main-order-queue",
    limiter: {
      max: 100, // Max 100 jobs
      duration: 60000, // Per minute
    },
  },
  savedpendingorder: {
    name: "savedpendingorder-queue",
    limiter: {
      max: 100,
      duration: 60000,
    },
  },
  pendingToConfirm: {
    name: "pending-to-confirm-queue",
    limiter: {
      max: 200, // Higher limit for payment confirmations
      duration: 60000,
    },
  },
  billGeneration: {
    name: "bill-generation-queue",
    limiter: {
      max: 50, // PDF generation is heavy
      duration: 60000,
    },
  },
  billNotification: {
    name: "bill-notification-queue",
    limiter: {
      max: 300, // Notifications can be faster
      duration: 60000,
    },
  },
  orderCompletion: {
    name: "order-completion-queue",
    limiter: {
      max: 50, // Thank you messages
      duration: 60000,
    },
  },
};

// ===================================
// JOB PRIORITIES
// ===================================
export const JobPriority = {
  CRITICAL: 1,
  HIGH: 2,
  NORMAL: 3,
  LOW: 4,
};

export default {
  bullRedisConfig,
  defaultJobOptions,
  queueSettings,
  JobPriority,
};// // ===================================================================================================
// // COMMON QUEUE CONFIGURATION - Production Ready
// // ===================================================================================================

// import dotenv from "dotenv";

// dotenv.config();

// // ===================================
// // BULL QUEUE REDIS CONFIG
// // ===================================
// export const bullRedisConfig = {
//   redis: {
//     host: process.env.REDIS_HOST || "127.0.0.1",
//     port: parseInt(process.env.REDIS_PORT) || 6379,
//     maxRetriesPerRequest: null, // Bull requires this
//   },
// };

// // ===================================
// // DEFAULT JOB OPTIONS
// // ===================================
// export const defaultJobOptions = {
//   attempts: 3,
//   backoff: {
//     type: "exponential",
//     delay: 2000, // 2s, 4s, 8s
//   },
//   removeOnComplete: {
//     age: 3600, // Keep completed jobs for 1 hour
//     count: 1000, // Keep last 1000 completed jobs
//   },
//   removeOnFail: false, // Keep failed jobs for debugging
//   timeout: 30000, // 30 seconds job timeout
// };

// // ===================================
// // QUEUE-SPECIFIC SETTINGS
// // ===================================
// export const queueSettings = {
//   mainOrder: {
//     name: "main-order-queue",
//     limiter: {
//       max: 100, // Max 100 jobs
//       duration: 60000, // Per minute
//     },
//   },
//   savedpendingorder: {
//     name: "savedpendingorder-queue",
//     limiter: {
//       max: 100,
//       duration: 60000,
//     },
//   },
//   pendingToConfirm: {
//     name: "pending-to-confirm-queue",
//     limiter: {
//       max: 200, // Higher limit for payment confirmations
//       duration: 60000,
//     },
//   },
//   billGeneration: {
//     name: "bill-generation-queue",
//     limiter: {
//       max: 50, // PDF generation is heavy
//       duration: 60000,
//     },
//   },
//   billNotification: {
//     name: "bill-notification-queue",
//     limiter: {
//       max: 300, // Notifications can be faster
//       duration: 60000,
//     },
//   },
// };

// // ===================================
// // JOB PRIORITIES
// // ===================================
// export const JobPriority = {
//   CRITICAL: 1,
//   HIGH: 2,
//   NORMAL: 3,
//   LOW: 4,
// };

// export default {
//   bullRedisConfig,
//   defaultJobOptions,
//   queueSettings,
//   JobPriority,
// };

// // ===================================================================================================
// // COMMON QUEUE CONFIGURATION - Production Ready
// // ===================================================================================================

// import dotenv from "dotenv";

// dotenv.config();

// // ===================================
// // BULL QUEUE REDIS CONFIG
// // ===================================
// export const bullRedisConfig = {
//   redis: {
//     host: process.env.REDIS_HOST || "127.0.0.1",
//     port: parseInt(process.env.REDIS_PORT) || 6379,
//     maxRetriesPerRequest: null, // Bull requires this
//   },
// };

// // ===================================
// // DEFAULT JOB OPTIONS
// // ===================================
// export const defaultJobOptions = {
//   attempts: 3,
//   backoff: {
//     type: "exponential",
//     delay: 2000, // 2s, 4s, 8s
//   },
//   removeOnComplete: {
//     age: 3600, // Keep completed jobs for 1 hour
//     count: 1000, // Keep last 1000 completed jobs
//   },
//   removeOnFail: false, // Keep failed jobs for debugging
//   timeout: 30000, // 30 seconds job timeout
// };

// // ===================================
// // QUEUE-SPECIFIC SETTINGS
// // ===================================
// export const queueSettings = {
//   mainOrder: {
//     name: "main-order-queue",
//     limiter: {
//       max: 100, // Max 100 jobs
//       duration: 60000, // Per minute
//     },
//   },
//   pendingPayment: {
//     name: "pending-payment-queue",
//     limiter: {
//       max: 100,
//       duration: 60000,
//     },
//   },
//   pendingToConfirm: {
//     name: "pending-to-confirm-queue",
//     limiter: {
//       max: 200, // Higher limit for payment confirmations
//       duration: 60000,
//     },
//   },
//   billGeneration: {
//     name: "bill-generation-queue",
//     limiter: {
//       max: 50, // PDF generation is heavy
//       duration: 60000,
//     },
//   },
//   billNotification: {
//     name: "bill-notification-queue",
//     limiter: {
//       max: 300, // Notifications can be faster
//       duration: 60000,
//     },
//   },
// };

// // ===================================
// // JOB PRIORITIES
// // ===================================
// export const JobPriority = {
//   CRITICAL: 1,
//   HIGH: 2,
//   NORMAL: 3,
//   LOW: 4,
// };

// export default {
//   bullRedisConfig,
//   defaultJobOptions,
//   queueSettings,
//   JobPriority,
// };