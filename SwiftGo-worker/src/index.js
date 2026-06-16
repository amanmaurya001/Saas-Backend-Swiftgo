// ===================================
// LOAD ENV FIRST - VERY IMPORTANT
// ===================================
import dotenv from "dotenv";
dotenv.config();

// ===================================
// ENV VALIDATION - FAIL FAST
// ===================================
const REQUIRED_ENV_VARS = [
  "POSTGRE_DATABASE_URL",
  "MONGO_URI",
  // "REDIS_HOST",
  // "REDIS_PORT",
  // "REDIS_PASSWORD",
  // "SHARED_SECRET",
  "QR_ENCRYPTION_KEY",
  "PHONE_ENCRYPTION_KEY",
];

function validateEnvVars() {
  const missing = [];
  
  for (const envVar of REQUIRED_ENV_VARS) {
    if (!process.env[envVar]) {
      missing.push(envVar);
    }
  }
  
  if (missing.length > 0) {
    console.error("❌ MISSING REQUIRED ENVIRONMENT VARIABLES:");
    missing.forEach(v => console.error(`   - ${v}`));
    console.error("\n💡 Add these to your .env file or K8s secrets");
    process.exit(1);
  }
  
  console.log("✅ All required environment variables present\n");
}

// Validate before importing anything else
validateEnvVars();

// ===================================
// IMPORTS
// ===================================
import express from "express";
import pool from "./data-source.js";
import connectMongo from "./mong-source.js";
import { redisClient } from "./config/redis.js";

// Import queue metrics
import { register } from "./Prometheus/Prometheus.js";

// Import queue close functions
import { closeMainOrderQueue } from "./queue/order-queue.js";
// import { closePendingPaymentQueue } from "./queue/pending-payment-queue.js";
import { closePendingToConfirmQueue } from "./queue/pending-to-confirm-queue.js";
import { closeBillQueue } from "./queue/bill-to-pdf.js";
import { closeBillNotificationQueue } from "./queue/bill-notification.js";

// 👇 Workers auto-start on import
import "./worker/order-worker.js";
import "./worker/pending-order-worker.js";
import "./worker/pending-to-confirm-worker.js";
import "./worker/bill-to-pdf.js";
import "./worker/bill-notification.js";
import "./worker/order-completed-notification.js"

// ===================================
// HEALTH CHECK SERVER
// ===================================
const app = express();
const HEALTH_PORT = process.env.HEALTH_PORT || 4010;

let isReady = false;
let isShuttingDown = false;

// Liveness probe - is the process alive?
app.get("/health", (req, res) => {
  if (isShuttingDown) {
    return res.status(503).json({ status: "shutting_down" });
  }
  res.status(200).json({ status: "alive" });
});

// Readiness probe - can it handle work?
app.get("/ready", async (req, res) => {
  if (!isReady || isShuttingDown) {
    return res.status(503).json({ 
      status: "not_ready",
      isReady,
      isShuttingDown 
    });
  }
  
  try {
    // Quick connectivity checks
    await Promise.all([
      pool.query("SELECT 1"),
      redisClient.ping(),
    ]);
    
    res.status(200).json({ 
      status: "ready",
      postgres: "connected",
      redis: "connected",
      mongodb: "connected"
    });
  } catch (err) {
    res.status(503).json({ 
      status: "unhealthy",
      error: err.message 
    });
  }
});

// Prometheus metrics endpoint
app.get("/metrics", async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});

// ===================================
// WORKER STARTUP
// ===================================
async function startWorker() {
  try {
    console.log("\n🚀 Starting Worker Service...\n");

    // PostgreSQL check
    console.log("📦 Connecting to PostgreSQL...");
    await pool.query("SELECT NOW()");
    console.log("✅ PostgreSQL connected (worker)\n");

    // MongoDB connect
    console.log("📦 Connecting to MongoDB...");
    await connectMongo();
    console.log("✅ MongoDB connected (worker)\n");

    // Redis check
    console.log("📦 Checking Redis connection...");
    await redisClient.ping();
    console.log("✅ Redis connected (worker)\n");

    // Start health check server
    app.listen(HEALTH_PORT, () => {
      console.log(`🏥 Health check server running on port ${HEALTH_PORT}`);
      console.log(`📊 Metrics available at http://localhost:${HEALTH_PORT}/metrics`);
    });

    console.log("🚀 Worker service started");
    console.log("👂 Listening to Bull queues...\n");

    // Mark as ready for K8s readiness probe
    isReady = true;

    // Keep process alive
    process.stdin.resume();
  } catch (err) {
    console.error("❌ Worker boot failed:", err);
    console.error("Error details:", err.message);
    console.error("Stack trace:", err.stack);
    process.exit(1);
  }
}

