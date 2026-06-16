import winston from "winston";
import path from "path";

let logger = null;

const sanitizeFormat = winston.format((info) => {
  const sensitiveFields = ['password', 'token', 'secret', 'apiKey', 'auth'];
  
  const sanitize = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    const sanitized = { ...obj };
    
    for (const key in sanitized) {
      if (sensitiveFields.some(field => key.toLowerCase().includes(field))) {
        sanitized[key] = '***REDACTED***';
      } else if (typeof sanitized[key] === 'object') {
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
      winston.format.timestamp({ format: 'HH:mm:ss' }),
      sanitizeFormat(),
      isDev ? winston.format.colorize() : winston.format.uncolorize(),
      winston.format.printf(({ timestamp, level, message, event, socketId, ...meta }) => {
        const sid = socketId ? `[${socketId.slice(0, 8)}]` : '';
        const eventTag = event ? `[${event}]` : '';
        
        if (isDev && Object.keys(meta).length > 0) {
          return `${timestamp} ${level} ${sid}${eventTag}: ${message}\n${JSON.stringify(meta, null, 2)}`;
        }
        return `${timestamp} ${level} ${sid}${eventTag}: ${message}`;
      })
    );

    logger = winston.createLogger({
      level: logLevel,
      defaultMeta: { service: "realtime-socket-service" },
      transports: [
        new winston.transports.Console({ format: consoleFormat }),
        new winston.transports.File({
          filename: path.join(process.cwd(), 'logs', 'realtime.log'),
          maxsize: 10485760,
          maxFiles: 5
        }),
        new winston.transports.File({
          filename: path.join(process.cwd(), 'logs', 'errors.log'),
          level: 'error',
          maxsize: 10485760,
          maxFiles: 5
        })
      ]
    });

    logger.info('⚡ Realtime Logger initialized', { level: logLevel });
  }
  
  return logger;
};

export const log = {
  info: (event, data = {}) => getLogger().info(event, { event, ...data }),
  warn: (event, data = {}) => getLogger().warn(event, { event, ...data }),
  error: (event, data = {}) => getLogger().error(event, { event, ...data }),
  debug: (event, data = {}) => getLogger().debug(event, { event, ...data }),
  
  // Socket specific
  socketConnect: (socketId, data = {}) => 
    getLogger().info('Socket connected', { event: 'socket:connect', socketId, ...data }),
  
  socketDisconnect: (socketId, reason, data = {}) => 
    getLogger().info('Socket disconnected', { event: 'socket:disconnect', socketId, reason, ...data }),
  
  redisEvent: (channel, data = {}) => 
    getLogger().debug('Redis message', { event: 'redis:message', channel, ...data }),
  
  securityEvent: (event, data = {}) => 
    getLogger().warn(`🔒 SECURITY: ${event}`, { event, type: 'security', ...data }),
};

export default getLogger;