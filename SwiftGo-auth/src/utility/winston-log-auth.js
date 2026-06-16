import winston from "winston";
import LokiTransport from "winston-loki";

let logger = null;
let isInitialized = false;

// ===================================
// SENSITIVE FIELD SANITIZER
// ===================================
const sanitizeFormat = winston.format((info) => {
  const sensitiveFields = [
    'password', 'password_hash', 'token', 'secret',
    'apiKey', 'jwt', 'auth', 'otp', 'csrfToken',
    'currentPassword', 'newPassword', 'confirmNewPassword'
  ];

  const sanitize = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    const sanitized = { ...obj };

    for (const key in sanitized) {
      const lowerKey = key.toLowerCase();

      if (sensitiveFields.some(field => lowerKey.includes(field))) {
        sanitized[key] = '***REDACTED***';
      } else if (lowerKey.includes('email') && typeof sanitized[key] === 'string') {
        const parts = sanitized[key].split('@');
        if (parts.length === 2) {
          sanitized[key] = parts[0].substring(0, 2) + '***@' + parts[1];
        }
      } else if (lowerKey.includes('adhar') || lowerKey.includes('aadhar')) {
        if (typeof sanitized[key] === 'string' && sanitized[key].length === 12) {
          sanitized[key] = '****' + sanitized[key].slice(-4);
        }
      } else if (lowerKey.includes('phone') && typeof sanitized[key] === 'string') {
        sanitized[key] = sanitized[key].slice(0, 2) + '****' + sanitized[key].slice(-2);
      } else if (typeof sanitized[key] === 'object') {
        sanitized[key] = sanitize(sanitized[key]);
      }
    }
    return sanitized;
  };

  return sanitize(info);
});

// ===================================
// PRODUCTION ID SANITIZER
// ===================================
const sanitizeProductionData = (data) => {
  if (process.env.NODE_ENV !== 'production') return data;

  const sanitized = { ...data };
  const idsToRemove = [
    'customer_id', 'customerId', 'userId', 'staffId',
    'registration_id', 'address_id', 'business_id', 'branch_id'
  ];

  idsToRemove.forEach(field => {
    if (sanitized[field]) delete sanitized[field];
  });

  return sanitized;
};

// ===================================
// LOGGER INIT
// ===================================
const getLogger = () => {
  if (!logger) {
    const isDev = process.env.NODE_ENV !== 'production';
    // 🔧 EASY SWITCH: change LOG_LEVEL in .env → 'debug' | 'info' | 'warn' | 'error'
    const logLevel = process.env.LOG_LEVEL || (isDev ? 'debug' : 'warn');

    const consoleFormat = winston.format.combine(
      winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
      sanitizeFormat(),
      isDev ? winston.format.colorize() : winston.format.uncolorize(),
      winston.format.printf(({ timestamp, level, message, event, requestId, ...meta }) => {
        const reqId = requestId ? `[${requestId}]` : '';
        const eventTag = event ? `[${event}]` : '';

        if (isDev && Object.keys(meta).length > 0) {
          return `${timestamp} ${level} ${reqId}${eventTag}: ${message}\n${JSON.stringify(meta, null, 2)}`;
        }
        return `${timestamp} ${level} ${reqId}${eventTag}: ${message}`;
      })
    );

    const fileFormat = winston.format.combine(
      winston.format.timestamp(),
      sanitizeFormat(),
      winston.format.json()
    );

    const transports = [
      new winston.transports.Console({
        format: consoleFormat,
        level: logLevel
      })
    ];

    // Loki — sirf tab jab LOKI_URL set ho
    if (process.env.LOKI_URL) {
      transports.push(
        new LokiTransport({
          host: process.env.LOKI_URL,
          labels: {
            job: "auth-service",
            env: process.env.NODE_ENV || "development"
          },
          json: true,
          format: winston.format.json(),
          replaceTimestamp: true,
          gracefulShutdown: true,
          timeout: 30000,
          batching: true,
          interval: 5,
          onConnectionError: (err) => console.error("Loki connection error:", err.message)
        })
      );
    }

    logger = winston.createLogger({
      level: logLevel,
      format: fileFormat,
      defaultMeta: { service: "auth-service" },
      transports
    });

    if (!isInitialized) {
      logger.info('Auth logger initialized', {
        level: logLevel,
        env: process.env.NODE_ENV || 'development',
        lokiEnabled: !!process.env.LOKI_URL
      });
      isInitialized = true;
    }
  }

  return logger;
};

