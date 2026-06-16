import client from 'prom-client';
import { mainOrderQueue } from '../queue/order-queue.js';
import { savedpendingorderQueue } from '../queue/pending-payment-queue.js';
import { pendingToConfirmQueue } from '../queue/pending-to-confirm-queue.js';
import { billQueue } from '../queue/bill-to-pdf.js';
import { billNotificationQueue } from '../queue/bill-notification.js';

const register = new client.Registry();

// Default metrics (CPU, memory, etc.)
client.collectDefaultMetrics({ 
  register,
  timeout: 5000 
});

// ===================================
// QUEUE METRICS - Gauges
// ===================================

// Waiting jobs
const queueWaitingGauge = new client.Gauge({
  name: 'queue_jobs_waiting',
  help: 'Number of jobs waiting in queue',
  labelNames: ['queue'],
  registers: [register]
});

// Active jobs
const queueActiveGauge = new client.Gauge({
  name: 'queue_jobs_active',
  help: 'Number of jobs currently processing',
  labelNames: ['queue'],
  registers: [register]
});

// Completed jobs
const queueCompletedGauge = new client.Gauge({
  name: 'queue_jobs_completed',
  help: 'Number of jobs completed successfully',
  labelNames: ['queue'],
  registers: [register]
});

// Failed jobs
const queueFailedGauge = new client.Gauge({
  name: 'queue_jobs_failed',
  help: 'Number of jobs failed',
  labelNames: ['queue'],
  registers: [register]
});

// Delayed jobs
const queueDelayedGauge = new client.Gauge({
  name: 'queue_jobs_delayed',
  help: 'Number of jobs scheduled for later',
  labelNames: ['queue'],
  registers: [register]
});

// ===================================
// QUEUE DEFINITIONS
// ===================================

const queues = [
  { name: 'main-order', instance: mainOrderQueue },
  { name: 'saved-pending-order', instance: savedpendingorderQueue },
  { name: 'pending-to-confirm', instance: pendingToConfirmQueue },
  { name: 'bill-generation', instance: billQueue },
  { name: 'bill-notification', instance: billNotificationQueue }
];

// ===================================
// UPDATE METRICS FUNCTION
// ===================================

async function updateQueueMetrics() {
  for (const queue of queues) {
    try {
      const [waiting, active, completed, failed, delayed] = await Promise.all([
        queue.instance.getWaitingCount(),
        queue.instance.getActiveCount(),
        queue.instance.getCompletedCount(),
        queue.instance.getFailedCount(),
        queue.instance.getDelayedCount()
      ]);

      queueWaitingGauge.set({ queue: queue.name }, waiting);
      queueActiveGauge.set({ queue: queue.name }, active);
      queueCompletedGauge.set({ queue: queue.name }, completed);
      queueFailedGauge.set({ queue: queue.name }, failed);
      queueDelayedGauge.set({ queue: queue.name }, delayed);
      
    } catch (err) {
      console.error(`Error updating metrics for ${queue.name}:`, err.message);
    }
  }
}

// ===================================
// AUTO-UPDATE EVERY 5 SECONDS
// ===================================

setInterval(updateQueueMetrics, 5000);

// Initial update
updateQueueMetrics();

// ===================================
// EXPORT
// ===================================

export { register, updateQueueMetrics };