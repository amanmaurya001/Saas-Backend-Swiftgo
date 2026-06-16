

import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";

import dotenv from "dotenv";
import anylysisRoutes from "./routes/rou-analysis.js";
import { metricsMiddleware, register } from "./Prometheus/Prometheus.js";

// ========== LOAD ENVIRONMENT VARIABLES ==========
dotenv.config();

// ========== CRITICAL: ENVIRONMENT VALIDATION ==========
const requiredEnvVars = [
  'POSTGRE_DATABASE_URL',
  'MONGO_URI',
  'PORT',
  // 'REDIS_HOST',
  // 'REDIS_PORT',
  // 'REDIS_PASSWORD',
  // 'ENCRYPTION_KEY',  // For customer data encryption
  'ALLOWED_ORIGINS'  // For CORS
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

// ========== TRUST PROXY (for cloud deployments) ==========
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
    maxAge: 31536000,      // 1 year in seconds
    includeSubDomains: true,
    preload: true
  },
  noSniff: true,            // X-Content-Type-Options: nosniff
  xssFilter: true,          // X-XSS-Protection: 1; mode=block
  hidePoweredBy: true,      // Remove X-Powered-By header
  frameguard: {             // X-Frame-Options
    action: 'deny'
  }
}));



// ========== BODY PARSING WITH LIMITS ==========
app.use(express.json({ 
  limit: "1mb",              // Max request body size
  parameterLimit: 1000,      // Max number of parameters
  strict: true               // Only accept arrays and objects
}));

app.use(express.urlencoded({ 
  extended: true, 
  limit: '1mb',
  parameterLimit: 1000
}));

// ========== COOKIE PARSER ==========
app.use(cookieParser());

// ========== CORS CONFIGURATION ==========
const allowedOrigins = process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim());

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, Postman, server-to-server)
    if (!origin) {
      return callback(null, true);
    }
    
    if (allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.warn(`⚠️ CORS blocked request from: ${origin}`);
      callback(new Error('Not allowed by CORS policy'));
    }
  },
  credentials: true,  // Allow cookies
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  exposedHeaders: ['Content-Range', 'X-Content-Range'],
  maxAge: 86400  // 24 hours - cache preflight requests
}));

// ========== SECURITY: DISABLE X-POWERED-BY ==========
app.disable('x-powered-by');


// ========== METRICS MIDDLEWARE ==========
app.use(metricsMiddleware);
// ========== ROUTES ==========
app.use(anylysisRoutes);


// ========== PROMETHEUS METRICS ENDPOINT ==========
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});
// ========== HEALTH CHECK ENDPOINT ==========
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// ========== 404 HANDLER (Catch unmatched routes) ==========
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
  // Log error details
  console.error('❌ Error occurred:', {
    message: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    ip: req.ip,
    timestamp: new Date().toISOString()
  });
  
  // Determine if we're in development mode
  const isDev = process.env.NODE_ENV === 'development';
  
  // CORS error
  if (err.message === 'Not allowed by CORS policy') {
    return res.status(403).json({
      success: false,
      error: 'CORS policy violation'
    });
  }
  
  // Validation errors (from express-validator)
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      ...(isDev && { details: err.message })
    });
  }
  
  // MongoDB errors
  if (err.name === 'MongoError' || err.name === 'MongooseError') {
    return res.status(500).json({
      success: false,
      error: 'Database error',
      ...(isDev && { details: err.message })
    });
  }
  
  // JWT errors
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      error: 'Invalid or expired token'
    });
  }
  
  // Payload too large
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: 'Request payload too large'
    });
  }
  
  // Generic error response
  res.status(err.status || 500).json({
    success: false,
    error: isDev ? err.message : 'Internal server error',
    ...(isDev && { stack: err.stack })
  });
});

// ========== GRACEFUL SHUTDOWN HANDLERS ==========
const gracefulShutdown = (signal) => {
  console.log(`\n${signal} signal received: closing server gracefully`);
  
  // Give ongoing requests 10 seconds to complete
  setTimeout(() => {
    console.log('Forcing shutdown after timeout');
    process.exit(1);
  }, 10000);
  
  process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// ========== UNHANDLED REJECTION HANDLER ==========
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ CRITICAL: Unhandled Promise Rejection');
  console.error('Reason:', reason);
  console.error('Promise:', promise);
  
  // In production, you might want to exit the process
  if (process.env.NODE_ENV === 'production') {
    process.exit(1);
  }
});

