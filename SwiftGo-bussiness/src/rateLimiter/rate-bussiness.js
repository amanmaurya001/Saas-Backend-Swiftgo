// rate-bussiness.js
import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import redis from '../utilities/redis.js';
import { log } from '../utility/winston-log-bussiness.js';

// 1. STRICT
export const strictRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  store: new RedisStore({
    sendCommand: (...args) => redis.call(...args),
    prefix: 'rl:strict:',
  }),
  message: {
    error: 'Too many requests from this IP, please try again after 15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.rateLimit.blocked(req.ip, req.path, { method: req.method });
    res.status(429).json({
      error: 'Too many requests from this IP, please try again after 15 minutes'
    });
  },
  skip: (req, res) => {
    // Log hits before blocking
    if (req.rateLimit && req.rateLimit.remaining < 5) {
      log.rateLimit.hit(req.ip, req.path, { 
        remaining: req.rateLimit.remaining,
        method: req.method 
      });
    }
    return false;
  }
});

// 2. MODERATE
export const moderateRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  store: new RedisStore({
    sendCommand: (...args) => redis.call(...args),
    prefix: 'rl:moderate:',
  }),
  message: {
    error: 'Too many requests from this IP, please try again after 15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.rateLimit.blocked(req.ip, req.path, { method: req.method });
    res.status(429).json({
      error: 'Too many requests from this IP, please try again after 15 minutes'
    });
  }
});

// 3. STANDARD
export const standardRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  store: new RedisStore({
    sendCommand: (...args) => redis.call(...args),
    prefix: 'rl:standard:',
  }),
  message: {
    error: 'Request limit exceeded from this IP, please try again later'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.rateLimit.blocked(req.ip, req.path, { method: req.method });
    res.status(429).json({
      error: 'Request limit exceeded from this IP, please try again later'
    });
  }
});

// 4. RELAXED
export const relaxedRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  store: new RedisStore({
    sendCommand: (...args) => redis.call(...args),
    prefix: 'rl:relaxed:',
  }),
  message: {
    error: 'Rate limit exceeded from this IP'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.rateLimit.blocked(req.ip, req.path, { method: req.method });
    res.status(429).json({
      error: 'Rate limit exceeded from this IP'
    });
  }
});