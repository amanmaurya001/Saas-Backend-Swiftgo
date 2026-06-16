import Redis from "ioredis";
import { log } from "../utility/winston-log-order.js"; // Changed

// Redis client configuration
const redis = new Redis({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: process.env.REDIS_PORT || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  db: process.env.REDIS_DB || 0,
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: false,
});

// Redis event handlers
redis.on("connect", () => {
  log.info("Redis connected", { event: "REDIS_CONNECTED" });
});

redis.on("ready", () => {
  log.info("Redis ready", { event: "REDIS_READY" });
});

redis.on("error", (err) => {
  log.error("Redis error", { event: "REDIS_ERROR", error: err.message, stack: err.stack });
});

redis.on("close", () => {
  log.warn("Redis connection closed", { event: "REDIS_CLOSED" });
});

redis.on("reconnecting", () => {
  log.info("Redis reconnecting", { event: "REDIS_RECONNECTING" });
});

// Cache TTL (Time To Live) in seconds
const CACHE_TTL = {
  MENU_CATEGORIES: 30 * 60,
  MENU_PRODUCTS: 30 * 60,
  MENU_VARIANTS: 30 * 60,
};

// Cache key generators
export const CacheKeys = {
  categories: (branchId) => `menu:branch:${branchId}:categories`,
  products: (branchId, categoryId) => `menu:branch:${branchId}:category:${categoryId}:products`,
  variants: (productId) => `menu:product:${productId}:variants`,
  variantDetails: (variantId) => `menu:variant:${variantId}:details`,
};

export const getCache = async (key) => {
  try {
    const data = await redis.get(key);
    if (!data) return null;
    
    return JSON.parse(data);
  } catch (err) {
    log.error("Redis getCache failed", { event: "CACHE_GET_ERROR", key, error: err.message });
    return null;
  }
};

export const setCache = async (key, value, ttl = CACHE_TTL.MENU_CATEGORIES) => {
  try {
    await redis.setex(key, ttl, JSON.stringify(value));
    return true;
  } catch (err) {
    log.error("Redis setCache failed", { event: "CACHE_SET_ERROR", key, error: err.message });
    return false;
  }
};

export const deleteCache = async (key) => {
  try {
    await redis.del(key);
    log.info("Redis cache deleted", { event: "CACHE_DELETED", key });
    return true;
  } catch (err) {
    log.error("Redis deleteCache failed", { event: "CACHE_DELETE_ERROR", key, error: err.message });
    return false;
  }
};

export const deleteCachePattern = async (pattern) => {
  try {
    const keys = await redis.keys(pattern);
    if (keys.length === 0) return 0;

    const deleted = await redis.del(...keys);
    log.info("Redis pattern deleted", { event: "CACHE_PATTERN_DELETED", pattern, deleted });
    return deleted;
  } catch (err) {
    log.error("Redis deleteCachePattern failed", { event: "CACHE_PATTERN_DELETE_ERROR", pattern, error: err.message });
    return 0;
  }
};

export const invalidateBranchMenu = async (branchId) => {
  try {
    const pattern = `menu:branch:${branchId}:*`;
    await deleteCachePattern(pattern);
    log.info("Branch menu cache invalidated", { event: "BRANCH_CACHE_INVALIDATED", branchId });
    return true;
  } catch (err) {
    log.error("Invalidate branch menu failed", { event: "BRANCH_CACHE_INVALIDATE_ERROR", branchId, error: err.message });
    return false;
  }
};

export const invalidateProductVariants = async (productId) => {
  try {
    const key = CacheKeys.variants(productId);
    await deleteCache(key);
    return true;
  } catch (err) {
    log.error("Invalidate product variants failed", { event: "PRODUCT_CACHE_INVALIDATE_ERROR", productId, error: err.message });
    return false;
  }
};

export const isRedisConnected = () => {
  return redis.status === "ready";
};

export const closeRedis = async () => {
  try {
    await redis.quit();
    log.info("Redis gracefully closed", { event: "REDIS_SHUTDOWN" });
  } catch (err) {
    log.error("Redis close failed", { event: "REDIS_CLOSE_ERROR", error: err.message });
  }
};

export default redis;

// import Redis from "ioredis";
// import logger from "../utility/winston-log-order.js";

// // Redis client configuration
// const redis = new Redis({
//   host: process.env.REDIS_HOST || "127.0.0.1",
//   port: process.env.REDIS_PORT || 6379,
//   password: process.env.REDIS_PASSWORD || undefined,
//   db: process.env.REDIS_DB || 0,
//   retryStrategy: (times) => {
//     const delay = Math.min(times * 50, 2000);
//     return delay;
//   },
//   maxRetriesPerRequest: 3,
//   enableReadyCheck: true,
//   lazyConnect: false,
// });

