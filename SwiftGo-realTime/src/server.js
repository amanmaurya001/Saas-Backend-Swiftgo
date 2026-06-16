import dotenv from "dotenv";
dotenv.config();

import express from "express";
import http from "http";
import cors from "cors";
import helmet from "helmet";
import { Server } from "socket.io";

import redisClient, { disconnectRedis } from "./conf/redis.js";
import initSubscribers from "./suscribers/suscribers.js";
import initSocket from "./socket/socketHandler.js";
import { log } from "./utility/winston-loger-realtime.js";
import * as metrics from "./Prometheus/Prometheus.js";

// ============================================================
//  CRITICAL: ENVIRONMENT VALIDATION
// ============================================================
const requiredEnvVars = [
  'PORT',
  'FRONTEND_ORIGIN',
  'SOCKET_PASSWORD',
  'NODE_ENV'
];

const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingVars.length > 0) {
  log.error('❌ CRITICAL: Missing required environment variables', { missingVars });
  missingVars.forEach(varName => console.error(`   - ${varName}`));
  process.exit(1);
}

log.info('✅ All required environment variables validated');

// ============================================================
//  CONFIGURATION
// ============================================================
const PORT = process.env.PORT;
const FRONTEND = process.env.FRONTEND_ORIGIN;
const SOCKET_PASSWORD = process.env.SOCKET_PASSWORD;
const NODE_ENV = process.env.NODE_ENV;

const allowedOrigins = FRONTEND.split(',').map(origin => origin.trim());

log.info("Service starting", {
  nodeEnv: NODE_ENV,
  port: PORT,
  allowedOrigins: allowedOrigins.length
});

// ============================================================
//  EXPRESS SETUP
// ============================================================
const app = express();

// ============================================================
//  TRUST PROXY (for accurate IP detection behind reverse proxy)
// ============================================================
app.set("trust proxy", 1);

// ============================================================
//  SECURITY HEADERS (Helmet)
// ============================================================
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

// ============================================================
//  BODY PARSING WITH STRICT LIMITS
// ============================================================
app.use(express.json({ 
  limit: "1mb",
  parameterLimit: 1000,
  strict: true
}));

app.use(express.urlencoded({ 
  extended: true, 
  limit: '1mb',
  parameterLimit: 1000
}));

// ============================================================
//  CORS CONFIGURATION WITH VALIDATION
// ============================================================
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) {
      return callback(null, true);
    }
    
    if (allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      log.securityEvent('CORS blocked request', { origin });
      callback(new Error('Not allowed by CORS policy'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  exposedHeaders: ['Content-Range', 'X-Content-Range'],
  maxAge: 86400
}));

// ============================================================
//  DISABLE X-POWERED-BY
// ============================================================
app.disable('x-powered-by');

// ============================================================
//  SOCKET.IO SETUP WITH SECURITY
// ============================================================
const server = http.createServer(app);
const io = new Server(server, {
  cors: { 
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        log.securityEvent('Socket CORS blocked', { origin });
        callback(new Error('Not allowed by CORS policy'));
      }
    },
    credentials: true 
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  transports: ["websocket", "polling"],
  maxHttpBufferSize: 1e6, // 1MB max message size
  connectTimeout: 45000,
  allowEIO3: false, // Disable older protocol versions
  perMessageDeflate: false, // Disable compression to prevent zip bombs
});

// ============================================================
//  SOCKET.IO PASSWORD AUTHENTICATION MIDDLEWARE
// ============================================================
const failedAuthAttempts = new Map();
const MAX_FAILED_ATTEMPTS = 5;
const BAN_DURATION = 15 * 60 * 1000; // 15 minutes

