import promClient from 'prom-client';

// ============================================================
//  PROMETHEUS REGISTRY
// ============================================================
const register = new promClient.Registry();

// Add default metrics (CPU, memory, event loop, etc.)
promClient.collectDefaultMetrics({ 
  register,
  prefix: 'realtime_socket_'
});

// ============================================================
//  CUSTOM METRICS
// ============================================================

// 1. Total Socket Connections (Gauge)
const totalConnections = new promClient.Gauge({
  name: 'realtime_socket_connections_total',
  help: 'Total number of active socket connections',
  registers: [register]
});

// 2. Connections by Transport (Gauge with labels)
const connectionsByTransport = new promClient.Gauge({
  name: 'realtime_socket_connections_by_transport',
  help: 'Socket connections grouped by transport type',
  labelNames: ['transport'],
  registers: [register]
});

// 3. Socket Events Counter
const socketEventsCounter = new promClient.Counter({
  name: 'realtime_socket_events_total',
  help: 'Total socket events received',
  labelNames: ['event_type'],
  registers: [register]
});

// 4. Active Rooms Gauge
const activeRooms = new promClient.Gauge({
  name: 'realtime_socket_active_rooms',
  help: 'Total number of active socket rooms',
  registers: [register]
});

// 5. Rooms by Type
const roomsByType = new promClient.Gauge({
  name: 'realtime_socket_rooms_by_type',
  help: 'Number of rooms grouped by type',
  labelNames: ['room_type'],
  registers: [register]
});

// 6. Clients per Room
const clientsPerRoom = new promClient.Gauge({
  name: 'realtime_socket_clients_per_room',
  help: 'Number of clients in each room',
  labelNames: ['room_name'],
  registers: [register]
});

// 7. Redis Events Counter
const redisEventsCounter = new promClient.Counter({
  name: 'realtime_redis_events_total',
  help: 'Total Redis pub/sub events received',
  labelNames: ['channel'],
  registers: [register]
});

// 8. Per-Branch Connections
const branchConnections = new promClient.Gauge({
  name: 'realtime_branch_connections',
  help: 'Active connections per branch',
  labelNames: ['branch_id'],
  registers: [register]
});

// 9. Per-Branch Events
const branchEvents = new promClient.Counter({
  name: 'realtime_branch_events_total',
  help: 'Total events per branch',
  labelNames: ['branch_id'],
  registers: [register]
});

// 10. Socket Errors Counter
const socketErrors = new promClient.Counter({
  name: 'realtime_socket_errors_total',
  help: 'Total socket errors',
  labelNames: ['error_type'],
  registers: [register]
});

// 11. Authentication Failures
const authFailures = new promClient.Counter({
  name: 'realtime_auth_failures_total',
  help: 'Total authentication failures',
  labelNames: ['ip'],
  registers: [register]
});

// 12. Banned IPs
const bannedIPs = new promClient.Gauge({
  name: 'realtime_banned_ips_total',
  help: 'Total number of banned IP addresses',
  registers: [register]
});

// 13. Rate Limit Hits
const rateLimitHits = new promClient.Counter({
  name: 'realtime_rate_limit_hits_total',
  help: 'Total rate limit hits',
  labelNames: ['limit_type'],
  registers: [register]
});

// 14. Connection Duration Histogram
const connectionDuration = new promClient.Histogram({
  name: 'realtime_connection_duration_seconds',
  help: 'Socket connection duration in seconds',
  buckets: [1, 5, 10, 30, 60, 300, 600, 1800, 3600],
  registers: [register]
});

