import rateLimit from 'express-rate-limit';
import logger from '../utility/winston-log-auth.js';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * RATE LIMITER MIDDLEWARE
 * Protects against: Brute Force, DDoS, API Abuse, Credential Stuffing
 * ═══════════════════════════════════════════════════════════════════════
 */

// Custom key generator - combines IP and user identifier
const generateKey = (req) => {
  const userId = req.admin?.customer_id || req.staff?.staffId || 'anonymous';
  return `${req.ip}-${userId}`;
};

// Custom handler for rate limit exceeded
const rateLimitHandler = (req, res) => {
  logger.warn('Rate limit exceeded', {
    ip: req.ip,
    path: req.path,
    method: req.method,
    userId: req.admin?.customer_id || req.staff?.staffId || 'anonymous',
    timestamp: new Date().toISOString()
  });

  return res.status(429).json({
    success: false,
    message: 'Too many requests. Please try again later.',
    retryAfter: Math.ceil(res.getHeader('Retry-After') || 60)
  });
};

// Skip successful requests from counting (only count failures for auth)
const skipSuccessfulRequests = (req, res) => {
  return res.statusCode < 400;
};

/**
 * ═══════════════════════════════════════════════════════════════════════
 * AUTHENTICATION RATE LIMITER
 * 5 attempts per 15 minutes - Prevents brute force attacks
 * ═══════════════════════════════════════════════════════════════════════
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  message: 'Too many authentication attempts. Please try again after 15 minutes.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler,
  skip: skipSuccessfulRequests
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * PASSWORD CHANGE RATE LIMITER
 * 3 attempts per hour - Prevents password brute forcing
 * ═══════════════════════════════════════════════════════════════════════
 */
export const passwordChangeRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3,
  message: 'Too many password change attempts. Please try again after 1 hour.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * PROFILE UPDATE RATE LIMITER
 * 10 updates per hour - Prevents spam updates
 * ═══════════════════════════════════════════════════════════════════════
 */
export const profileUpdateRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: 'Too many update requests. Please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * ADDRESS OPERATIONS RATE LIMITER
 * 20 operations per hour (create, update, delete)
 * ═══════════════════════════════════════════════════════════════════════
 */
export const addressOperationsRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  message: 'Too many address operations. Please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * GENERAL API RATE LIMITER
 * 100 requests per 15 minutes for general endpoints
 * ═══════════════════════════════════════════════════════════════════════
 */
export const generalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: 'Too many requests. Please slow down.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * READ-ONLY RATE LIMITER
 * 200 requests per 15 minutes for GET endpoints
 * ═══════════════════════════════════════════════════════════════════════
 */
export const readOnlyRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  message: 'Too many requests. Please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * CREATE OPERATIONS LIMITER
 * 10 create operations per hour - Prevents spam creation
 * ═══════════════════════════════════════════════════════════════════════
 */
export const createOperationsRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: 'Too many creation requests. Please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

/**
 * ═══════════════════════════════════════════════════════════════════════
 * USERNAME UPDATE RATE LIMITER
 * 3 updates per day - Prevents username abuse
 * ═══════════════════════════════════════════════════════════════════════
 */
export const usernameUpdateRateLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000, // 24 hours
  max: 3,
  message: 'Username can only be updated 3 times per day.',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: generateKey,
  handler: rateLimitHandler
});

// Export all limiters
export default {
  authRateLimiter,
  passwordChangeRateLimiter,
  profileUpdateRateLimiter,
  addressOperationsRateLimiter,
  generalRateLimiter,
  readOnlyRateLimiter,
  createOperationsRateLimiter,
  usernameUpdateRateLimiter
};