io.use((socket, next) => {
  const password = socket.handshake.auth.password;
  const ip = socket.handshake.address;

  // Check if IP is banned
  if (failedAuthAttempts.has(ip)) {
    const { count, bannedUntil } = failedAuthAttempts.get(ip);
    
    if (bannedUntil && Date.now() < bannedUntil) {
      log.securityEvent("Banned IP attempted connection", { ip, bannedUntil });
      metrics.trackRateLimitHit('auth_ban');
      return next(new Error("Too many failed attempts. Try again later."));
    }
    
    if (Date.now() >= bannedUntil) {
      failedAuthAttempts.delete(ip);
    }
  }

  if (password === SOCKET_PASSWORD) {
    // Clear failed attempts on success
    failedAuthAttempts.delete(ip);
    next();
  } else {
    // Track failed attempts
    const current = failedAuthAttempts.get(ip) || { count: 0, bannedUntil: null };
    current.count += 1;

    // Track auth failure metric
    metrics.trackAuthFailure(ip);

    if (current.count >= MAX_FAILED_ATTEMPTS) {
      current.bannedUntil = Date.now() + BAN_DURATION;
      metrics.updateBannedIPs(failedAuthAttempts.size + 1);
      log.securityEvent("IP banned for failed auth attempts", {
        ip,
        attempts: current.count,
        bannedUntil: new Date(current.bannedUntil).toISOString()
      });
    }

    failedAuthAttempts.set(ip, current);

    log.securityEvent("Socket auth failed", {
      socketId: socket.id,
      address: ip,
      attempts: current.count
    });
    
    next(new Error("Invalid password"));
  }
});

// Clean up old bans every 30 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of failedAuthAttempts.entries()) {
    if (data.bannedUntil && now >= data.bannedUntil) {
      failedAuthAttempts.delete(ip);
    }
  }
  // Update banned IPs metric
  metrics.updateBannedIPs(failedAuthAttempts.size);
}, 30 * 60 * 1000);

// ============================================================
//  RATE LIMITING (Connection-based)
// ============================================================
const connectionCounts = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 minute
const MAX_CONNECTIONS_PER_IP = 20;

io.use((socket, next) => {
  const ip = socket.handshake.address;
  const now = Date.now();

  if (!connectionCounts.has(ip)) {
    connectionCounts.set(ip, []);
  }

  const connections = connectionCounts.get(ip);
  const recentConnections = connections.filter(
    (time) => now - time < RATE_LIMIT_WINDOW
  );

  if (recentConnections.length >= MAX_CONNECTIONS_PER_IP) {
    log.securityEvent("Rate limit exceeded", {
      ip,
      count: recentConnections.length,
    });
    metrics.trackRateLimitHit('connection');
    return next(new Error("Too many connections"));
  }

  recentConnections.push(now);
  connectionCounts.set(ip, recentConnections);
  next();
});

// Clean up old connection counts every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of connectionCounts.entries()) {
    const recent = times.filter((time) => now - time < RATE_LIMIT_WINDOW);
    if (recent.length === 0) {
      connectionCounts.delete(ip);
    } else {
      connectionCounts.set(ip, recent);
    }
  }
}, 300000);

// ============================================================
//  PER-SOCKET EVENT RATE LIMITING
// ============================================================
const socketEventCounts = new Map();
const EVENT_RATE_LIMIT_WINDOW = 10000; // 10 seconds
const MAX_EVENTS_PER_SOCKET = 50;

io.use((socket, next) => {
  const originalEmit = socket.emit;
  const socketId = socket.id;

  socket.on('*', () => {
    const now = Date.now();
    
    if (!socketEventCounts.has(socketId)) {
      socketEventCounts.set(socketId, []);
    }

    const events = socketEventCounts.get(socketId);
    const recentEvents = events.filter(time => now - time < EVENT_RATE_LIMIT_WINDOW);

    if (recentEvents.length >= MAX_EVENTS_PER_SOCKET) {
      log.securityEvent("Socket event rate limit exceeded", {
        socketId,
        count: recentEvents.length
      });
      socket.disconnect(true);
      return;
    }

    recentEvents.push(now);
    socketEventCounts.set(socketId, recentEvents);
  });

  socket.on('disconnect', () => {
    socketEventCounts.delete(socketId);
  });

  next();
});

// Clean up socket event counts every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [socketId, times] of socketEventCounts.entries()) {
    const recent = times.filter(time => now - time < EVENT_RATE_LIMIT_WINDOW);
    if (recent.length === 0) {
      socketEventCounts.delete(socketId);
    }
  }
}, 300000);

