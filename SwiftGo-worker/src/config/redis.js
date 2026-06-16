// ===================================================================================================
// CENTRALIZED REDIS CONNECTION - Production Ready
// ===================================================================================================

import Redis from "ioredis";
import dotenv from "dotenv";

dotenv.config();

// ===================================
// REDIS CONNECTION CONFIG
// ===================================
const redisConfig = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: parseInt(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  enableReadyCheck: true,
  enableOfflineQueue: true,
  connectTimeout: 10000,
  lazyConnect: false,
};

// ===================================
// SHARED REDIS CLIENT (general use)
// ===================================
export const redisClient = new Redis(redisConfig);

// ===================================
// PUBLISHER CLIENT
// ===================================
export const redisPub = new Redis(redisConfig);

// ===================================
// SUBSCRIBER CLIENT
// ===================================
export const redisSub = new Redis(redisConfig);

// ===================================
// CONNECTION EVENT LISTENERS
// ===================================
redisClient.on("connect", () => {
  console.log("✅ Redis [CLIENT] connected successfully");
});
redisClient.on("ready", () => {
  console.log("✅ Redis [CLIENT] ready to accept commands");
});
redisClient.on("error", (err) => {
  console.error("❌ Redis [CLIENT] error:", err.message);
});
redisClient.on("close", () => {
  console.warn("⚠️ Redis [CLIENT] connection closed");
});
redisClient.on("reconnecting", () => {
  console.log("🔄 Redis [CLIENT] reconnecting...");
});

redisPub.on("connect", () => {
  console.log("✅ Redis [PUB] connected successfully");
});
redisPub.on("error", (err) => {
  console.error("❌ Redis [PUB] error:", err.message);
});
redisPub.on("reconnecting", () => {
  console.log("🔄 Redis [PUB] reconnecting...");
});

redisSub.on("connect", () => {
  console.log("✅ Redis [SUB] connected successfully");
});
redisSub.on("error", (err) => {
  console.error("❌ Redis [SUB] error:", err.message);
});
redisSub.on("reconnecting", () => {
  console.log("🔄 Redis [SUB] reconnecting...");
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
export async function closeRedisConnection() {
  try {
    await Promise.all([
      redisClient.quit(),
      redisPub.quit(),
      redisSub.quit(),
    ]);
    console.log("✅ All Redis connections closed gracefully");
  } catch (err) {
    console.error("❌ Error closing Redis connections:", err.message);
    redisClient.disconnect();
    redisPub.disconnect();
    redisSub.disconnect();
  }
}

// Handle process termination
process.on("SIGTERM", closeRedisConnection);
process.on("SIGINT", closeRedisConnection);

export default redisClient;


// // ===================================================================================================
// // CENTRALIZED REDIS CONNECTION - Production Ready
// // ===================================================================================================

// import Redis from "ioredis";
// import dotenv from "dotenv";

// dotenv.config();

// // ===================================
// // REDIS CONNECTION CONFIG
// // ===================================
// const redisConfig = {
//   host: process.env.REDIS_HOST || "127.0.0.1",
//   port: parseInt(process.env.REDIS_PORT) || 6379,
//   maxRetriesPerRequest: 3,
//   retryStrategy: (times) => {
//     const delay = Math.min(times * 50, 2000);
//     return delay;
//   },
//   enableReadyCheck: true,
//   enableOfflineQueue: true,
//   connectTimeout: 10000,
//   lazyConnect: false,
// };

// // ===================================
// // SHARED REDIS CLIENT
// // ===================================
// export const redisClient = new Redis(redisConfig);

// // ===================================
// // CONNECTION EVENT LISTENERS
// // ===================================
// redisClient.on("connect", () => {
//   console.log("✅ Redis connected successfully");
// });

// redisClient.on("ready", () => {
//   console.log("✅ Redis ready to accept commands");
// });

// redisClient.on("error", (err) => {
//   console.error("❌ Redis connection error:", err.message);
// });

// redisClient.on("close", () => {
//   console.warn("⚠️ Redis connection closed");
// });

// redisClient.on("reconnecting", () => {
//   console.log("🔄 Redis reconnecting...");
// });

// // ===================================
// // GRACEFUL SHUTDOWN
// // ===================================
// export async function closeRedisConnection() {
//   try {
//     await redisClient.quit();
//     console.log("✅ Redis connection closed gracefully");
//   } catch (err) {
//     console.error("❌ Error closing Redis connection:", err.message);
//     redisClient.disconnect();
//   }
// }

// // Handle process termination
// process.on("SIGTERM", closeRedisConnection);
// process.on("SIGINT", closeRedisConnection);

// export default redisClient;