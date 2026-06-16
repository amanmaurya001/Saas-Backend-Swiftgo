import winston from "winston";
import LokiTransport from "winston-loki";

let logger = null;
let isInitialized = false;

const sanitizeFormat = winston.format((info) => {
  const sensitiveFields = ['password', 'token', 'secret', 'apiKey', 'key_id', 'key_secret', 'jwt', 'auth'];
  
  const sanitize = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    const sanitized = { ...obj };
    
    for (const key in sanitized) {
      const lowerKey = key.toLowerCase();
      
      if (sensitiveFields.some(field => lowerKey.includes(field))) {
        sanitized[key] = '***REDACTED***';
      }
      else if (lowerKey.includes('email') && typeof sanitized[key] === 'string') {
        const [local, domain] = sanitized[key].split('@');
        sanitized[key] = local.substring(0, 2) + '***@' + domain;
      }
      else if (typeof sanitized[key] === 'object') {
        sanitized[key] = sanitize(sanitized[key]);
      }
    }
    return sanitized;
  };
  
  return sanitize(info);
});

// Sanitize IDs in production
const sanitizeProductionData = (data) => {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) return data;
  
  const sanitized = { ...data };
  const idsToRemove = [
    'adminId', 'userId', 'customerId', 'customer_id', 
    'staffId', 'guestId', 'orderId', 'productId', 
    'variantId', 'categoryId', 'branchId'
  ];
  
  idsToRemove.forEach(field => {
    if (sanitized[field]) {
      delete sanitized[field];
    }
  });
  
  return sanitized;
};