// ============================================================
//  INITIALIZE SOCKET & REDIS
// ============================================================
try {
  initSocket(io);
  initSubscribers(redisClient, io);
  log.info("Socket handlers and Redis subscribers initialized");
  
  // Update Redis connection status
  metrics.updateRedisStatus('subscriber', redisClient.status === 'ready');
} catch (err) {
  log.error("Failed to initialize services", {
    error: err.message,
    stack: err.stack,
  });
  process.exit(1);
}

// ============================================================
//  PERIODIC METRICS UPDATE
// ============================================================
setInterval(() => {
  // Update total connections
  const totalClients = io.engine.clientsCount;
  metrics.updateTotalConnections(totalClients);
  
  // Update connections by transport
  let websocketCount = 0;
  let pollingCount = 0;
  
  if (io.sockets && io.sockets.sockets) {
    io.sockets.sockets.forEach((socket) => {
      const transport = socket.conn?.transport?.name;
      if (transport === 'websocket') websocketCount++;
      else if (transport === 'polling') pollingCount++;
    });
  }
  
  metrics.updateConnectionsByTransport(websocketCount, pollingCount);
  
  // Update banned IPs
  metrics.updateBannedIPs(failedAuthAttempts.size);
  
  // Update Redis status
  metrics.updateRedisStatus('subscriber', redisClient.status === 'ready');
}, 10000); // Every 10 seconds

// ============================================================
//  HEALTH CHECK ENDPOINTS
// ============================================================
app.get("/", (_, res) => {
  res.json({
    status: "active",
    service: "realtime-socket",
    timestamp: new Date().toISOString(),
  });
});

app.get("/health", async (req, res) => {
  const health = {
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    connections: io.engine.clientsCount,
    redis: {
      subscriber: redisClient.status,
    },
    memory: {
      heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
      rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
    },
  };

  try {
    await redisClient.ping();
    health.redis.healthy = true;
  } catch (err) {
    health.redis.healthy = false;
    health.status = "degraded";
    log.error("Redis health check failed", { error: err.message });
  }

  const statusCode = health.status === "healthy" ? 200 : 503;
  res.status(statusCode).json(health);
});

app.get("/metrics", async (req, res) => {
  try {
    res.set('Content-Type', metrics.getContentType());
    res.end(await metrics.getMetrics());
  } catch (err) {
    log.error('Metrics endpoint error', { error: err.message });
    res.status(500).end(err.toString());
  }
});

// ============================================================
//  404 HANDLER
// ============================================================
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found',
    path: req.path,
    method: req.method
  });
});

