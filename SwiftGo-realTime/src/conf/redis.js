import Redis from "ioredis";
import { log } from "../utility/winston-loger-realtime.js";

const REDIS_HOST = process.env.REDIS_HOST || "127.0.0.1";
const REDIS_PORT = process.env.REDIS_PORT ? Number(process.env.REDIS_PORT) : 6379;
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || null;

const redisConfig = {
  host: REDIS_HOST,
  port: REDIS_PORT,
  password: REDIS_PASSWORD,
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    log.warn('Redis reconnecting', { attempt: times, delayMs: delay });
    return delay;
  },
  reconnectOnError: (err) => {
    log.error('Redis reconnect on error', { error: err.message });
    return true;
  },
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: false,
};

export const redisSub = new Redis(redisConfig);
export const redisPub = new Redis(redisConfig);

// Connection handlers
redisSub.on("connect", () => log.info('Redis SUB connected', { host: REDIS_HOST, port: REDIS_PORT }));
redisPub.on("connect", () => log.info('Redis PUB connected', { host: REDIS_HOST, port: REDIS_PORT }));

redisSub.on("ready", () => log.info('Redis SUB ready'));
redisPub.on("ready", () => log.info('Redis PUB ready'));

redisSub.on("error", (err) => log.error('Redis SUB error', { error: err.message, stack: err.stack }));
redisPub.on("error", (err) => log.error('Redis PUB error', { error: err.message, stack: err.stack }));

redisSub.on("close", () => log.warn('Redis SUB connection closed'));
redisPub.on("close", () => log.warn('Redis PUB connection closed'));

redisSub.on("reconnecting", (delay) => log.info('Redis SUB reconnecting', { delayMs: delay }));
redisPub.on("reconnecting", (delay) => log.info('Redis PUB reconnecting', { delayMs: delay }));

// Graceful disconnect
export const disconnectRedis = async () => {
  log.info('Disconnecting Redis connections');
  try {
    await redisSub.quit();
    await redisPub.quit();
    log.info('Redis connections closed gracefully');
  } catch (err) {
    log.error('Error closing Redis connections', { error: err.message });
    redisSub.disconnect();
    redisPub.disconnect();
  }
};

export default redisSub;

// import Redis from "ioredis";

// const REDIS_HOST = process.env.REDIS_HOST || "127.0.0.1";
// const REDIS_PORT = process.env.REDIS_PORT ? Number(process.env.REDIS_PORT) : 6379;
// const REDIS_PASSWORD = process.env.REDIS_PASSWORD || null;

// export const redisSub = new Redis({
//   host: REDIS_HOST,
//   port: REDIS_PORT,
//   password: REDIS_PASSWORD,
// });

// export const redisPub = new Redis({
//   host: REDIS_HOST,
//   port: REDIS_PORT,
//   password: REDIS_PASSWORD,
// });

// redisSub.on("connect", () => console.log("🔔 Redis SUB connected"));
// redisPub.on("connect", () => console.log("📡 Redis PUB connected"));
// redisSub.on("error", (err) => console.error("❌ Redis SUB error:", err));
// redisPub.on("error", (err) => console.error("❌ Redis PUB error:", err));

// export default redisSub;