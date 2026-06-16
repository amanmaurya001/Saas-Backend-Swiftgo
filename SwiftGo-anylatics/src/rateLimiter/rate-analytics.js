// middleware/rateLimiter.js
import rateLimit from "express-rate-limit";
import { RedisStore } from 'rate-limit-redis';
import { createClient } from 'redis';

// ========== REDIS CLIENT ==========
let redisClient;
let redisStore;

(async () => {
  try {
    redisClient = createClient({
      socket: {
        host: process.env.REDIS_HOST || 'localhost',
        port: process.env.REDIS_PORT || 6379
      },
      password: process.env.REDIS_PASSWORD || undefined
    });

    redisClient.on('error', (err) => console.log('Redis Client Error', err));
    
    await redisClient.connect();
    console.log('Redis connected successfully');

    redisStore = new RedisStore({
      sendCommand: (...args) => redisClient.sendCommand(args)
    });
  } catch (error) {
    console.log('Redis not available, using memory store:', error.message);
    redisClient = null;
    redisStore = null;
  }
})();

// ========== CUSTOM ERROR HANDLER ==========
const rateLimitErrorHandler = (req, res) => {
  return res.status(429).json({
    success: false,
    error: 'Too many requests. Please try again later.',
    retryAfter: req.rateLimit.resetTime
  });
};

// ========== 1. getTodayStatsByCustomer ==========
export const rateLimitTodayStats = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 20,
  message: {
    success: false,
    error: 'Too many requests. Limit: 20 requests per minute.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:today-stats:'
  }) : undefined
});

// ========== 2. getOrdersPerCategory ==========
export const rateLimitOrdersPerCategory = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 30,
  message: {
    success: false,
    error: 'Too many requests. Limit: 30 requests per minute.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:category-orders:'
  }) : undefined
});

// ========== 3. getAllAboutProducts ==========
export const rateLimitAllAboutProducts = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 30,
  message: {
    success: false,
    error: 'Too many requests. Limit: 30 requests per minute.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:products:'
  }) : undefined
});

// ========== 4. getAllAboutVariants ==========
export const rateLimitAllAboutVariants = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 30,
  message: {
    success: false,
    error: 'Too many requests. Limit: 30 requests per minute.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:variants:'
  }) : undefined
});

// ========== 5. getOverviewAnalytics ==========
export const rateLimitOverviewAnalytics = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 40,
  message: {
    success: false,
    error: 'Too many requests. Limit: 40 requests per minute.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:overview:'
  }) : undefined
});

// ========== 6. getTop20Combos ==========
export const rateLimitTop20Combos = rateLimit({
  windowMs: 2 * 60 * 1000,
  max: 20,
  message: {
    success: false,
    error: 'Too many requests. Limit: 20 requests per 2 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:combos:'
  }) : undefined
});

// ========== GLOBAL ANALYTICS RATE LIMITER ==========
export const globalAnalyticsRateLimit = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 100,
  message: {
    success: false,
    error: 'Too many requests. Global limit: 100 requests per 5 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:global:'
  }) : undefined
});

// ========== IP-BASED RATE LIMITER ==========
export const ipBasedRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  message: {
    success: false,
    error: "Too many requests from this IP. Please try again later."
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitErrorHandler,
  store: redisStore ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: "rl:ip:"
  }) : undefined
});

// ========== GRACEFUL SHUTDOWN ==========
process.on('SIGINT', async () => {
  if (redisClient) {
    await redisClient.quit();
    console.log('Redis connection closed');
  }
  process.exit(0);
});