// ============================================================
//  ERROR HANDLERS
// ============================================================
app.use((err, req, res, next) => {
  log.error("Express error", {
    error: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip
  });

  const isDev = NODE_ENV === 'development';

  if (err.message === 'Not allowed by CORS policy') {
    return res.status(403).json({
      success: false,
      error: 'CORS policy violation'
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

// ============================================================
//  GRACEFUL SHUTDOWN
// ============================================================
let isShuttingDown = false;

async function gracefulShutdown(signal) {
  if (isShuttingDown) {
    log.warn("Already shutting down, forcing exit");
    process.exit(1);
  }

  isShuttingDown = true;
  log.info(`${signal} received, starting graceful shutdown`);

  // Stop accepting new connections
  server.close(() => {
    log.info("HTTP server closed");
  });

  // Close all socket connections
  const sockets = await io.fetchSockets();
  log.info(`Disconnecting ${sockets.length} socket connections`);

  sockets.forEach((socket) => socket.disconnect(true));

  // Close Redis connections
  await disconnectRedis();

  log.info("Graceful shutdown complete");
  process.exit(0);
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// ============================================================
//  UNCAUGHT ERROR HANDLERS
// ============================================================
process.on("uncaughtException", (err) => {
  log.error("❌ CRITICAL: Uncaught Exception", {
    error: err.message,
    stack: err.stack,
  });

  setTimeout(() => process.exit(1), 1000);
});

process.on("unhandledRejection", (reason) => {
  log.error("❌ CRITICAL: Unhandled Promise Rejection", {
    reason: reason instanceof Error ? reason.message : reason,
    stack: reason instanceof Error ? reason.stack : undefined,
  });

  if (NODE_ENV === 'production') {
    setTimeout(() => process.exit(1), 1000);
  }
});

// ============================================================
//  START SERVER
// ============================================================
server.listen(PORT, () => {
  log.info("⚡ Realtime Service started", {
    port: PORT,
    environment: NODE_ENV,
    allowedOrigins: allowedOrigins.length,
    security: {
      helmet: true,
      rateLimit: true,
      authBanning: true
    }
  });
});
// import dotenv from "dotenv";
// dotenv.config();

// import express from "express";
// import http from "http";
// import cors from "cors";
// import { Server } from "socket.io";

// import redisClient, { disconnectRedis } from "./conf/redis.js";
// import initSubscribers from "./suscribers/suscribers.js";
// import initSocket from "./socket/socketHandler.js";
// import { log } from "./utility/winston-loger-realtime.js";

// // ============================================================
// //  CONFIGURATION & VALIDATION
// // ============================================================
// const PORT = process.env.PORT;
// const FRONTEND = process.env.FRONTEND_ORIGIN;
// const SOCKET_PASSWORD = process.env.SOCKET_PASSWORD;
// const NODE_ENV = process.env.NODE_ENV;

// if (!PORT || !FRONTEND || !SOCKET_PASSWORD || !NODE_ENV) {
//   log.error("Missing required environment variables");
//   process.exit(1);
// }

// log.info("Service starting", {
//   nodeEnv: NODE_ENV,
//   port: PORT,
//   frontend: FRONTEND,
// });

// // ============================================================
// //  EXPRESS & SOCKET.IO SETUP
// // ============================================================
// const app = express();

// app.use(cors({ origin: FRONTEND, credentials: true }));
// app.use(express.json({ limit: "1mb" }));

// const server = http.createServer(app);
// const io = new Server(server, {
//   cors: { origin: FRONTEND, credentials: true },
//   pingTimeout: 60000,
//   pingInterval: 25000,
//   transports: ["websocket", "polling"],
//   maxHttpBufferSize: 1e6,
//   connectTimeout: 45000,
// });

// // ============================================================
// //  SOCKET.IO PASSWORD MIDDLEWARE
// // ============================================================
// io.use((socket, next) => {
//   const password = socket.handshake.auth.password;

//   if (password === SOCKET_PASSWORD) {
//     next();
//   } else {
//     log.securityEvent("Socket auth failed", {
//       socketId: socket.id,
//       address: socket.handshake.address,
//     });
//     next(new Error("Invalid password"));
//   }
// });

// // ============================================================
// //  RATE LIMITING (Simple in-memory)
// // ============================================================
// const connectionCounts = new Map();
// const RATE_LIMIT_WINDOW = 60000;
// const MAX_CONNECTIONS_PER_IP = 20;

// io.use((socket, next) => {
//   const ip = socket.handshake.address;
//   const now = Date.now();

//   if (!connectionCounts.has(ip)) {
//     connectionCounts.set(ip, []);
//   }

//   const connections = connectionCounts.get(ip);
//   const recentConnections = connections.filter(
//     (time) => now - time < RATE_LIMIT_WINDOW
//   );

//   if (recentConnections.length >= MAX_CONNECTIONS_PER_IP) {
//     log.securityEvent("Rate limit exceeded", {
//       ip,
//       count: recentConnections.length,
//     });
//     return next(new Error("Too many connections"));
//   }

//   recentConnections.push(now);
//   connectionCounts.set(ip, recentConnections);
//   next();
// });

// setInterval(() => {
//   const now = Date.now();
//   for (const [ip, times] of connectionCounts.entries()) {
//     const recent = times.filter((time) => now - time < RATE_LIMIT_WINDOW);
//     if (recent.length === 0) {
//       connectionCounts.delete(ip);
//     } else {
//       connectionCounts.set(ip, recent);
//     }
//   }
// }, 300000);

// // ============================================================
// //  INITIALIZE SOCKET & REDIS
// // ============================================================
// try {
//   initSocket(io);
//   initSubscribers(redisClient, io);
//   log.info("Socket handlers and Redis subscribers initialized");
// } catch (err) {
//   log.error("Failed to initialize services", {
//     error: err.message,
//     stack: err.stack,
//   });
//   process.exit(1);
// }

// // ============================================================
// //  HEALTH CHECK ENDPOINTS
// // ============================================================
// app.get("/", (_, res) => {
//   res.json({
//     status: "active",
//     service: "realtime-socket",
//     timestamp: new Date().toISOString(),
//   });
// });

// app.get("/health", async (req, res) => {
//   const health = {
//     status: "healthy",
//     timestamp: new Date().toISOString(),
//     uptime: process.uptime(),
//     connections: io.engine.clientsCount,
//     redis: {
//       subscriber: redisClient.status,
//     },
//     memory: {
//       heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
//       heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
//       rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
//     },
//   };

//   try {
//     await redisClient.ping();
//     health.redis.healthy = true;
//   } catch (err) {
//     health.redis.healthy = false;
//     health.status = "degraded";
//     log.error("Redis health check failed", { error: err.message });
//   }

//   const statusCode = health.status === "healthy" ? 200 : 503;
//   res.status(statusCode).json(health);
// });

// app.get("/metrics", (req, res) => {
//   res.json({
//     connections: io.engine.clientsCount,
//     uptime: process.uptime(),
//     memory: process.memoryUsage(),
//     timestamp: new Date().toISOString(),
//   });
// });

// // ============================================================
// //  ERROR HANDLERS
// // ============================================================
// app.use((err, req, res, next) => {
//   log.error("Express error", {
//     error: err.message,
//     stack: err.stack,
//     url: req.url,
//   });
//   res.status(500).json({ error: "Internal server error" });
// });

// // ============================================================
// //  GRACEFUL SHUTDOWN
// // ============================================================
// let isShuttingDown = false;

// async function gracefulShutdown(signal) {
//   if (isShuttingDown) {
//     log.warn("Already shutting down, forcing exit");
//     process.exit(1);
//   }

//   isShuttingDown = true;
//   log.info(`${signal} received, starting graceful shutdown`);

//   server.close(() => {
//     log.info("HTTP server closed");
//   });

//   const sockets = await io.fetchSockets();
//   log.info(`Disconnecting ${sockets.length} socket connections`);

//   sockets.forEach((socket) => socket.disconnect(true));

//   await disconnectRedis();

//   log.info("Graceful shutdown complete");
//   process.exit(0);
// }

// process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
// process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// // ============================================================
// //  UNCAUGHT ERROR HANDLERS
// // ============================================================
// process.on("uncaughtException", (err) => {
//   log.error("Uncaught Exception", {
//     error: err.message,
//     stack: err.stack,
//   });

//   setTimeout(() => process.exit(1), 1000);
// });

// process.on("unhandledRejection", (reason) => {
//   log.error("Unhandled Rejection", {
//     reason: reason instanceof Error ? reason.message : reason,
//     stack: reason instanceof Error ? reason.stack : undefined,
//   });
// });

// // ============================================================
// //  START SERVER
// // ============================================================
// server.listen(PORT, () => {
//   log.info("⚡ Realtime Service started", {
//     port: PORT,
//     environment: NODE_ENV,
//     frontend: FRONTEND,
//   });
// });
// import express from "express";
// import http from "http";
// import cors from "cors";
// import { Server } from "socket.io";

// import redisClient, { disconnectRedis } from "./conf/redis.js";
// import initSubscribers from "./suscribers/suscribers.js";
// import initSocket from "./socket/socketHandler.js";
// import { log } from "./utility/winston-loger-realtime.js";

// // ============================================================
// //  CONFIGURATION & VALIDATION
// // ============================================================
// const PORT = process.env.PORT || 4055;
// const FRONTEND = process.env.FRONTEND_ORIGIN || "http://localhost:5173";
// const SOCKET_PASSWORD = process.env.SOCKET_PASSWORD || "1q2w3e4r5t6y7u8i9o0p";
// const NODE_ENV = process.env.NODE_ENV || "development";

// // Validate critical env vars
// if (!SOCKET_PASSWORD || SOCKET_PASSWORD === "1q2w3e4r5t6y7u8i9o0p") {
//   log.warn('Using default SOCKET_PASSWORD - Change in production!');
// }

// log.info('Service starting', {
//   nodeEnv: NODE_ENV,
//   port: PORT,
//   frontend: FRONTEND
// });

// // ============================================================
// //  EXPRESS & SOCKET.IO SETUP
// // ============================================================
// const app = express();

// app.use(cors({ origin: FRONTEND, credentials: true }));
// app.use(express.json({ limit: '1mb' }));

// const server = http.createServer(app);
// const io = new Server(server, {
//   cors: { origin: FRONTEND, credentials: true },
//   pingTimeout: 60000,
//   pingInterval: 25000,
//   transports: ['websocket', 'polling'],
//   maxHttpBufferSize: 1e6, // 1MB
//   connectTimeout: 45000,
// });

// // ============================================================
// //  SOCKET.IO PASSWORD MIDDLEWARE
// // ============================================================
// io.use((socket, next) => {
//   const password = socket.handshake.auth.password;
  
//   if (password === SOCKET_PASSWORD) {
//     next();
//   } else {
//     log.securityEvent('Socket auth failed', { 
//       socketId: socket.id,
//       address: socket.handshake.address 
//     });
//     next(new Error("Invalid password"));
//   }
// });

// // ============================================================
// //  RATE LIMITING (Simple in-memory)
// // ============================================================
// const connectionCounts = new Map();
// const RATE_LIMIT_WINDOW = 60000; // 1 minute
// const MAX_CONNECTIONS_PER_IP = 20;

// io.use((socket, next) => {
//   const ip = socket.handshake.address;
//   const now = Date.now();
  
//   if (!connectionCounts.has(ip)) {
//     connectionCounts.set(ip, []);
//   }
  
//   const connections = connectionCounts.get(ip);
//   const recentConnections = connections.filter(time => now - time < RATE_LIMIT_WINDOW);
  
//   if (recentConnections.length >= MAX_CONNECTIONS_PER_IP) {
//     log.securityEvent('Rate limit exceeded', { ip, count: recentConnections.length });
//     return next(new Error('Too many connections'));
//   }
  
//   recentConnections.push(now);
//   connectionCounts.set(ip, recentConnections);
//   next();
// });

// // Clean up old connection counts every 5 minutes
// setInterval(() => {
//   const now = Date.now();
//   for (const [ip, times] of connectionCounts.entries()) {
//     const recent = times.filter(time => now - time < RATE_LIMIT_WINDOW);
//     if (recent.length === 0) {
//       connectionCounts.delete(ip);
//     } else {
//       connectionCounts.set(ip, recent);
//     }
//   }
// }, 300000);

// // ============================================================
// //  INITIALIZE SOCKET & REDIS
// // ============================================================
// try {
//   initSocket(io);
//   initSubscribers(redisClient, io);
//   log.info('Socket handlers and Redis subscribers initialized');
// } catch (err) {
//   log.error('Failed to initialize services', { error: err.message, stack: err.stack });
//   process.exit(1);
// }

// // ============================================================
// //  HEALTH CHECK ENDPOINTS
// // ============================================================
// app.get("/", (_, res) => {
//   res.json({ 
//     status: "active", 
//     service: "realtime-socket",
//     timestamp: new Date().toISOString()
//   });
// });

// app.get("/health", async (req, res) => {
//   const health = {
//     status: "healthy",
//     timestamp: new Date().toISOString(),
//     uptime: process.uptime(),
//     connections: io.engine.clientsCount,
//     redis: {
//       subscriber: redisClient.status,
//     },
//     memory: {
//       heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
//       heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
//       rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
//     }
//   };

//   // Check Redis health
//   try {
//     await redisClient.ping();
//     health.redis.healthy = true;
//   } catch (err) {
//     health.redis.healthy = false;
//     health.status = "degraded";
//     log.error('Redis health check failed', { error: err.message });
//   }

//   const statusCode = health.status === "healthy" ? 200 : 503;
//   res.status(statusCode).json(health);
// });

// app.get("/metrics", (req, res) => {
//   res.json({
//     connections: io.engine.clientsCount,
//     uptime: process.uptime(),
//     memory: process.memoryUsage(),
//     timestamp: new Date().toISOString()
//   });
// });

// // ============================================================
// //  ERROR HANDLERS
// // ============================================================
// app.use((err, req, res, next) => {
//   log.error('Express error', { 
//     error: err.message, 
//     stack: err.stack,
//     url: req.url 
//   });
//   res.status(500).json({ error: "Internal server error" });
// });

// // ============================================================
// //  GRACEFUL SHUTDOWN
// // ============================================================
// let isShuttingDown = false;

// async function gracefulShutdown(signal) {
//   if (isShuttingDown) {
//     log.warn('Already shutting down, forcing exit');
//     process.exit(1);
//   }
  
//   isShuttingDown = true;
//   log.info(`${signal} received, starting graceful shutdown`);

//   // Stop accepting new connections
//   server.close(() => {
//     log.info('HTTP server closed');
//   });

//   // Close all socket connections
//   const sockets = await io.fetchSockets();
//   log.info(`Disconnecting ${sockets.length} socket connections`);
  
//   sockets.forEach(socket => {
//     socket.disconnect(true);
//   });

//   // Close Redis connections
//   await disconnectRedis();

//   log.info('Graceful shutdown complete');
//   process.exit(0);
// }

// process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
// process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// // ============================================================
// //  UNCAUGHT ERROR HANDLERS
// // ============================================================
// process.on('uncaughtException', (err) => {
//   log.error('Uncaught Exception', { 
//     error: err.message, 
//     stack: err.stack 
//   });
  
//   // Give logs time to flush
//   setTimeout(() => {
//     process.exit(1);
//   }, 1000);
// });

// process.on('unhandledRejection', (reason, promise) => {
//   log.error('Unhandled Rejection', { 
//     reason: reason instanceof Error ? reason.message : reason,
//     stack: reason instanceof Error ? reason.stack : undefined
//   });
// });

// // ============================================================
// //  START SERVER
// // ============================================================
// server.listen(PORT, () => {
//   log.info(`⚡ Realtime Service started`, { 
//     port: PORT,
//     environment: NODE_ENV,
//     frontend: FRONTEND
//   });
// });


// import express from "express";
// import http from "http";
// import cors from "cors";
// import { Server } from "socket.io";

// import redisClient from "./conf/redis.js";
// import initSubscribers from "./suscribers/suscribers.js";
// import initSocket from "./socket/socketHandler.js";

// const app = express();
// const PORT = process.env.PORT || 4055;
// const FRONTEND = process.env.FRONTEND_ORIGIN || "http://localhost:5173";
// const SOCKET_PASSWORD = process.env.SOCKET_PASSWORD || "1q2w3e4r5t6y7u8i9o0p"; // ✅ ADD

// app.use(cors({ origin: FRONTEND, credentials: true }));

// const server = http.createServer(app);
// const io = new Server(server, {
//   cors: { origin: FRONTEND, credentials: true },
// });

// // ✅ PASSWORD MIDDLEWARE
// io.use((socket, next) => {
//   const password = socket.handshake.auth.password;
  
//   if (password === SOCKET_PASSWORD) {
//     next();
//   } else {
//     next(new Error("Invalid password"));
//   }
// });

// initSocket(io);
// initSubscribers(redisClient, io);

// app.get("/", (_, res) => {
//   res.send("⚡ Realtime Service Active");
// });

// server.listen(PORT, () => {
//   console.log(`⚡ Realtime Service → Port: ${PORT}`);
// });

// import express from "express";
// import http from "http";
// import cors from "cors";
// import { Server } from "socket.io";

// import redisClient from "./conf/redis.js";
// import initSubscribers from "./suscribers/suscribers.js";
// import initSocket from "./socket/socketHandler.js";

// const app = express();
// const PORT = process.env.PORT || 4055;
// const FRONTEND = process.env.FRONTEND_ORIGIN || "http://localhost:5173";

// app.use(cors({ origin: FRONTEND, credentials: true }));

// const server = http.createServer(app);
// const io = new Server(server, {
//   cors: { origin: FRONTEND, credentials: true },
// });

// initSocket(io);
// initSubscribers(redisClient, io);

// app.get("/", (_, res) => {
//   res.send("⚡ Realtime Service Active");
// });

// server.listen(PORT, () => {
//   console.log(`⚡ Realtime Service → Port: ${PORT}`);
// });