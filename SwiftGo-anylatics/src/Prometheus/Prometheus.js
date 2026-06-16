import client from 'prom-client';

const register = new client.Registry();

// Default metrics (CPU, memory, etc.)
// Default metrics every 5 seconds
client.collectDefaultMetrics({ 
  register,
  timeout: 5000  // 5 seconds (default is 10000)
});

// HTTP request counter
const httpRequestCounter = new client.Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

// HTTP request duration
const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.1, 0.5, 1, 2, 5, 10],
  registers: [register]
});

// Active requests gauge
const activeRequests = new client.Gauge({
  name: 'http_requests_active',
  help: 'Number of active HTTP requests',
  labelNames: ['method', 'route'],
  registers: [register]
});

// Middleware to track metrics
export const metricsMiddleware = (req, res, next) => {
  const start = Date.now();
  const route = req.route?.path || req.path;
  
  // Increment active requests
  activeRequests.inc({ method: req.method, route });
  
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    
    // Decrement active requests
    activeRequests.dec({ method: req.method, route });
    
    // Record request count
    httpRequestCounter.inc({
      method: req.method,
      route,
      status_code: res.statusCode
    });
    
    // Record request duration
    httpRequestDuration.observe({
      method: req.method,
      route,
      status_code: res.statusCode
    }, duration);
  });
  
  next();
};

export { register };