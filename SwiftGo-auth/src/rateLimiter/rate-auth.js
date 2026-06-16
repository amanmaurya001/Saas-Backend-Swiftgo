// ===================================================================================================
// RATE LIMITING MIDDLEWARE
// ===================================================================================================
// Protection against brute force attacks and abuse
// - Login attempt tracking per username and IP
// - Configurable lockout periods
// - Automatic cleanup of old entries
// - Memory-efficient with TTL management
// ===================================================================================================

import logger from "../utility/winston-log-auth.js";

// ===================================================================================================
// RATE LIMITER CONFIGURATION
// ===================================================================================================

const config = {
  login: {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000, // 15 minutes
    lockoutMs: 15 * 60 * 1000, // 15 minutes lockout
    message: "Too many login attempts. Please try again later."
  },
  passwordChange: {
    maxAttempts: 3,
    windowMs: 60 * 60 * 1000, // 1 hour
    lockoutMs: 30 * 60 * 1000, // 30 minutes lockout
    message: "Too many password change attempts. Please try again later."
  },
  general: {
    maxAttempts: 100,
    windowMs: 15 * 60 * 1000, // 15 minutes
    lockoutMs: 15 * 60 * 1000,
    message: "Too many requests. Please slow down."
  }
};

// ===================================================================================================
// IN-MEMORY STORAGE
// ===================================================================================================

class RateLimitStore {
  constructor() {
    this.store = new Map();
    this.startCleanupInterval();
  }

  /**
   * Get attempt record for identifier
   */
  get(identifier) {
    return this.store.get(identifier);
  }

  /**
   * Set attempt record for identifier
   */
  set(identifier, data) {
    this.store.set(identifier, {
      ...data,
      lastUpdated: Date.now()
    });
  }

  /**
   * Delete attempt record
   */
  delete(identifier) {
    this.store.delete(identifier);
  }

  /**
   * Check if identifier exists
   */
  has(identifier) {
    return this.store.has(identifier);
  }

  /**
   * Get all identifiers
   */
  keys() {
    return Array.from(this.store.keys());
  }

  /**
   * Clean up old entries every 5 minutes
   */
  startCleanupInterval() {
    setInterval(() => {
      const now = Date.now();
      const maxAge = 60 * 60 * 1000; // Remove entries older than 1 hour

      for (const [identifier, data] of this.store.entries()) {
        if (now - data.lastUpdated > maxAge) {
          this.store.delete(identifier);
        }
      }

      logger.info("Rate limiter cleanup completed", {
        remainingEntries: this.store.size,
        timestamp: new Date().toISOString()
      });
    }, 5 * 60 * 1000); // Run every 5 minutes
  }

  /**
   * Get store size
   */
  size() {
    return this.store.size;
  }

  /**
   * Clear all entries (use with caution)
   */
  clear() {
    this.store.clear();
  }
}

// Create store instances
const loginAttempts = new RateLimitStore();
const passwordChangeAttempts = new RateLimitStore();
const generalAttempts = new RateLimitStore();

// ===================================================================================================
// CORE RATE LIMITING LOGIC
// ===================================================================================================

/**
 * Check rate limit for a given identifier
 * @param {string} identifier - Unique identifier (username, IP, etc.)
 * @param {object} limitsConfig - Rate limit configuration
 * @param {RateLimitStore} store - Storage for attempts
 * @returns {object} - { allowed: boolean, error?: string, remainingAttempts?: number }
 */
const checkLimit = (identifier, limitsConfig, store) => {
  const now = Date.now();
  const attempts = store.get(identifier);

  // No previous attempts - allow and create new record
  if (!attempts) {
    store.set(identifier, {
      count: 1,
      firstAttempt: now,
      lockedUntil: null
    });
    return { 
      allowed: true, 
      remainingAttempts: limitsConfig.maxAttempts - 1 
    };
  }

  // Check if currently locked out
  if (attempts.lockedUntil && now < attempts.lockedUntil) {
    const remainingMinutes = Math.ceil((attempts.lockedUntil - now) / 60000);
    const remainingSeconds = Math.ceil((attempts.lockedUntil - now) / 1000);
    
    const timeMessage = remainingMinutes >= 1 
      ? `${remainingMinutes} minute${remainingMinutes > 1 ? 's' : ''}`
      : `${remainingSeconds} second${remainingSeconds > 1 ? 's' : ''}`;

    return { 
      allowed: false, 
      error: `${limitsConfig.message} Try again in ${timeMessage}.`,
      lockedUntil: attempts.lockedUntil
    };
  }

  // Lockout expired - reset counter
  if (attempts.lockedUntil && now >= attempts.lockedUntil) {
    store.set(identifier, {
      count: 1,
      firstAttempt: now,
      lockedUntil: null
    });
    return { 
      allowed: true, 
      remainingAttempts: limitsConfig.maxAttempts - 1 
    };
  }

  // Window expired - reset counter
  if (now - attempts.firstAttempt > limitsConfig.windowMs) {
    store.set(identifier, {
      count: 1,
      firstAttempt: now,
      lockedUntil: null
    });
    return { 
      allowed: true, 
      remainingAttempts: limitsConfig.maxAttempts - 1 
    };
  }

  // Increment attempt counter
  attempts.count++;
  
  // Check if max attempts exceeded
  if (attempts.count >= limitsConfig.maxAttempts) {
    attempts.lockedUntil = now + limitsConfig.lockoutMs;
    store.set(identifier, attempts);
    
    const lockoutMinutes = Math.ceil(limitsConfig.lockoutMs / 60000);
    
    return { 
      allowed: false, 
      error: `${limitsConfig.message} Account locked for ${lockoutMinutes} minute${lockoutMinutes > 1 ? 's' : ''}.`,
      lockedUntil: attempts.lockedUntil
    };
  }

  // Still within limits
  store.set(identifier, attempts);
  return { 
    allowed: true, 
    remainingAttempts: limitsConfig.maxAttempts - attempts.count 
  };
};

