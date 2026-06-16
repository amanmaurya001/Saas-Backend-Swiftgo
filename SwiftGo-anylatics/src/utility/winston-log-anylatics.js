import winston from "winston";
import LokiTransport from "winston-loki";
import path from "path";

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

    logger = winston.createLogger({
      level: logLevel,
      format: fileFormat,
      defaultMeta: { service: "analytics-service" },
      transports: [
        new winston.transports.Console({
          format: consoleFormat,
          level: isDev ? 'debug' : 'warn'
        }),
        
        // Loki transport for Grafana
        new LokiTransport({
          host: process.env.LOKI_URL ,
          labels: { 
            job: "analytics-service",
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

// Logging helpers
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



// import winston from "winston";

// const logger = winston.createLogger({
//   level: "info",
//   format: winston.format.combine(
//     winston.format.timestamp(),
//     winston.format.errors({ stack: true }),
//     winston.format.json()
//   ),
//   defaultMeta: {
//     service: "auth-service"
//   },
//   transports: [
//     // production friendly (Docker / PM2 / K8s)
//     new winston.transports.Console(),

//     // optional local file
//     new winston.transports.File({
//       filename: "./src/utility/anylatics-combined.log"
//     })
//   ]
// });

// export default logger;
