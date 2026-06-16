// ===================================================================================================
// COUNTER MANAGEMENT WITH DAILY AUTO-RESET AT 5 AM
// ===================================================================================================
// Features:
// - Auto-reset at 5 AM daily for all branch counters
// - Date-based validation (resets if date changed, regardless of time)
// - Redis down fallback (uses current date to determine reset)
// - Resets: token, walkin, table, queue counters
// - Scheduled cron job for daily reset at 5:01 AM
// ===================================================================================================

import Redis from "ioredis";
import cron from "node-cron";
import pool from "../data-source.js";
import { log } from "../utility/winston-log-worker.js";

// ===================================
// REDIS SETUP
// ===================================
const redis = new Redis({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: process.env.REDIS_PORT || 6379,
  retryStrategy: (times) => {
    if (times > 3) {
      log.error("REDIS_RETRY_LIMIT_EXCEEDED", { 
        attempts: times,
        component: "counter-manager"
      });
      return null;
    }
    return Math.min(times * 50, 2000);
  },
});

redis.on("ready", () => {
  log.info("REDIS_CONNECTED", {
    component: "counter-manager",
    status: "ready"
  });
});

redis.on("error", (err) => {
  log.error("REDIS_CONNECTION_ERROR", {
    component: "counter-manager",
    errorType: err.constructor.name,
    errorMessage: err.message
  });
});

// ===================================
// HELPER: Get Current Date String (YYYY-MM-DD)
// ===================================
function getCurrentDateString() {
  const now = new Date();
  // ✅ Adjust for 5 AM cutoff
  // If time is before 5 AM, use previous day's date
  const adjustedDate = new Date(now);
  if (now.getHours() < 5) {
    adjustedDate.setDate(adjustedDate.getDate() - 1);
  }
  return adjustedDate.toISOString().split('T')[0]; // "2025-01-11"
}

