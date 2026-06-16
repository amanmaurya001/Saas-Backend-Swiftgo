import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { metricsMiddleware, register } from "./Prometheus/Prometheus.js";

// ========== LOAD ENVIRONMENT VARIABLES ==========
dotenv.config();

// ========== CRITICAL: ENVIRONMENT VALIDATION ==========
const requiredEnvVars = [
  'PAYMENT_PORT',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'MONGO_URI',
  'ALLOWED_MICROSERVICES' // Comma-separated list of internal service origins
];

const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingVars.length > 0) {
  console.error('❌ CRITICAL: Missing required environment variables:');
  missingVars.forEach(varName => console.error(`   - ${varName}`));
  console.error('\n💡 Add these to your .env file before starting the server\n');
  process.exit(1);
}

console.log('✅ All required environment variables validated');

// ========== APP INITIALIZATION ==========
const app = express();

// ========== TRUST PROXY ==========
app.set("trust proxy", 1);

// ========== SECURITY HEADERS (Helmet) ==========
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
    },
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  },
  noSniff: true,
  xssFilter: true,
  hidePoweredBy: true,
  frameguard: {
    action: 'deny'
  }
}));

// ========== BODY PARSING WITH WEBHOOK SUPPORT ==========
app.use(express.json({ 
  limit: "1mb",
  parameterLimit: 1000,
  strict: true,
  verify: (req, res, buf) => {
    // Preserve raw body for Razorpay webhook signature verification
    if (req.originalUrl.startsWith("/api/payment/verifywebhook")) {
      req.rawBody = buf.toString();
    }
  }
}));

app.use(express.urlencoded({ 
  extended: true, 
  limit: '1mb',
  parameterLimit: 1000
}));

// ========== COOKIE PARSER ==========
app.use(cookieParser());

// ========== CORS CONFIGURATION (INTERNAL SERVICES ONLY) ==========
const allowedMicroservices = process.env.ALLOWED_MICROSERVICES.split(',').map(origin => origin.trim());

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (server-to-server, postman, etc.)
    if (!origin) {
      return callback(null, true);
    }
    
    if (allowedMicroservices.includes(origin)) {
      callback(null, true);
    } else {
      console.warn(`⚠️ CORS blocked unauthorized request from: ${origin}`);
      callback(new Error('Not allowed by CORS policy - Internal service only'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Idempotency-Key', 'X-Service-Token'],
  exposedHeaders: ['Content-Range', 'X-Content-Range'],
  maxAge: 86400
}));

// ========== PROMETHEUS METRICS MIDDLEWARE ==========
app.use(metricsMiddleware);

// ========== SECURITY: DISABLE X-POWERED-BY ==========
app.disable('x-powered-by');

// ========== PROMETHEUS METRICS ENDPOINT ==========
app.get('/metrics', async (req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end(err);
  }
});

// ========== ROUTES ==========
import paymentRoutes from "./routes/rou-payment.js";
app.use('/api/v1/payment', paymentRoutes);

// ========== HEALTH CHECK ==========
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'healthy',
    service: 'payment-service',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// ========== 404 HANDLER ==========
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found',
    path: req.path,
    method: req.method
  });
});

// ========== GLOBAL ERROR HANDLER ==========
app.use((err, req, res, next) => {
  console.error('❌ Error occurred:', {
    message: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    ip: req.ip,
    timestamp: new Date().toISOString()
  });
  
  const isDev = process.env.NODE_ENV === 'development';
  
  if (err.message.includes('Not allowed by CORS policy')) {
    return res.status(403).json({
      success: false,
      error: 'Access forbidden - Internal service only'
    });
  }
  
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      ...(isDev && { details: err.message })
    });
  }
  
  if (err.name === 'MongoError' || err.name === 'MongooseError') {
    return res.status(500).json({
      success: false,
      error: 'Database error',
      ...(isDev && { details: err.message })
    });
  }
  
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      error: 'Invalid or expired token'
    });
  }
  
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: 'Request payload too large'
    });
  }
  
  res.status(err.status || 500).json({
    success: false,
    error: isDev ? err.message : 'Internal server error',
    ...(isDev && { stack: err.stack })
  });
});

// ========== GRACEFUL SHUTDOWN ==========
const gracefulShutdown = (signal) => {
  console.log(`\n${signal} signal received: closing payment service gracefully`);
  setTimeout(() => {
    console.log('Forcing shutdown after timeout');
    process.exit(1);
  }, 10000);
  process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// ========== UNHANDLED REJECTION ==========
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ CRITICAL: Unhandled Promise Rejection');
  console.error('Reason:', reason);
  console.error('Promise:', promise);
  if (process.env.NODE_ENV === 'production') {
    process.exit(1);
  }
});

// ========== UNCAUGHT EXCEPTION ==========
process.on('uncaughtException', (error) => {
  console.error('❌ CRITICAL: Uncaught Exception');
  console.error('Error:', error);
  console.error('Stack:', error.stack);
  process.exit(1);
});

export default app;
// import express from "express";
// import cookieParser from "cookie-parser";
// import cors from "cors";
// import helmet from "helmet";
// import paymentRoutes from "./routes/rou-payment.js";

// const app = express();

// // ✅ Security headers
// app.use(helmet());

// app.use(cookieParser());
// app.use(cors({
//   origin: "http://localhost:5173",
//   credentials: true
// }));

// app.use(express.json({
//   verify: (req, res, buf) => {
//     if (req.originalUrl.startsWith("/api/payment/verifywebhook")) {
//       req.rawBody = buf.toString();
//     }
//   }
// }));

// app.use(paymentRoutes);

// export default app;


