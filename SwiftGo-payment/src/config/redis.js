// utility/redis-client.js
import Redis from "ioredis";
import { log } from "../utility/winston-log-payment.js";

let redisClient = null;

const getRedisClient = () => {
  if (!redisClient) {
    redisClient = new Redis({
      host: process.env.REDIS_HOST || "127.0.0.1",
      port: process.env.REDIS_PORT || 6379,
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      enableReadyCheck: true,
      lazyConnect: false
    });

    redisClient.on("connect", () => {
      log.info("REDIS_CONNECTED", { 
        host: process.env.REDIS_HOST || "127.0.0.1",
        port: process.env.REDIS_PORT || 6379
      });
    });

    redisClient.on("ready", () => {
      log.info("REDIS_READY", { status: "ready" });
    });

    redisClient.on("error", (err) => {
      log.error("REDIS_ERROR", { 
        errorType: err.constructor.name,
        canRetry: true
      });
    });

    redisClient.on("close", () => {
      log.warn("REDIS_DISCONNECTED", { status: "closed" });
    });

    redisClient.on("reconnecting", () => {
      log.info("REDIS_RECONNECTING", { status: "reconnecting" });
    });
  }

  return redisClient;
};

// Graceful shutdown
process.on('SIGTERM', async () => {
  if (redisClient) {
    log.info("REDIS_CLOSING", { reason: "SIGTERM" });
    await redisClient.quit();
    log.info("REDIS_CLOSED", { status: "closed" });
  }
});

process.on('SIGINT', async () => {
  if (redisClient) {
    log.info("REDIS_CLOSING", { reason: "SIGINT" });
    await redisClient.quit();
    log.info("REDIS_CLOSED", { status: "closed" });
  }
});

export default getRedisClient;