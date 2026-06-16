import client from 'prom-client';

const register = new client.Registry();

// Default metrics (CPU, memory, etc.) - 5 seconds
client.collectDefaultMetrics({ 
  register,
  timeout: 5000
});

/********************************************************************
 *                 CUSTOM METRICS
 ********************************************************************/

// 1. HTTP Request Counter - Total requests per endpoint
const httpRequestCounter = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

// 2. HTTP Request Duration - Response time tracking
const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.1, 0.3, 0.5, 1, 2, 5, 10], // Response time buckets
  registers: [register]
});

// 3. Active Requests - Concurrent requests
const activeRequests = new client.Gauge({
  name: 'http_requests_active',
  help: 'Number of active HTTP requests',
  labelNames: ['method', 'route'],
  registers: [register]
});

// 4. Error Rate - Track failures
const httpErrorCounter = new client.Counter({
  name: 'http_errors_total',
  help: 'Total number of HTTP errors (4xx, 5xx)',
  labelNames: ['method', 'route', 'status_code', 'error_type'],
  registers: [register]
});

// 5. Business Operations Counter
const businessOpsCounter = new client.Counter({
  name: 'business_operations_total',
  help: 'Business-specific operations counter',
  labelNames: ['operation', 'status'],
  registers: [register]
});

// 6. Database Query Duration
const dbQueryDuration = new client.Histogram({
  name: 'db_query_duration_seconds',
  help: 'Database query duration in seconds',
  labelNames: ['operation', 'table'],
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 2],
  registers: [register]
});

// 7. Rate Limit Hits
const rateLimitCounter = new client.Counter({
  name: 'rate_limit_hits_total',
  help: 'Total rate limit hits',
  labelNames: ['route', 'limit_type'],
  registers: [register]
});

// 8. Auth Failures
const authFailureCounter = new client.Counter({
  name: 'auth_failures_total',
  help: 'Total authentication failures',
  labelNames: ['type', 'reason'],
  registers: [register]
});

/********************************************************************
 *                 MIDDLEWARE
 ********************************************************************/

export const metricsMiddleware = (req, res, next) => {
  const start = Date.now();
  const route = req.route?.path || req.path;
  
  // Increment active requests
  activeRequests.inc({ method: req.method, route });
  
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    const statusCode = res.statusCode;
    
    // Decrement active requests
    activeRequests.dec({ method: req.method, route });
    
    // Record total requests
    httpRequestCounter.inc({
      method: req.method,
      route,
      status_code: statusCode
    });
    
    // Record request duration
    httpRequestDuration.observe({
      method: req.method,
      route,
      status_code: statusCode
    }, duration);
    
    // Track errors (4xx, 5xx)
    if (statusCode >= 400) {
      const errorType = statusCode >= 500 ? 'server_error' : 'client_error';
      httpErrorCounter.inc({
        method: req.method,
        route,
        status_code: statusCode,
        error_type: errorType
      });
    }
  });
  
  next();
};

/********************************************************************
 *                 HELPER FUNCTIONS
 ********************************************************************/

// Track business operations
export const trackBusinessOp = (operation, status) => {
  businessOpsCounter.inc({ operation, status });
};

// Track database queries
export const trackDBQuery = async (operation, table, queryFn) => {
  const start = Date.now();
  try {
    const result = await queryFn();
    const duration = (Date.now() - start) / 1000;
    dbQueryDuration.observe({ operation, table }, duration);
    return result;
  } catch (error) {
    const duration = (Date.now() - start) / 1000;
    dbQueryDuration.observe({ operation, table }, duration);
    throw error;
  }
};

// Track rate limit hits
export const trackRateLimit = (route, limitType) => {
  rateLimitCounter.inc({ route, limit_type: limitType });
};

// Track auth failures
export const trackAuthFailure = (type, reason) => {
  authFailureCounter.inc({ type, reason });
};

export { register };