// ===================================
// LOG EXPORT OBJECT
// ===================================
export const log = {
  info: (message, data = {}) => {
    getLogger().info(message, sanitizeProductionData(data));
  },

  warn: (message, data = {}) => {
    getLogger().warn(message, sanitizeProductionData(data));
  },

  error: (message, data = {}) => {
    getLogger().error(message, sanitizeProductionData(data));
  },

  debug: (message, data = {}) => {
    getLogger().debug(message, sanitizeProductionData(data));
  },

  // Security events — login attempts, CSRF, rate limit
  security: (message, data = {}) => {
    getLogger().warn(`SECURITY: ${message}`, {
      type: 'security',
      ...sanitizeProductionData(data)
    });
  },

  // Auth specific events
  auth: {
    loginSuccess: (data = {}) => {
      getLogger().info('Login successful', sanitizeProductionData(data));
    },
    loginFailed: (reason, data = {}) => {
      getLogger().warn(`Login failed - ${reason}`, sanitizeProductionData(data));
    },
    logout: (data = {}) => {
      getLogger().info('Logout', sanitizeProductionData(data));
    },
    passwordChanged: (data = {}) => {
      getLogger().info('Password changed', sanitizeProductionData(data));
    },
    passwordChangeFailed: (reason, data = {}) => {
      getLogger().warn(`Password change failed - ${reason}`, sanitizeProductionData(data));
    }
  },

  // Registration specific events
  register: {
    started: (data = {}) => {
      getLogger().info('Registration attempt started', sanitizeProductionData(data));
    },
    pending: (data = {}) => {
      getLogger().info('Registration pending OTP verification', sanitizeProductionData(data));
    },
    activated: (data = {}) => {
      getLogger().info('User activated successfully', sanitizeProductionData(data));
    },
    failed: (reason, data = {}) => {
      getLogger().warn(`Registration failed - ${reason}`, sanitizeProductionData(data));
    },
    duplicate: (data = {}) => {
      getLogger().warn('Registration failed - duplicate entry', sanitizeProductionData(data));
    }
  },

  // OTP events
  otp: {
    sent: (data = {}) => {
      getLogger().info('OTP sent', sanitizeProductionData(data));
    },
    resent: (data = {}) => {
      getLogger().info('OTP resent', sanitizeProductionData(data));
    },
    verified: (data = {}) => {
      getLogger().info('OTP verified successfully', sanitizeProductionData(data));
    },
    failed: (reason, data = {}) => {
      getLogger().warn(`OTP failed - ${reason}`, sanitizeProductionData(data));
    },
    expired: (data = {}) => {
      getLogger().warn('OTP expired', sanitizeProductionData(data));
    }
  },

  // Profile events
  profile: {
    fetched: (data = {}) => {
      if (process.env.NODE_ENV === 'production') return;
      getLogger().debug('Profile fetched', sanitizeProductionData(data));
    },
    updated: (data = {}) => {
      getLogger().info('Profile updated', sanitizeProductionData(data));
    },
    addressCreated: (data = {}) => {
      getLogger().info('Address created', sanitizeProductionData(data));
    },
    addressUpdated: (data = {}) => {
      getLogger().info('Address updated', sanitizeProductionData(data));
    },
    addressDeleted: (data = {}) => {
      getLogger().info('Address deleted', sanitizeProductionData(data));
    }
  },

  // Rate limit events
  rateLimit: {
    hit: (ip, endpoint, data = {}) => {
      getLogger().warn('Rate limit hit', { ip, endpoint, ...sanitizeProductionData(data) });
    },
    blocked: (ip, endpoint, data = {}) => {
      getLogger().error('Rate limit blocked', { ip, endpoint, ...sanitizeProductionData(data) });
    }
  },

  // Request tracking
  request: {
    started: (reqId, method, path, data = {}) => {
      if (process.env.NODE_ENV === 'production') return;
      getLogger().debug('Request started', {
        requestId: reqId, method, path,
        ...sanitizeProductionData(data)
      });
    },
    completed: (reqId, method, path, statusCode, durationMs, data = {}) => {
      const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
      if (process.env.NODE_ENV === 'production' && level === 'info') return;
      getLogger()[level]('Request completed', {
        requestId: reqId, method, path, statusCode, durationMs,
        ...sanitizeProductionData(data)
      });
    }
  },

  // Validation events
  validation: {
    failed: (operation, reason, data = {}) => {
      getLogger().warn('Validation failed', {
        operation, reason,
        ...sanitizeProductionData(data)
      });
    }
  }
};

// Default export — same as order logger (logger.info / logger.warn etc.)
const defaultLogger = {
  info:  (message, data = {}) => getLogger().info(message,  sanitizeProductionData(data)),
  warn:  (message, data = {}) => getLogger().warn(message,  sanitizeProductionData(data)),
  error: (message, data = {}) => getLogger().error(message, sanitizeProductionData(data)),
  debug: (message, data = {}) => getLogger().debug(message, sanitizeProductionData(data)),
};

export default defaultLogger;