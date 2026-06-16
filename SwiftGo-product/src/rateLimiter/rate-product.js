import rateLimit from 'express-rate-limit';
import { log } from '../utilities/winston-log-product.js';

/********************************************************************
 *                 RATE LIMITERS FOR PRODUCT ROUTES
 ********************************************************************/

// Strict - 10 requests per minute (for delete operations)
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
    log.error('Rate limit exceeded - Strict', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.admin?.customer_id
    });
    res.status(429).json({
      message: 'Too many requests, please slow down',
      retryAfter: '1 minute'
    });
  }
});

// Moderate - 20 requests per minute (for create operations)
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
    log.error('Rate limit exceeded - Moderate', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.admin?.customer_id
    });
    res.status(429).json({
      message: 'Too many requests, please slow down',
      retryAfter: '1 minute'
    });
  }
});

// Standard - 30 requests per minute (for update operations)
export const standardRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30,
  message: {
    message: 'Too many requests, please try again later',
    retryAfter: '1 minute'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.error('Rate limit exceeded - Standard', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.admin?.customer_id
    });
    res.status(429).json({
      message: 'Too many requests, please try again later',
      retryAfter: '1 minute'
    });
  }
});

// Relaxed - 60 requests per minute (for fetch operations)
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
    log.error('Rate limit exceeded - Relaxed', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: req.admin?.customer_id
    });
    res.status(429).json({
      message: 'Too many requests, please try again later',
      retryAfter: '1 minute'
    });
  },
  skip: (req) => {
    // Skip rate limiting for trusted IPs (optional)
    return false;
  }
});