// ========== UNCAUGHT EXCEPTION HANDLER ==========
process.on('uncaughtException', (error) => {
  console.error('❌ CRITICAL: Uncaught Exception');
  console.error('Error:', error);
  console.error('Stack:', error.stack);
  
  // Exit process as the app is in an undefined state
  process.exit(1);
});

export default app;






// import express from "express";
// import cookieParser from "cookie-parser";
// import cors from "cors";
// import helmet from "helmet";

// import dotenv from "dotenv";
// import anylysisRoutes from "./routes/rou-analysis.js";

// // ========== LOAD ENVIRONMENT VARIABLES ==========
// dotenv.config();

// // ========== CRITICAL: ENVIRONMENT VALIDATION ==========
// const requiredEnvVars = [
//   'POSTGRE_DATABASE_URL',
//   'MONGO_URI',
//   'PORT',
//   // 'REDIS_HOST',
//   // 'REDIS_PORT',
//   // 'REDIS_PASSWORD',
//   // 'ENCRYPTION_KEY',  // For customer data encryption
//   'ALLOWED_ORIGINS'  // For CORS
// ];

// const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

// if (missingVars.length > 0) {
//   console.error('❌ CRITICAL: Missing required environment variables:');
//   missingVars.forEach(varName => console.error(`   - ${varName}`));
//   console.error('\n💡 Add these to your .env file before starting the server\n');
//   process.exit(1);
// }

// console.log('✅ All required environment variables validated');

// // ========== APP INITIALIZATION ==========
// const app = express();

// // ========== TRUST PROXY (for cloud deployments) ==========
// app.set("trust proxy", 1);

// // ========== SECURITY HEADERS (Helmet) ==========
// app.use(helmet({
//   contentSecurityPolicy: {
//     directives: {
//       defaultSrc: ["'self'"],
//       styleSrc: ["'self'", "'unsafe-inline'"],
//       scriptSrc: ["'self'"],
//       imgSrc: ["'self'", "data:", "https:"],
//       connectSrc: ["'self'"],
//       fontSrc: ["'self'"],
//       objectSrc: ["'none'"],
//       mediaSrc: ["'self'"],
//       frameSrc: ["'none'"],
//     },
//   },
//   hsts: {
//     maxAge: 31536000,      // 1 year in seconds
//     includeSubDomains: true,
//     preload: true
//   },
//   noSniff: true,            // X-Content-Type-Options: nosniff
//   xssFilter: true,          // X-XSS-Protection: 1; mode=block
//   hidePoweredBy: true,      // Remove X-Powered-By header
//   frameguard: {             // X-Frame-Options
//     action: 'deny'
//   }
// }));



// // ========== BODY PARSING WITH LIMITS ==========
// app.use(express.json({ 
//   limit: "1mb",              // Max request body size
//   parameterLimit: 1000,      // Max number of parameters
//   strict: true               // Only accept arrays and objects
// }));

// app.use(express.urlencoded({ 
//   extended: true, 
//   limit: '1mb',
//   parameterLimit: 1000
// }));

// // ========== COOKIE PARSER ==========
// app.use(cookieParser());

// // ========== CORS CONFIGURATION ==========
// const allowedOrigins = process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim());

// app.use(cors({
//   origin: (origin, callback) => {
//     // Allow requests with no origin (mobile apps, Postman, server-to-server)
//     if (!origin) {
//       return callback(null, true);
//     }
    
//     if (allowedOrigins.includes(origin)) {
//       callback(null, true);
//     } else {
//       console.warn(`⚠️ CORS blocked request from: ${origin}`);
//       callback(new Error('Not allowed by CORS policy'));
//     }
//   },
//   credentials: true,  // Allow cookies
//   methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
//   allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
//   exposedHeaders: ['Content-Range', 'X-Content-Range'],
//   maxAge: 86400  // 24 hours - cache preflight requests
// }));

// // ========== SECURITY: DISABLE X-POWERED-BY ==========
// app.disable('x-powered-by');

