import rateLimit from 'express-rate-limit';
import { log } from '../utility/winston-log-bussiness.js';

// Per-IP rate limiting for image uploads
export const uploadRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 uploads per 15 min
  message: 'Too many upload requests. Please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    log.rateLimit.blocked(req.ip, req.path, {
      userId: req.admin?.customer_id,
      userAgent: req.get('user-agent')
    });
    
    res.status(429).json({
      message: 'Too many upload requests. Please try again later.',
      retryAfter: '15 minutes'
    });
  },
  skip: (req) => {
    // Skip rate limit for non-upload requests
    return !req.is('multipart/form-data');
  }
});

// Stricter per-user rate limiting
export const createUserUploadLimiter = () => {
  const userUploads = new Map();
  
  return (req, res, next) => {
    const userId = req.admin?.customer_id;
    if (!userId) return next();
    
    const now = Date.now();
    const userKey = `user_${userId}`;
    const userRecord = userUploads.get(userKey) || { count: 0, resetTime: now + 3600000 };
    
    // Reset if window expired
    if (now > userRecord.resetTime) {
      userRecord.count = 0;
      userRecord.resetTime = now + 3600000; // 1 hour
    }
    
    if (userRecord.count >= 50) { // 50 uploads per hour per user
      log.rateLimit.blocked(req.ip, req.path, {
        userId,
        limit: 'user_hourly',
        count: userRecord.count
      });
      
      return res.status(429).json({
        message: 'Upload limit exceeded. Maximum 50 uploads per hour.',
        retryAfter: Math.ceil((userRecord.resetTime - now) / 60000) + ' minutes'
      });
    }
    
    userRecord.count++;
    userUploads.set(userKey, userRecord);
    
    // Cleanup old entries
    if (userUploads.size > 10000) {
      const oldestKey = userUploads.keys().next().value;
      userUploads.delete(oldestKey);
    }
    
    next();
  };
};