import rateLimit from 'express-rate-limit';
import { log } from '../utility/winston-log-order.js';

/********************************************************************
 *                 RATE LIMITERS FOR ORDER ROUTES
 ********************************************************************/

// Critical - 5 requests per minute (for payment/order placement operations)
export const criticalRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 5,
  message: {
    message: 'Too many order attempts, please wait before trying again',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.security('Rate limit exceeded - Critical', {
      event: 'rate_limit_critical',
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.user?.userId,
      userType: req.user?.userType
    });
    res.status(429).json({
      success: false,
      message: 'Too many order attempts, please wait before trying again',
      retryAfter: '1 minute'
    });
  }
});

// Strict - 10 requests per minute (for cart modifications, delete operations)
export const strictRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 10,
  message: {
    message: 'Too many requests, please slow down',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.security('Rate limit exceeded - Strict', {
      event: 'rate_limit_strict',
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.user?.userId,
      userType: req.user?.userType
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests, please slow down',
      retryAfter: '1 minute'
    });
  }
});

// Moderate - 20 requests per minute (for add to cart, quantity updates)
export const moderateRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 20,
  message: {
    message: 'Too many requests, please slow down',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.security('Rate limit exceeded - Moderate', {
      event: 'rate_limit_moderate',
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.user?.userId,
      userType: req.user?.userType
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests, please slow down',
      retryAfter: '1 minute'
    });
  }
});

// Standard - 40 requests per minute (for kitchen operations, order history)
export const standardRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 40,
  message: {
    message: 'Too many requests, please try again later',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.security('Rate limit exceeded - Standard', {
      event: 'rate_limit_standard',
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.user?.userId,
      userType: req.user?.userType
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests, please try again later',
      retryAfter: '1 minute'
    });
  }
});

// Relaxed - 60 requests per minute (for fetch operations - menu, cart, categories)
export const relaxedRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 60,
  message: {
    message: 'Too many requests, please try again later',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.security('Rate limit exceeded - Relaxed', {
      event: 'rate_limit_relaxed',
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.user?.userId,
      userType: req.user?.userType
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests, please try again later',
      retryAfter: '1 minute'
    });
  }
});

// Guest Rate Limiter - 30 requests per minute (specifically for guest operations)
export const guestRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30,
  message: {
    message: 'Too many requests, please slow down',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.security('Rate limit exceeded - Guest', {
      event: 'rate_limit_guest',
      ip: req.ip,
      path: req.path,
      method: req.method,
      guestId: req.guest?.guestId
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests, please slow down',
      retryAfter: '1 minute'
    });
  }
});