// // ========== ROUTES ==========
// app.use(anylysisRoutes);

// // ========== HEALTH CHECK ENDPOINT ==========
// app.get('/health', (req, res) => {
//   res.status(200).json({
//     success: true,
//     status: 'healthy',
//     timestamp: new Date().toISOString(),
//     uptime: process.uptime()
//   });
// });

// // ========== 404 HANDLER (Catch unmatched routes) ==========
// app.use((req, res) => {
//   res.status(404).json({
//     success: false,
//     error: 'Endpoint not found',
//     path: req.path,
//     method: req.method
//   });
// });

// // ========== GLOBAL ERROR HANDLER ==========
// app.use((err, req, res, next) => {
//   // Log error details
//   console.error('❌ Error occurred:', {
//     message: err.message,
//     stack: err.stack,
//     path: req.path,
//     method: req.method,
//     ip: req.ip,
//     timestamp: new Date().toISOString()
//   });
  
//   // Determine if we're in development mode
//   const isDev = process.env.NODE_ENV === 'development';
  
//   // CORS error
//   if (err.message === 'Not allowed by CORS policy') {
//     return res.status(403).json({
//       success: false,
//       error: 'CORS policy violation'
//     });
//   }
  
//   // Validation errors (from express-validator)
//   if (err.name === 'ValidationError') {
//     return res.status(400).json({
//       success: false,
//       error: 'Validation failed',
//       ...(isDev && { details: err.message })
//     });
//   }
  
//   // MongoDB errors
//   if (err.name === 'MongoError' || err.name === 'MongooseError') {
//     return res.status(500).json({
//       success: false,
//       error: 'Database error',
//       ...(isDev && { details: err.message })
//     });
//   }
  
//   // JWT errors
//   if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
//     return res.status(401).json({
//       success: false,
//       error: 'Invalid or expired token'
//     });
//   }
  
//   // Payload too large
//   if (err.type === 'entity.too.large') {
//     return res.status(413).json({
//       success: false,
//       error: 'Request payload too large'
//     });
//   }
  
//   // Generic error response
//   res.status(err.status || 500).json({
//     success: false,
//     error: isDev ? err.message : 'Internal server error',
//     ...(isDev && { stack: err.stack })
//   });
// });

// // ========== GRACEFUL SHUTDOWN HANDLERS ==========
// const gracefulShutdown = (signal) => {
//   console.log(`\n${signal} signal received: closing server gracefully`);
  
//   // Give ongoing requests 10 seconds to complete
//   setTimeout(() => {
//     console.log('Forcing shutdown after timeout');
//     process.exit(1);
//   }, 10000);
  
//   process.exit(0);
// };

// process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
// process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// // ========== UNHANDLED REJECTION HANDLER ==========
// process.on('unhandledRejection', (reason, promise) => {
//   console.error('❌ CRITICAL: Unhandled Promise Rejection');
//   console.error('Reason:', reason);
//   console.error('Promise:', promise);
  
//   // In production, you might want to exit the process
//   if (process.env.NODE_ENV === 'production') {
//     process.exit(1);
//   }
// });

// // ========== UNCAUGHT EXCEPTION HANDLER ==========
// process.on('uncaughtException', (error) => {
//   console.error('❌ CRITICAL: Uncaught Exception');
//   console.error('Error:', error);
//   console.error('Stack:', error.stack);
  
//   // Exit process as the app is in an undefined state
//   process.exit(1);
// });

// export default app;





















// import express from "express";
// import cookieParser from "cookie-parser";
// import cors from "cors";
// import helmet from "helmet";
// import mongoSanitize from "express-mongo-sanitize";

// import anylysisRoutes from "./routes/rou-analysis.js";

// const app = express();

// // Trust proxy (cloud / nginx ke liye)
// app.set("trust proxy", 1);

// // Security headers
// app.use(helmet());

// // CORS
// app.use(cors({
//   origin: "http://localhost:5173",
//   credentials: true
// }));

// // Cookies (agar future me kaam aaye)
// app.use(cookieParser());

// // JSON body limit
// app.use(express.json({ limit: "1mb" }));

// // Mongo injection protection
// app.use(mongoSanitize());

// // Routes
// app.use(anylysisRoutes);

// export default app;
