import winston from "winston";
import path from "path";

// ===================================================================================================
// LAZY WINSTON LOGGER - Initializes on first use (after env is loaded)
// ===================================================================================================

let logger = null;
let isInitialized = false;

const sanitizeFormat = winston.format((info) => {
  const sensitiveFields = ['password', 'token', 'secret', 'apiKey', 'key_id', 'key_secret'];
  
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

// Initialize logger on first use
const getLogger = () => {
  if (!logger) {
    // NOW read env vars (after dotenv has loaded)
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

    logger = winston.createLogger({
      level: logLevel,
      format: fileFormat,
      defaultMeta: { service: "worker-service" },
      transports: [
        new winston.transports.Console({
          format: consoleFormat,
          level: isDev ? 'debug' : 'warn'
        }),
        new winston.transports.File({
          filename: path.join(process.cwd(), 'logs', 'worker.log'),
          maxsize: 10485760,
          maxFiles: 3
        }),
        new winston.transports.File({
          filename: path.join(process.cwd(), 'logs', 'worker-errors.log'),
          level: 'error',
          maxsize: 10485760,
          maxFiles: 3
        })
      ]
    });

    if (!isInitialized) {
      logger.info('Logger initialized', { 
        level: logLevel, 
        env: process.env.NODE_ENV || 'development' 
      });
      isInitialized = true;
    }
  }
  
  return logger;
};

// Logging helpers - call getLogger() on each use
export const log = {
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

  security: (event, data = {}) => {
    getLogger().warn(`SECURITY: ${event}`, { event, type: 'security', ...data });
  },

  performance: (operation, durationMs, data = {}) => {
    const isDev = process.env.NODE_ENV !== 'production';
    if (durationMs > 1000) {
      getLogger().warn(`SLOW: ${operation}`, { event: operation, durationMs, ...data });
    } else if (isDev) {
      getLogger().debug(`PERF: ${operation}`, { event: operation, durationMs, ...data });
    }
  }
};

export default getLogger;