// ===================================
// HELPER: Get All Active Branch IDs
// ===================================
async function getAllBranchIds() {
  try {
    const result = await pool.query(
      'SELECT branch_id FROM branches WHERE active = true'
    );
    
    const branchIds = result.rows.map(row => row.branch_id);
    
    log.debug("BRANCHES_FETCHED", {
      count: branchIds.length,
      branchIds
    });
    
    return branchIds;
  } catch (err) {
    log.error("BRANCHES_FETCH_FAILED", {
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    return []; // Fallback to empty array
  }
}

// ===================================
// CHECK & RESET COUNTERS IF NEEDED
// ===================================
async function checkAndResetCounters(branchId) {
  const dateKey = `branch:${branchId}:last_reset_date`;
  const currentDate = getCurrentDateString();

  try {
    // Get last reset date from Redis
    const lastResetDate = await redis.get(dateKey);

    // ✅ CASE 1: Redis down or no date stored
    if (!lastResetDate) {
      log.warn("COUNTER_RESET_NO_DATE", { 
        branchId,
        reason: "Redis down or first run"
      });
      await resetAllCounters(branchId);
      await redis.set(dateKey, currentDate);
      return;
    }

    // ✅ CASE 2: Date changed (new day detected)
    if (lastResetDate !== currentDate) {
      log.info("COUNTER_RESET_DATE_CHANGED", {
        branchId,
        lastResetDate,
        currentDate,
        currentTime: new Date().toISOString()
      });
      await resetAllCounters(branchId);
      await redis.set(dateKey, currentDate);
      return;
    }

    // ✅ CASE 3: Same operational day (no reset needed)
    log.debug("COUNTER_ALREADY_RESET", { 
      branchId, 
      currentDate 
    });

  } catch (err) {
    log.error("COUNTER_RESET_CHECK_FAILED", {
      branchId,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// RESET ALL COUNTERS FOR A BRANCH
// ===================================
async function resetAllCounters(branchId) {
  const counterTypes = ['takeaway', 'dinein', 'table', 'queue', 'delivery'];
  
  try {
    const pipeline = redis.pipeline();

    counterTypes.forEach(type => {
      const key = `branch:${branchId}:${type}`;
      pipeline.set(key, 0);
    });

    await pipeline.exec();

    log.info("COUNTERS_RESET_SUCCESS", {
      branchId,
      countersReset: counterTypes,
      resetTime: new Date().toISOString()
    });

  } catch (err) {
    log.error("COUNTERS_RESET_FAILED", {
      branchId,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// GET NEXT COUNTER WITH AUTO-RESET
// ===================================
async function getNextCounter(branchId, type) {
  // ✅ Check and reset if needed before incrementing
  await checkAndResetCounters(branchId);

  const key = `branch:${branchId}:${type}`;
  
  try {
    const value = await redis.incr(key);
    
    log.debug("COUNTER_INCREMENTED", {
      branchId,
      type,
      value
    });
    
    return value;
  } catch (err) {
    log.error("COUNTER_INCREMENT_FAILED", {
      branchId,
      type,
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    throw err;
  }
}

// ===================================
// SCHEDULED RESET JOB (runs at 5:01 AM daily)
// ===================================
cron.schedule('1 5 * * *', async () => {
  log.info("CRON_RESET_TRIGGERED", {
    scheduledTime: "5:01 AM",
    timestamp: new Date().toISOString()
  });
  
  try {
    // Get all branch IDs from database
    const branches = await getAllBranchIds();
    
    if (branches.length === 0) {
      log.warn("CRON_NO_BRANCHES", {
        reason: "No active branches found"
      });
      return;
    }
    
    let successCount = 0;
    let failCount = 0;
    
    for (const branchId of branches) {
      try {
        const dateKey = `branch:${branchId}:last_reset_date`;
        const currentDate = getCurrentDateString();
        const lastResetDate = await redis.get(dateKey);
        
        // Only reset if not already done today
        if (lastResetDate !== currentDate) {
          await resetAllCounters(branchId);
          await redis.set(dateKey, currentDate);
          log.info("CRON_BRANCH_RESET_SUCCESS", { branchId });
          successCount++;
        } else {
          log.debug("CRON_BRANCH_ALREADY_RESET", { branchId });
        }
      } catch (branchErr) {
        log.error("CRON_BRANCH_RESET_FAILED", {
          branchId,
          errorType: branchErr.constructor.name,
          errorMessage: branchErr.message
        });
        failCount++;
      }
    }
    
    log.info("CRON_RESET_COMPLETED", {
      totalBranches: branches.length,
      successCount,
      failCount
    });
  } catch (err) {
    log.error("CRON_RESET_FAILED", {
      errorType: err.constructor.name,
      errorMessage: err.message
    });
  }
}, {
  timezone: "Asia/Kolkata" // ✅ Set your timezone
});

// ===================================
// GRACEFUL SHUTDOWN
// ===================================
async function gracefulShutdown(signal) {
  log.info("SHUTDOWN_INITIATED", { 
    signal,
    component: "counter-manager"
  });
  
  try {
    log.info("REDIS_CLOSING", { 
      component: "counter-manager" 
    });
    await redis.quit();
    
    log.info("SHUTDOWN_COMPLETE", {
      component: "counter-manager"
    });
    process.exit(0);
  } catch (err) {
    log.error("SHUTDOWN_ERROR", {
      component: "counter-manager",
      errorType: err.constructor.name,
      errorMessage: err.message
    });
    process.exit(1);
  }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// ===================================
// STARTUP LOG
// ===================================
log.info("COUNTER_MANAGER_INITIALIZED", {
  nodeEnv: process.env.NODE_ENV || "development",
  redisHost: process.env.REDIS_HOST || "127.0.0.1",
  redisPort: process.env.REDIS_PORT || 6379,
  timezone: "Asia/Kolkata",
  cronSchedule: "5:01 AM daily"
});

// ===================================
// EXPORTS
// ===================================
export { getNextCounter, resetAllCounters, checkAndResetCounters };