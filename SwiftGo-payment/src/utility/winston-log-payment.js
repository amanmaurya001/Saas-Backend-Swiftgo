// utility/winston-log-payment.js
import winston from "winston";
import LokiTransport from "winston-loki";

let logger = null;
let isInitialized = false;

const sanitizeFormat = winston.format((info) => {
  const sensitiveFields = [
    'password', 'token', 'secret', 'apiKey', 'key_id', 
    'key_secret', 'jwt', 'auth', 'signature', 'razorpay_signature',
    'webhookSecret', 'x-internal-secret'
  ];
  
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
        sanitized[key] = local?.substring(0, 2) + '***@' + domain;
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
    const logLevel = process.env.LOG_LEVEL || (isDev ? 'debug' : 'info');

    const consoleFormat = winston.format.combine(
      winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
      sanitizeFormat(),
      isDev ? winston.format.colorize() : winston.format.uncolorize(),
      winston.format.printf(({ timestamp, level, message, requestId, ...meta }) => {
        const reqId = requestId ? `[${requestId}]` : '';
        
        if (isDev && Object.keys(meta).length > 0) {
          return `${timestamp} ${level} ${reqId}: ${message}\n${JSON.stringify(meta, null, 2)}`;
        }
        return `${timestamp} ${level} ${reqId}: ${message}`;
      })
    );

    const transports = [
      new winston.transports.Console({
        format: consoleFormat,
        level: logLevel
      })
    ];

    if (process.env.LOKI_URL) {
      transports.push(
        new LokiTransport({
          host: process.env.LOKI_URL,
          labels: { 
            job: "payment-service",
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
      format: winston.format.combine(
        winston.format.timestamp(),
        sanitizeFormat(),
        winston.format.json()
      ),
      defaultMeta: { service: "payment-service" },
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

export const log = {
  info: (message, data = {}) => {
    getLogger().info(message, data);
  },
  
  warn: (message, data = {}) => {
    getLogger().warn(message, data);
  },
  
  error: (message, data = {}) => {
    getLogger().error(message, data);
  },
  
  debug: (message, data = {}) => {
    getLogger().debug(message, data);
  },

  security: (message, data = {}) => {
    getLogger().warn(`SECURITY: ${message}`, { type: 'security', ...data });
  },

  performance: (operation, durationMs, data = {}) => {
    if (durationMs > 3000) {
      getLogger().error(`CRITICAL_SLOW: ${operation}`, { operation, durationMs, ...data });
    } else if (durationMs > 1500) {
      getLogger().warn(`SLOW: ${operation}`, { operation, durationMs, ...data });
    } else if (process.env.NODE_ENV !== 'production') {
      getLogger().debug(`PERF: ${operation}`, { operation, durationMs, ...data });
    }
  }
};

export default getLogger;