// // Redis event handlers
// redis.on("connect", () => {
//   logger.info("Redis: Connected");
// });

// redis.on("ready", () => {
//   logger.info("Redis: Ready");
// });

// redis.on("error", (err) => {
//   logger.error("Redis: Error", { error: err.message, stack: err.stack });
// });

// redis.on("close", () => {
//   logger.warn("Redis: Connection closed");
// });

// redis.on("reconnecting", () => {
//   logger.info("Redis: Reconnecting");
// });

// // Cache TTL (Time To Live) in seconds
// const CACHE_TTL = {
//   MENU_CATEGORIES: 30 * 60, // 30 minutes
//   MENU_PRODUCTS: 30 * 60,   // 30 minutes
//   MENU_VARIANTS: 30 * 60,   // 30 minutes
// };

// // Cache key generators
// export const CacheKeys = {
//   categories: (branchId) => `menu:branch:${branchId}:categories`,
//   products: (branchId, categoryId) => `menu:branch:${branchId}:category:${categoryId}:products`,
//   variants: (productId) => `menu:product:${productId}:variants`,
//   variantDetails: (variantId) => `menu:variant:${variantId}:details`, // For add-to-cart operations
// };

// /**
//  * Get cached data
//  * @param {string} key - Cache key
//  * @returns {Promise<any|null>} - Parsed data or null if not found
//  */
// export const getCache = async (key) => {
//   try {
//     const data = await redis.get(key);
//     if (!data) return null;
    
//     return JSON.parse(data);
//   } catch (err) {
//     logger.error("Redis getCache: Failed", { key, error: err.message });
//     return null; // Fail gracefully, proceed without cache
//   }
// };

// /**
//  * Set cache data
//  * @param {string} key - Cache key
//  * @param {any} value - Data to cache
//  * @param {number} ttl - Time to live in seconds (default: 30 min)
//  * @returns {Promise<boolean>} - Success status
//  */
// export const setCache = async (key, value, ttl = CACHE_TTL.MENU_CATEGORIES) => {
//   try {
//     await redis.setex(key, ttl, JSON.stringify(value));
//     return true;
//   } catch (err) {
//     logger.error("Redis setCache: Failed", { key, error: err.message });
//     return false; // Fail gracefully
//   }
// };

// /**
//  * Delete specific cache key
//  * @param {string} key - Cache key to delete
//  * @returns {Promise<boolean>} - Success status
//  */
// export const deleteCache = async (key) => {
//   try {
//     await redis.del(key);
//     logger.info("Redis deleteCache: Success", { key });
//     return true;
//   } catch (err) {
//     logger.error("Redis deleteCache: Failed", { key, error: err.message });
//     return false;
//   }
// };

// /**
//  * Delete cache keys by pattern
//  * @param {string} pattern - Pattern to match (e.g., "menu:branch:123:*")
//  * @returns {Promise<number>} - Number of keys deleted
//  */
// export const deleteCachePattern = async (pattern) => {
//   try {
//     const keys = await redis.keys(pattern);
//     if (keys.length === 0) return 0;

//     const deleted = await redis.del(...keys);
//     logger.info("Redis deleteCachePattern: Success", { pattern, deleted });
//     return deleted;
//   } catch (err) {
//     logger.error("Redis deleteCachePattern: Failed", { pattern, error: err.message });
//     return 0;
//   }
// };

// /**
//  * Invalidate all menu cache for a branch
//  * @param {string} branchId - Branch ID
//  * @returns {Promise<boolean>} - Success status
//  */
// export const invalidateBranchMenu = async (branchId) => {
//   try {
//     const pattern = `menu:branch:${branchId}:*`;
//     await deleteCachePattern(pattern);
//     logger.info("Redis invalidateBranchMenu: Success", { branchId });
//     return true;
//   } catch (err) {
//     logger.error("Redis invalidateBranchMenu: Failed", { branchId, error: err.message });
//     return false;
//   }
// };

// /**
//  * Invalidate product variants cache
//  * @param {string} productId - Product ID
//  * @returns {Promise<boolean>} - Success status
//  */
// export const invalidateProductVariants = async (productId) => {
//   try {
//     const key = CacheKeys.variants(productId);
//     await deleteCache(key);
//     return true;
//   } catch (err) {
//     logger.error("Redis invalidateProductVariants: Failed", { productId, error: err.message });
//     return false;
//   }
// };

// /**
//  * Check if Redis is connected
//  * @returns {boolean} - Connection status
//  */
// export const isRedisConnected = () => {
//   return redis.status === "ready";
// };

// /**
//  * Graceful shutdown
//  */
// export const closeRedis = async () => {
//   try {
//     await redis.quit();
//     logger.info("Redis: Gracefully closed");
//   } catch (err) {
//     logger.error("Redis closeRedis: Failed", { error: err.message });
//   }
// };

// export default redis;