startWorker();

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
const shutdown = async (signal) => {
  console.log(`\n🛑 ${signal} received. Starting graceful shutdown...`);
  isShuttingDown = true;
  isReady = false;

  // Set timeout - force exit after 30 seconds
  const forceExitTimer = setTimeout(() => {
    console.error("⚠️  Forced shutdown after 30s timeout");
    process.exit(1);
  }, 30000);

  try {
    // Close all Bull queues (waits for active jobs)
    console.log("📦 Closing Bull queues...");
    await Promise.all([
      closeMainOrderQueue(),
      closePendingToConfirmQueue(),
      closeBillQueue(),
      closeBillNotificationQueue(),
    ]);
    console.log("✅ All Bull queues closed");

    // Close Redis
    console.log("📦 Closing Redis connection...");
    await redisClient.quit();
    console.log("✅ Redis closed");

    // Close PostgreSQL pool
    console.log("📦 Closing PostgreSQL pool...");
    await pool.end();
    console.log("✅ PostgreSQL closed");

    // MongoDB closes automatically via mong-source.js SIGINT handler

    clearTimeout(forceExitTimer);
    console.log("✅ Graceful shutdown complete");
    process.exit(0);
  } catch (err) {
    console.error("❌ Error during shutdown:", err);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// ===================================
// UNCAUGHT ERROR HANDLERS
// ===================================
process.on("uncaughtException", (err) => {
  console.error("💥 UNCAUGHT EXCEPTION:", err);
  console.error("Stack:", err.stack);
  shutdown("UNCAUGHT_EXCEPTION");
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("💥 UNHANDLED REJECTION at:", promise);
  console.error("Reason:", reason);
  // Don't exit immediately - log and continue
});





// // ===================================
// // LOAD ENV FIRST - VERY IMPORTANT
// // ===================================
// import dotenv from "dotenv";
// dotenv.config();

// // ===================================
// // ENV VALIDATION - FAIL FAST
// // ===================================
// const REQUIRED_ENV_VARS = [
//   "POSTGRE_DATABASE_URL",
//   "MONGO_URI",
//   // "REDIS_HOST",
//   // "REDIS_PORT",
//   // "REDIS_PASSWORD",
//   // "SHARED_SECRET",
//   "QR_ENCRYPTION_KEY",
//   "PHONE_ENCRYPTION_KEY",
// ];

// function validateEnvVars() {
//   const missing = [];
  
//   for (const envVar of REQUIRED_ENV_VARS) {
//     if (!process.env[envVar]) {
//       missing.push(envVar);
//     }
//   }
  
//   if (missing.length > 0) {
//     console.error("❌ MISSING REQUIRED ENVIRONMENT VARIABLES:");
//     missing.forEach(v => console.error(`   - ${v}`));
//     console.error("\n💡 Add these to your .env file or K8s secrets");
//     process.exit(1);
//   }
  
//   console.log("✅ All required environment variables present\n");
// }

// // Validate before importing anything else
// validateEnvVars();

// // ===================================
// // IMPORTS
// // ===================================
// import express from "express";
// import pool from "./data-source.js";
// import connectMongo from "./mong-source.js";
// import { redisClient } from "./config/redis.js";

// // Import queue close functions
// import { closeMainOrderQueue } from "./queue/order-queue.js";
// // import { closePendingPaymentQueue } from "./queue/pending-payment-queue.js";
// import { closePendingToConfirmQueue } from "./queue/pending-to-confirm-queue.js";
// import { closeBillQueue } from "./queue/bill-to-pdf.js";
// import { closeBillNotificationQueue } from "./queue/bill-notification.js";

// // 👇 Workers auto-start on import
// import "./worker/order-worker.js";
// import "./worker/pending-order-worker.js";
// import "./worker/pending-to-confirm-worker.js";
// import "./worker/bill-to-pdf.js";
// import "./worker/bill-notification.js";

// // ===================================
// // HEALTH CHECK SERVER
// // ===================================
// const app = express();
// const HEALTH_PORT = process.env.HEALTH_PORT || 3000;

// let isReady = false;
// let isShuttingDown = false;

// // Liveness probe - is the process alive?
// app.get("/health", (req, res) => {
//   if (isShuttingDown) {
//     return res.status(503).json({ status: "shutting_down" });
//   }
//   res.status(200).json({ status: "alive" });
// });

// // Readiness probe - can it handle work?
// app.get("/ready", async (req, res) => {
//   if (!isReady || isShuttingDown) {
//     return res.status(503).json({ 
//       status: "not_ready",
//       isReady,
//       isShuttingDown 
//     });
//   }
  
//   try {
//     // Quick connectivity checks
//     await Promise.all([
//       pool.query("SELECT 1"),
//       redisClient.ping(),
//     ]);
    
//     res.status(200).json({ 
//       status: "ready",
//       postgres: "connected",
//       redis: "connected",
//       mongodb: "connected"
//     });
//   } catch (err) {
//     res.status(503).json({ 
//       status: "unhealthy",
//       error: err.message 
//     });
//   }
// });

// // Metrics endpoint (optional - for Prometheus)
// app.get("/metrics", (req, res) => {
//   res.status(200).send("# Worker metrics endpoint\n");
// });

// // ===================================
// // WORKER STARTUP
// // ===================================
// async function startWorker() {
//   try {
//     console.log("\n🚀 Starting Worker Service...\n");

//     // PostgreSQL check
//     console.log("📦 Connecting to PostgreSQL...");
//     await pool.query("SELECT NOW()");
//     console.log("✅ PostgreSQL connected (worker)\n");

//     // MongoDB connect
//     console.log("📦 Connecting to MongoDB...");
//     await connectMongo();
//     console.log("✅ MongoDB connected (worker)\n");

//     // Redis check
//     console.log("📦 Checking Redis connection...");
//     await redisClient.ping();
//     console.log("✅ Redis connected (worker)\n");

//     // Start health check server
//     app.listen(HEALTH_PORT, () => {
//       console.log(`🏥 Health check server running on port ${HEALTH_PORT}`);
//     });

//     console.log("🚀 Worker service started");
//     console.log("👂 Listening to Bull queues...\n");

//     // Mark as ready for K8s readiness probe
//     isReady = true;

//     // Keep process alive
//     process.stdin.resume();
//   } catch (err) {
//     console.error("❌ Worker boot failed:", err);
//     console.error("Error details:", err.message);
//     console.error("Stack trace:", err.stack);
//     process.exit(1);
//   }
// }

// startWorker();

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// const shutdown = async (signal) => {
//   console.log(`\n🛑 ${signal} received. Starting graceful shutdown...`);
//   isShuttingDown = true;
//   isReady = false;

//   // Set timeout - force exit after 30 seconds
//   const forceExitTimer = setTimeout(() => {
//     console.error("⚠️  Forced shutdown after 30s timeout");
//     process.exit(1);
//   }, 30000);

//   try {
//     // Close all Bull queues (waits for active jobs)
//     console.log("📦 Closing Bull queues...");
//     await Promise.all([
//       closeMainOrderQueue(),
//       closePendingPaymentQueue(),
//       closePendingToConfirmQueue(),
//       closeBillQueue(),
//       closeBillNotificationQueue(),
//     ]);
//     console.log("✅ All Bull queues closed");

//     // Close Redis
//     console.log("📦 Closing Redis connection...");
//     await redisClient.quit();
//     console.log("✅ Redis closed");

//     // Close PostgreSQL pool
//     console.log("📦 Closing PostgreSQL pool...");
//     await pool.end();
//     console.log("✅ PostgreSQL closed");

//     // MongoDB closes automatically via mong-source.js SIGINT handler

//     clearTimeout(forceExitTimer);
//     console.log("✅ Graceful shutdown complete");
//     process.exit(0);
//   } catch (err) {
//     console.error("❌ Error during shutdown:", err);
//     clearTimeout(forceExitTimer);
//     process.exit(1);
//   }
// };

// process.on("SIGINT", () => shutdown("SIGINT"));
// process.on("SIGTERM", () => shutdown("SIGTERM"));

// // ===================================
// // UNCAUGHT ERROR HANDLERS
// // ===================================
// process.on("uncaughtException", (err) => {
//   console.error("💥 UNCAUGHT EXCEPTION:", err);
//   console.error("Stack:", err.stack);
//   shutdown("UNCAUGHT_EXCEPTION");
// });

// process.on("unhandledRejection", (reason, promise) => {
//   console.error("💥 UNHANDLED REJECTION at:", promise);
//   console.error("Reason:", reason);
//   // Don't exit immediately - log and continue
// });