/**
 * Reset rate limit for identifier
 */
const resetLimit = (identifier, store) => {
  store.delete(identifier);
};

// ===================================================================================================
// MIDDLEWARE FUNCTIONS
// ===================================================================================================

/**
 * Rate limit login attempts
 * Tracks by username + IP combination
 */
export const rateLimitLogin = (req, res, next) => {
  try {
    const username = req.body.username || req.validatedData?.username || 'unknown';
    const ip = req.ip || req.connection.remoteAddress || 'unknown';
    const identifier = `login:${username}:${ip}`;

    const result = checkLimit(identifier, config.login, loginAttempts);

    if (!result.allowed) {
      logger.warn("Login rate limit exceeded", {
        username,
        ip,
        lockedUntil: result.lockedUntil ? new Date(result.lockedUntil).toISOString() : null,
        timestamp: new Date().toISOString()
      });
      return res.status(429).json({ error: result.error });
    }

    // Attach identifier to request for later use
    req.rateLimitIdentifier = identifier;
    req.remainingAttempts = result.remainingAttempts;

    next();
  } catch (err) {
    logger.error("Rate limit check error - login", {
      errorMessage: err.message,
      errorStack: err.stack,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    // Allow request to proceed on error
    next();
  }
};

/**
 * Rate limit password change attempts
 * Tracks by customer_id + IP
 */
export const rateLimitPasswordChange = (req, res, next) => {
  try {
    const customerId = req.admin?.customer_id || 'unknown';
    const ip = req.ip || req.connection.remoteAddress || 'unknown';
    const identifier = `pwd:${customerId}:${ip}`;

    const result = checkLimit(identifier, config.passwordChange, passwordChangeAttempts);

    if (!result.allowed) {
      logger.warn("Password change rate limit exceeded", {
        customerId,
        ip,
        lockedUntil: result.lockedUntil ? new Date(result.lockedUntil).toISOString() : null,
        timestamp: new Date().toISOString()
      });
      return res.status(429).json({ error: result.error });
    }

    req.rateLimitIdentifier = identifier;
    req.remainingAttempts = result.remainingAttempts;

    next();
  } catch (err) {
    logger.error("Rate limit check error - password change", {
      errorMessage: err.message,
      errorStack: err.stack,
      customerId: req.admin?.customer_id,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    next();
  }
};

/**
 * General rate limiter for API endpoints
 * Tracks by IP address
 */
export const rateLimitGeneral = (req, res, next) => {
  try {
    const ip = req.ip || req.connection.remoteAddress || 'unknown';
    const identifier = `general:${ip}`;

    const result = checkLimit(identifier, config.general, generalAttempts);

    if (!result.allowed) {
      logger.warn("General rate limit exceeded", {
        ip,
        path: req.path,
        method: req.method,
        lockedUntil: result.lockedUntil ? new Date(result.lockedUntil).toISOString() : null,
        timestamp: new Date().toISOString()
      });
      return res.status(429).json({ error: result.error });
    }

    next();
  } catch (err) {
    logger.error("Rate limit check error - general", {
      errorMessage: err.message,
      errorStack: err.stack,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    next();
  }
};

/**
 * Reset rate limit on successful operation
 * Call this after successful login/password change
 */
export const resetRateLimit = (identifier, type = 'login') => {
  try {
    if (type === 'login') {
      resetLimit(identifier, loginAttempts);
    } else if (type === 'password') {
      resetLimit(identifier, passwordChangeAttempts);
    }

    logger.info("Rate limit reset", {
      identifier,
      type,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    logger.error("Rate limit reset error", {
      identifier,
      type,
      errorMessage: err.message,
      timestamp: new Date().toISOString()
    });
  }
};

// ===================================================================================================
// UTILITY FUNCTIONS
// ===================================================================================================

/**
 * Get current rate limit status for debugging
 */
export const getRateLimitStatus = () => {
  return {
    login: {
      activeEntries: loginAttempts.size(),
      config: config.login
    },
    passwordChange: {
      activeEntries: passwordChangeAttempts.size(),
      config: config.passwordChange
    },
    general: {
      activeEntries: generalAttempts.size(),
      config: config.general
    }
  };
};

/**
 * Clear all rate limit data (use only for testing)
 */
export const clearAllRateLimits = () => {
  loginAttempts.clear();
  passwordChangeAttempts.clear();
  generalAttempts.clear();
  
  logger.warn("All rate limits cleared", {
    timestamp: new Date().toISOString()
  });
};