// 15. Event Processing Time
const eventProcessingTime = new promClient.Histogram({
  name: 'realtime_event_processing_duration_seconds',
  help: 'Time to process socket events',
  labelNames: ['event_type'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
  registers: [register]
});

// 16. Redis Event Processing Time
const redisEventProcessingTime = new promClient.Histogram({
  name: 'realtime_redis_event_processing_duration_seconds',
  help: 'Time to process Redis events',
  labelNames: ['channel'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
  registers: [register]
});

// 17. Disconnection Reasons
const disconnectionReasons = new promClient.Counter({
  name: 'realtime_disconnections_total',
  help: 'Total disconnections grouped by reason',
  labelNames: ['reason'],
  registers: [register]
});

// 18. Invalid Room Attempts
const invalidRoomAttempts = new promClient.Counter({
  name: 'realtime_invalid_room_attempts_total',
  help: 'Total invalid room join attempts',
  registers: [register]
});

// 19. Max Rooms Exceeded
const maxRoomsExceeded = new promClient.Counter({
  name: 'realtime_max_rooms_exceeded_total',
  help: 'Total attempts to exceed max rooms per socket',
  registers: [register]
});

// 20. Redis Connection Status
const redisConnectionStatus = new promClient.Gauge({
  name: 'realtime_redis_connection_status',
  help: 'Redis connection status (1 = connected, 0 = disconnected)',
  labelNames: ['redis_type'],
  registers: [register]
});

// ============================================================
//  HELPER FUNCTIONS
// ============================================================

// Track socket connection
export function trackConnection(transport = 'unknown') {
  totalConnections.inc();
  connectionsByTransport.labels(transport).inc();
}

// Track socket disconnection
export function trackDisconnection(transport = 'unknown', reason = 'unknown', duration = 0) {
  totalConnections.dec();
  connectionsByTransport.labels(transport).dec();
  disconnectionReasons.labels(reason).inc();
  connectionDuration.observe(duration);
}

// Track socket event
export function trackSocketEvent(eventType) {
  socketEventsCounter.labels(eventType).inc();
}

// Track Redis event
export function trackRedisEvent(channel) {
  redisEventsCounter.labels(channel).inc();
}

// Track room join
export function trackRoomJoin(roomName, roomType) {
  activeRooms.inc();
  if (roomType) {
    roomsByType.labels(roomType).inc();
  }
  clientsPerRoom.labels(roomName).inc();
}

// Track room leave
export function trackRoomLeave(roomName, roomType) {
  activeRooms.dec();
  if (roomType) {
    roomsByType.labels(roomType).dec();
  }
  clientsPerRoom.labels(roomName).dec();
}

// Update room stats (bulk update)
export function updateRoomStats(roomStats) {
  // Reset all room gauges
  clientsPerRoom.reset();
  
  let totalRooms = 0;
  const roomTypeCount = {};

  Object.entries(roomStats).forEach(([roomName, count]) => {
    if (count > 0) {
      totalRooms++;
      clientsPerRoom.labels(roomName).set(count);

      // Extract room type from room name
      const roomType = extractRoomType(roomName);
      if (roomType) {
        roomTypeCount[roomType] = (roomTypeCount[roomType] || 0) + 1;
      }
    }
  });

  activeRooms.set(totalRooms);

  // Update room type counts
  Object.entries(roomTypeCount).forEach(([type, count]) => {
    roomsByType.labels(type).set(count);
  });
}

// Extract room type from room name
function extractRoomType(roomName) {
  if (roomName.includes(':order')) return 'order';
  if (roomName.includes(':kds')) return 'kds';
  if (roomName.includes(':printing')) return 'printing';
  if (roomName.includes(':billing')) return 'billing';
  if (roomName.includes(':notification')) return 'notification';
  if (roomName.includes(':kitchen')) return 'kitchen';
  if (roomName.includes(':staff')) return 'staff';
  if (roomName.includes(':status')) return 'status';
  if (roomName.startsWith('order:')) return 'order';
  if (roomName.startsWith('user:')) return 'user';
  if (roomName.startsWith('printer:')) return 'printer';
  if (roomName.startsWith('init_data:')) return 'razorpay';
  return 'other';
}

// Track branch activity
export function trackBranchConnection(branchId) {
  branchConnections.labels(branchId).inc();
}

export function trackBranchDisconnection(branchId) {
  branchConnections.labels(branchId).dec();
}

export function trackBranchEvent(branchId) {
  branchEvents.labels(branchId).inc();
}

// Track errors
export function trackSocketError(errorType = 'unknown') {
  socketErrors.labels(errorType).inc();
}

// Track auth failures
export function trackAuthFailure(ip) {
  authFailures.labels(ip).inc();
}

// Update banned IPs count
export function updateBannedIPs(count) {
  bannedIPs.set(count);
}

// Track rate limit hits
export function trackRateLimitHit(limitType = 'connection') {
  rateLimitHits.labels(limitType).inc();
}

// Track invalid room attempts
export function trackInvalidRoom() {
  invalidRoomAttempts.inc();
}

// Track max rooms exceeded
export function trackMaxRoomsExceeded() {
  maxRoomsExceeded.inc();
}

// Track event processing time
export function trackEventProcessing(eventType, durationSeconds) {
  eventProcessingTime.labels(eventType).observe(durationSeconds);
}

// Track Redis event processing time
export function trackRedisEventProcessing(channel, durationSeconds) {
  redisEventProcessingTime.labels(channel).observe(durationSeconds);
}

// Update Redis connection status
export function updateRedisStatus(redisType, isConnected) {
  redisConnectionStatus.labels(redisType).set(isConnected ? 1 : 0);
}

// Update total connections (for periodic sync)
export function updateTotalConnections(count) {
  totalConnections.set(count);
}

// Update connections by transport (for periodic sync)
export function updateConnectionsByTransport(websocket, polling) {
  connectionsByTransport.labels('websocket').set(websocket);
  connectionsByTransport.labels('polling').set(polling);
}

// ============================================================
//  METRICS ENDPOINT HANDLER
// ============================================================
export async function getMetrics() {
  return await register.metrics();
}

export function getContentType() {
  return register.contentType;
}

export { register };