const getLogger = () => {
  if (!logger) {
    const isDev = process.env.NODE_ENV !== 'production';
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

    // Add Loki only if URL is configured
    if (process.env.LOKI_URL) {
      transports.push(
        new LokiTransport({
          host: process.env.LOKI_URL,
          labels: { 
            job: "order-service",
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
      defaultMeta: { service: "order-service" },
      transports
    });

    if (!isInitialized) {
      logger.info('Logger initialized', { 
        level: logLevel, 
        env: process.env.NODE_ENV || 'development',
        lokiEnabled: !!process.env.LOKI_URL
      });
      isInitialized = true;
    }
  }
  
  return logger;
};

// General logging methods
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

  // Security events
  security: (message, data = {}) => {
    getLogger().warn(`SECURITY: ${message}`, { type: 'security', ...sanitizeProductionData(data) });
  },

  // Performance tracking
  performance: (operation, durationMs, data = {}) => {
    const isDev = process.env.NODE_ENV !== 'production';
    if (durationMs > 1000) {
      getLogger().warn(`SLOW: ${operation}`, { operation, durationMs, ...sanitizeProductionData(data) });
    } else if (isDev) {
      getLogger().debug(`PERF: ${operation}`, { operation, durationMs, ...sanitizeProductionData(data) });
    }
  },

  // Request tracking
  request: {
    started: (reqId, method, path, data = {}) => {
      // Production me normal requests skip karo
      if (process.env.NODE_ENV === 'production') return;
      
      getLogger().info('Request started', { 
        requestId: reqId, 
        method, 
        path, 
        ...sanitizeProductionData(data) 
      });
    },
    completed: (reqId, method, path, statusCode, durationMs, data = {}) => {
      const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
      
      // Production me sirf errors aur warnings log karo
      if (process.env.NODE_ENV === 'production' && level === 'info') return;
      
      getLogger()[level]('Request completed', { 
        requestId: reqId, 
        method, 
        path, 
        statusCode, 
        durationMs, 
        ...sanitizeProductionData(data)
      });
    }
  },

  // Rate limiting events
  rateLimit: {
    hit: (ip, endpoint, data = {}) => {
      getLogger().warn('Rate limit hit', { 
        ip, 
        endpoint, 
        ...sanitizeProductionData(data) 
      });
    },
    blocked: (ip, endpoint, data = {}) => {
      getLogger().error('Rate limit blocked', { 
        ip, 
        endpoint, 
        ...sanitizeProductionData(data) 
      });
    }
  },

  // Validation events
  validation: {
    failed: (operation, reason, data = {}) => {
      getLogger().warn('Validation failed', { 
        operation, 
        reason, 
        ...sanitizeProductionData(data) 
      });
    },
    success: (operation, data = {}) => {
      getLogger().debug('Validation success', { 
        operation, 
        ...sanitizeProductionData(data) 
      });
    }
  }
};

export default getLogger;


// import winston from "winston";
// import LokiTransport from "winston-loki";

// let logger = null;
// let isInitialized = false;

// const sanitizeFormat = winston.format((info) => {
//   const sensitiveFields = ['password', 'token', 'secret', 'apiKey', 'key_id', 'key_secret', 'jwt', 'auth'];
  
//   const sanitize = (obj) => {
//     if (!obj || typeof obj !== 'object') return obj;
//     const sanitized = { ...obj };
    
//     for (const key in sanitized) {
//       const lowerKey = key.toLowerCase();
      
//       if (sensitiveFields.some(field => lowerKey.includes(field))) {
//         sanitized[key] = '***REDACTED***';
//       }
//       else if (lowerKey.includes('email') && typeof sanitized[key] === 'string') {
//         const [local, domain] = sanitized[key].split('@');
//         sanitized[key] = local.substring(0, 2) + '***@' + domain;
//       }
//       else if (typeof sanitized[key] === 'object') {
//         sanitized[key] = sanitize(sanitized[key]);
//       }
//     }
//     return sanitized;
//   };
  
//   return sanitize(info);
// });

// const getLogger = () => {
//   if (!logger) {
//     const isDev = process.env.NODE_ENV !== 'production';
//     const logLevel = process.env.LOG_LEVEL || (isDev ? 'debug' : 'warn');

//     const consoleFormat = winston.format.combine(
//       winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
//       sanitizeFormat(),
//       isDev ? winston.format.colorize() : winston.format.uncolorize(),
//       winston.format.printf(({ timestamp, level, message, event, requestId, ...meta }) => {
//         const reqId = requestId ? `[${requestId}]` : '';
//         const eventTag = event ? `[${event}]` : '';
        
//         if (isDev && Object.keys(meta).length > 0) {
//           return `${timestamp} ${level} ${reqId}${eventTag}: ${message}\n${JSON.stringify(meta, null, 2)}`;
//         }
//         return `${timestamp} ${level} ${reqId}${eventTag}: ${message}`;
//       })
//     );

//     const fileFormat = winston.format.combine(
//       winston.format.timestamp(),
//       sanitizeFormat(),
//       winston.format.json()
//     );

// const transports = [
//   new winston.transports.Console({
//     format: consoleFormat,
//     level: logLevel  // ✅ Use logLevel variable
//   })
// ];

//     // Add Loki only if URL is configured
//     if (process.env.LOKI_URL) {
//       transports.push(
//         new LokiTransport({
//           host: process.env.LOKI_URL,
//           labels: { 
//             job: "order-service",
//             env: process.env.NODE_ENV || "development"
//           },
//           json: true,
//           format: winston.format.json(),
//           replaceTimestamp: true,
//           gracefulShutdown: true,
//           timeout: 30000,
//           batching: true,
//           interval: 5,
//           onConnectionError: (err) => console.error("Loki connection error:", err.message)
//         })
//       );
//     }

//     logger = winston.createLogger({
//       level: logLevel,
//       format: fileFormat,
//       defaultMeta: { service: "order-service" },
//       transports
//     });

//     if (!isInitialized) {
//       logger.info('Logger initialized', { 
//         level: logLevel, 
//         env: process.env.NODE_ENV || 'development',
//         lokiEnabled: !!process.env.LOKI_URL
//       });
//       isInitialized = true;
//     }
//   }
  
//   return logger;
// };

// // General logging methods
// export const log = {
//   info: (message, data = {}) => {
//     getLogger().info(message, data);
//   },
  
//   warn: (message, data = {}) => {
//     getLogger().warn(message, data);
//   },
  
//   error: (message, data = {}) => {
//     getLogger().error(message, data);
//   },
  
//   debug: (message, data = {}) => {
//     getLogger().debug(message, data);
//   },

//   // Security events
//   security: (message, data = {}) => {
//     getLogger().warn(`SECURITY: ${message}`, { type: 'security', ...data });
//   },

//   // Performance tracking
//   performance: (operation, durationMs, data = {}) => {
//     const isDev = process.env.NODE_ENV !== 'production';
//     if (durationMs > 1000) {
//       getLogger().warn(`SLOW: ${operation}`, { operation, durationMs, ...data });
//     } else if (isDev) {
//       getLogger().debug(`PERF: ${operation}`, { operation, durationMs, ...data });
//     }
//   },

//   // Request tracking
//   request: {
//     started: (reqId, method, path, data = {}) => {
//       getLogger().info('Request started', { requestId: reqId, method, path, ...data });
//     },
//     completed: (reqId, method, path, statusCode, durationMs, data = {}) => {
//       const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
//       getLogger()[level]('Request completed', { 
//         requestId: reqId, 
//         method, 
//         path, 
//         statusCode, 
//         durationMs, 
//         ...data 
//       });
//     }
//   },

//   // Rate limiting events
//   rateLimit: {
//     hit: (ip, endpoint, data = {}) => {
//       getLogger().warn('Rate limit hit', { ip, endpoint, ...data });
//     },
//     blocked: (ip, endpoint, data = {}) => {
//       getLogger().error('Rate limit blocked', { ip, endpoint, ...data });
//     }
//   },

//   // Validation events
//   validation: {
//     failed: (operation, reason, data = {}) => {
//       getLogger().warn('Validation failed', { operation, reason, ...data });
//     },
//     success: (operation, data = {}) => {
//       getLogger().debug('Validation success', { operation, ...data });
//     }
//   }
// };

// export default getLogger;