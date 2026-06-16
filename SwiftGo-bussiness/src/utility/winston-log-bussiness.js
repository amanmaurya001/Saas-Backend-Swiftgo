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
        level: isDev ? 'debug' : 'warn'
      })
    ];

    // Add Loki only if URL is configured
    if (process.env.LOKI_URL) {
      transports.push(
        new LokiTransport({
          host: process.env.LOKI_URL,
          labels: { 
            job: "business-service",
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
      defaultMeta: { service: "business-service" },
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

// Logging helpers for business service
export const log = {
  // General logs
  info: (event, data = {}) => {
    getLogger().info(event, { event, ...data });
  },
  
  warn: (event, data = {}) => {
    getLogger().warn(event, { event, ...data });
  },
  
  error: (event, data = {}) => {
    getLogger().error(event, { event, ...data });
  },
  
  debug: (event, data = {}) => {
    getLogger().debug(event, { event, ...data });
  },

  // Security events
  security: (event, data = {}) => {
    getLogger().warn(`SECURITY: ${event}`, { event, type: 'security', ...data });
  },

  // Performance tracking
  performance: (operation, durationMs, data = {}) => {
    const isDev = process.env.NODE_ENV !== 'production';
    if (durationMs > 1000) {
      getLogger().warn(`SLOW: ${operation}`, { event: operation, durationMs, ...data });
    } else if (isDev) {
      getLogger().debug(`PERF: ${operation}`, { event: operation, durationMs, ...data });
    }
  },

  // Business-specific events
  business: {
    created: (businessId, data = {}) => {
      getLogger().info('Business created', { event: 'business_created', businessId, ...data });
    },
    updated: (businessId, data = {}) => {
      getLogger().info('Business updated', { event: 'business_updated', businessId, ...data });
    },
    deleted: (businessId, data = {}) => {
      getLogger().warn('Business deleted', { event: 'business_deleted', businessId, ...data });
    }
  },

  // Branch-specific events
  branch: {
    created: (branchId, businessId, data = {}) => {
      getLogger().info('Branch created', { event: 'branch_created', branchId, businessId, ...data });
    },
    updated: (branchId, data = {}) => {
      getLogger().info('Branch updated', { event: 'branch_updated', branchId, ...data });
    },
    deleted: (branchId, data = {}) => {
      getLogger().warn('Branch deleted', { event: 'branch_deleted', branchId, ...data });
    },
    statusChanged: (branchId, oldStatus, newStatus, data = {}) => {
      getLogger().info('Branch status changed', { 
        event: 'branch_status_changed', 
        branchId, 
        oldStatus, 
        newStatus, 
        ...data 
      });
    }
  },

  // Staff-specific events
  staff: {
    created: (staffId, branchId, role, data = {}) => {
      getLogger().info('Staff created', { event: 'staff_created', staffId, branchId, role, ...data });
    },
    deleted: (staffId, data = {}) => {
      getLogger().warn('Staff deleted', { event: 'staff_deleted', staffId, ...data });
    },
    login: (staffId, role, data = {}) => {
      getLogger().info('Staff login', { event: 'staff_login', staffId, role, ...data });
    }
  },

  // QR code events
  qr: {
    created: (qrType, branchId, data = {}) => {
      getLogger().info('QR created', { event: 'qr_created', qrType, branchId, ...data });
    },
    deleted: (qrType, qrId, data = {}) => {
      getLogger().info('QR deleted', { event: 'qr_deleted', qrType, qrId, ...data });
    }
  },

  // Rate limiting events
  rateLimit: {
    hit: (ip, endpoint, data = {}) => {
      getLogger().warn('Rate limit hit', { event: 'rate_limit_hit', ip, endpoint, ...data });
    },
    blocked: (ip, endpoint, data = {}) => {
      getLogger().error('Rate limit blocked', { event: 'rate_limit_blocked', ip, endpoint, ...data });
    }
  }
};

export default getLogger;






// import winston from "winston";

// const logger = winston.createLogger({
//   level: "info",
//   format: winston.format.combine(
//     winston.format.timestamp(),
//     winston.format.errors({ stack: true }),
//     winston.format.json()
//   ),
//   defaultMeta: {
//     service: "bussiness-service"
//   },
//   transports: [
//     // production friendly (Docker / PM2 / K8s)
//     new winston.transports.Console(),

//     // optional local file
//     new winston.transports.File({
//       filename: "./src/utility/bussiness-combined.log"
//     })
//   ]
// });

// export default logger;
