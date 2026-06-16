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
            job: "product-service",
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
      defaultMeta: { service: "product-service" },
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

// Logging helpers for product service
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

  // Category-specific events
  category: {
    created: (categoryId, branchId, data = {}) => {
      getLogger().info('Category created', { event: 'category_created', categoryId, branchId, ...data });
    },
    updated: (categoryId, data = {}) => {
      getLogger().info('Category updated', { event: 'category_updated', categoryId, ...data });
    },
    deleted: (categoryId, data = {}) => {
      getLogger().warn('Category deleted', { event: 'category_deleted', categoryId, ...data });
    },
    fetched: (categoryId, data = {}) => {
      getLogger().info('Category fetched', { event: 'category_fetched', categoryId, ...data });
    },
    fetchedByBranch: (branchId, count, data = {}) => {
      getLogger().info('Categories fetched by branch', { event: 'categories_fetched_by_branch', branchId, count, ...data });
    },
    imageUploaded: (categoryId, imagePath, data = {}) => {
      getLogger().info('Category image uploaded', { event: 'category_image_uploaded', categoryId, imagePath, ...data });
    }
  },

  // Product-specific events
  product: {
    created: (productId, categoryId, data = {}) => {
      getLogger().info('Product created', { event: 'product_created', productId, categoryId, ...data });
    },
    updated: (productId, data = {}) => {
      getLogger().info('Product updated', { event: 'product_updated', productId, ...data });
    },
    deleted: (productId, data = {}) => {
      getLogger().warn('Product deleted', { event: 'product_deleted', productId, ...data });
    },
    fetched: (productId, data = {}) => {
      getLogger().info('Product fetched', { event: 'product_fetched', productId, ...data });
    },
    fetchedByCategory: (categoryId, count, data = {}) => {
      getLogger().info('Products fetched by category', { event: 'products_fetched_by_category', categoryId, count, ...data });
    },
    imageUploaded: (productId, imagePath, data = {}) => {
      getLogger().info('Product image uploaded', { event: 'product_image_uploaded', productId, imagePath, ...data });
    }
  },

  // Variant-specific events
  variant: {
    created: (variantId, productId, variantName, price, data = {}) => {
      getLogger().info('Variant created', { event: 'variant_created', variantId, productId, variantName, price, ...data });
    },
    updated: (variantId, data = {}) => {
      getLogger().info('Variant updated', { event: 'variant_updated', variantId, ...data });
    },
    deleted: (variantId, data = {}) => {
      getLogger().warn('Variant deleted', { event: 'variant_deleted', variantId, ...data });
    },
    fetched: (productId, count, data = {}) => {
      getLogger().info('Variants fetched', { event: 'variants_fetched', productId, count, ...data });
    },
    conflict: (productId, variantName, data = {}) => {
      getLogger().warn('Variant conflict', { event: 'variant_conflict', productId, variantName, ...data });
    },
    disableCheck: (productId, rules, data = {}) => {
      getLogger().info('Variant disable check', { event: 'variant_disable_check', productId, rules, ...data });
    }
  },

  // Menu-specific events
  menu: {
    categoriesFetched: (branchId, count, data = {}) => {
      getLogger().info('Menu categories fetched', { event: 'menu_categories_fetched', branchId, count, ...data });
    },
    productsFetched: (categoryId, count, data = {}) => {
      getLogger().info('Menu products fetched', { event: 'menu_products_fetched', categoryId, count, ...data });
    }
  },

  // Validation events
  validation: {
    failed: (operation, reason, data = {}) => {
      getLogger().warn('Validation failed', { event: 'validation_failed', operation, reason, ...data });
    },
    success: (operation, data = {}) => {
      getLogger().debug('Validation success', { event: 'validation_success', operation, ...data });
    }
  },

  // Ownership verification events
  ownership: {
    verified: (resourceType, resourceId, customerId, data = {}) => {
      getLogger().info('Ownership verified', { event: 'ownership_verified', resourceType, resourceId, customerId, ...data });
    },
    denied: (resourceType, resourceId, customerId, data = {}) => {
      getLogger().warn('Ownership denied', { event: 'ownership_denied', resourceType, resourceId, customerId, ...data });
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
  },

  // Request tracking
  request: {
    started: (reqId, method, path, data = {}) => {
      getLogger().info('Request started', { event: 'request_started', requestId: reqId, method, path, ...data });
    },
    completed: (reqId, method, path, statusCode, durationMs, data = {}) => {
      const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
      getLogger()[level]('Request completed', { 
        event: 'request_completed', 
        requestId: reqId, 
        method, 
        path, 
        statusCode, 
        durationMs, 
        ...data 
      });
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
//     service: "product-service"
//   },
//   transports: [
//     // production friendly (Docker / PM2 / K8s)
//     new winston.transports.Console(),

//     // optional local file
//     new winston.transports.File({
//       filename: "./src/utilities/product-combined.log"
//     })
//   ]
// });

// export default logger;
