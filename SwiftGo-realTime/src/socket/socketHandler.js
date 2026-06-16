import { redisSub } from "../conf/redis.js";
import { log } from "../utility/winston-loger-realtime.js";
import * as metrics from "../Prometheus/Prometheus.js";

const MAX_ROOMS_PER_SOCKET = 50;
const MAX_ROOM_NAME_LENGTH = 200;

export default function socketHandler(io) {
  const roomStats = {};
  const socketConnectionTimes = new Map(); // Track connection start times

  io.on("connection", (socket) => {
    const connectTime = Date.now();
    socketConnectionTimes.set(socket.id, connectTime);
    
    const transport = socket.conn.transport.name;
    
    log.socketConnect(socket.id, { 
      address: socket.handshake.address,
      transport 
    });

    // Track connection metrics
    metrics.trackConnection(transport);

    // Track rooms joined by this socket
    socket.roomCount = 0;

    // Validate room name
    const isValidRoom = (room) => {
      if (!room || typeof room !== 'string') return false;
      if (room.length > MAX_ROOM_NAME_LENGTH) return false;
      if (!/^[a-zA-Z0-9_:-]+$/.test(room)) return false;
      return true;
    };

    // Extract room type helper
    const getRoomType = (roomName) => {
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
      return 'other';
    };

    // Join multiple rooms
    socket.on("joinRooms", (rooms) => {
      const eventStart = Date.now();
      
      try {
        metrics.trackSocketEvent('joinRooms');
        
        if (!Array.isArray(rooms)) {
          socket.emit("error", { message: "Rooms must be an array" });
          log.warn('Invalid joinRooms request', { socketId: socket.id, rooms });
          metrics.trackSocketError('invalid_rooms_array');
          return;
        }

        if (socket.roomCount + rooms.length > MAX_ROOMS_PER_SOCKET) {
          socket.emit("error", { message: `Max ${MAX_ROOMS_PER_SOCKET} rooms allowed` });
          log.securityEvent('Max rooms exceeded', { socketId: socket.id, attempted: rooms.length });
          metrics.trackMaxRoomsExceeded();
          return;
        }

        const validRooms = rooms.filter(isValidRoom);
        if (validRooms.length !== rooms.length) {
          log.warn('Some rooms invalid', { socketId: socket.id, invalid: rooms.length - validRooms.length });
          metrics.trackInvalidRoom();
        }

        validRooms.forEach((room) => {
          socket.join(room);
          if (!roomStats[room]) roomStats[room] = 0;
          roomStats[room]++;
          socket.roomCount++;
          
          // Track metrics
          const roomType = getRoomType(room);
          metrics.trackRoomJoin(room, roomType);
          
          // Extract branch ID if present
          const branchMatch = room.match(/branch_(\w+)/);
          if (branchMatch) {
            metrics.trackBranchConnection(branchMatch[1]);
          }
        });

        log.debug('Socket joined rooms', { socketId: socket.id, count: validRooms.length });
        socket.emit("roomsJoined", { rooms: validRooms, success: true });
      } catch (err) {
        log.error('Error in joinRooms', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('joinRooms_error');
        socket.emit("error", { message: "Failed to join rooms" });
      } finally {
        const duration = (Date.now() - eventStart) / 1000;
        metrics.trackEventProcessing('joinRooms', duration);
      }
    });

    // Join single room
    socket.on("joinRoom", (room) => {
      const eventStart = Date.now();
      
      try {
        metrics.trackSocketEvent('joinRoom');
        
        if (!isValidRoom(room)) {
          socket.emit("error", { message: "Invalid room name" });
          log.warn('Invalid room name', { socketId: socket.id, room });
          metrics.trackInvalidRoom();
          return;
        }

        if (socket.roomCount >= MAX_ROOMS_PER_SOCKET) {
          socket.emit("error", { message: `Max ${MAX_ROOMS_PER_SOCKET} rooms allowed` });
          log.securityEvent('Max rooms exceeded', { socketId: socket.id });
          metrics.trackMaxRoomsExceeded();
          return;
        }

        socket.join(room);
        if (!roomStats[room]) roomStats[room] = 0;
        roomStats[room]++;
        socket.roomCount++;

        // Track metrics
        const roomType = getRoomType(room);
        metrics.trackRoomJoin(room, roomType);

        const [fullPrefix, roomTypeFromName] = room.split(':');
        const branchId = fullPrefix?.replace('branch_', '');

        if (branchId && branchId !== fullPrefix) {
          metrics.trackBranchConnection(branchId);
        }

        log.info('Socket joined room', { 
          socketId: socket.id, 
          room, 
          roomType: roomTypeFromName || 'unknown',
          branchId 
        });

        socket.emit("roomJoined", { room, success: true });
      } catch (err) {
        log.error('Error in joinRoom', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('joinRoom_error');
        socket.emit("error", { message: "Failed to join room" });
      } finally {
        const duration = (Date.now() - eventStart) / 1000;
        metrics.trackEventProcessing('joinRoom', duration);
      }
    });

    // Join printing room
    socket.on("join:printing", ({ branchId, userId }) => {
      const eventStart = Date.now();
      
      try {
        metrics.trackSocketEvent('join:printing');
        
        if (!branchId || !userId) {
          socket.emit("join:printing:error", { 
            message: "Both branchId and userId are required" 
          });
          log.warn('Printing join rejected', { socketId: socket.id, branchId, userId });
          metrics.trackSocketError('printing_missing_params');
          return;
        }

        const room = `branch_${branchId}:user_${userId}:printing`;
        socket.join(room);
        
        if (!roomStats[room]) roomStats[room] = 0;
        roomStats[room]++;
        socket.roomCount++;
        
        // Track metrics
        metrics.trackRoomJoin(room, 'printing');
        metrics.trackBranchConnection(branchId);
        
        log.info('Socket joined printing room', { 
          socketId: socket.id, 
          room, 
          branchId, 
          userId 
        });
        
        socket.emit("join:printing:success", { room, branchId, userId });
      } catch (err) {
        log.error('Error in join:printing', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('join:printing_error');
        socket.emit("join:printing:error", { message: "Failed to join printing room" });
      } finally {
        const duration = (Date.now() - eventStart) / 1000;
        metrics.trackEventProcessing('join:printing', duration);
      }
    });

    // Join Razorpay init room
    socket.on("join:razorpay_init", async ({ orderId }) => {
      const eventStart = Date.now();
      
      try {
        metrics.trackSocketEvent('join:razorpay_init');
        
        if (!orderId) {
          socket.emit("error", { message: "orderId required" });
          log.warn('Razorpay join rejected', { socketId: socket.id });
          metrics.trackSocketError('razorpay_missing_orderId');
          return;
        }

        const room = `init_data:order_${orderId}`;
        socket.join(room);

        if (!roomStats[room]) roomStats[room] = 0;
        roomStats[room]++;
        socket.roomCount++;
        
        // Track metrics
        metrics.trackRoomJoin(room, 'razorpay');

        const redisKey = `razor_init_data:${orderId}`;
        
        try {
          const cached = await redisSub.get(redisKey);

          if (cached) {
            const parsedData = JSON.parse(cached);
            socket.emit('razorpay:update', parsedData);
            log.info('Razorpay init data sent (cached)', { 
              socketId: socket.id, 
              orderId, 
              room 
            });
          } else {
            log.info('Razorpay init data waiting', { 
              socketId: socket.id, 
              orderId, 
              room 
            });
          }

          socket.emit("join:razorpay_init:success", { room, orderId, cached: !!cached });
        } catch (err) {
          log.error('Redis get error for Razorpay', { 
            socketId: socket.id, 
            redisKey, 
            error: err.message 
          });
          metrics.trackSocketError('razorpay_redis_error');
          socket.emit("join:razorpay_init:success", { room, orderId, cached: false });
        }
      } catch (err) {
        log.error('Error in join:razorpay_init', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('join:razorpay_init_error');
        socket.emit("error", { message: "Failed to join Razorpay room" });
      } finally {
        const duration = (Date.now() - eventStart) / 1000;
        metrics.trackEventProcessing('join:razorpay_init', duration);
      }
    });

    // Leave printing room
    socket.on("leave:printing", ({ branchId, userId }) => {
      try {
        metrics.trackSocketEvent('leave:printing');
        
        if (!branchId || !userId) {
          socket.emit("error", { message: "Both branchId and userId required" });
          return;
        }

        const room = `branch_${branchId}:user_${userId}:printing`;
        socket.leave(room);
        
        if (roomStats[room]) {
          roomStats[room]--;
          if (roomStats[room] <= 0) delete roomStats[room];
        }
        socket.roomCount = Math.max(0, socket.roomCount - 1);
        
        // Track metrics
        metrics.trackRoomLeave(room, 'printing');
        metrics.trackBranchDisconnection(branchId);
        
        log.debug('Socket left printing room', { socketId: socket.id, room });
        socket.emit("leave:printing:success", { room });
      } catch (err) {
        log.error('Error in leave:printing', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('leave:printing_error');
      }
    });

    // Leave room
    socket.on("leaveRoom", (room) => {
      try {
        metrics.trackSocketEvent('leaveRoom');
        
        socket.leave(room);
        if (roomStats[room]) roomStats[room]--;
        socket.roomCount = Math.max(0, socket.roomCount - 1);
        
        // Track metrics
        const roomType = getRoomType(room);
        metrics.trackRoomLeave(room, roomType);
        
        log.debug('Socket left room', { socketId: socket.id, room });
        socket.emit("roomLeft", { room, success: true });
      } catch (err) {
        log.error('Error in leaveRoom', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('leaveRoom_error');
      }
    });

    // Get stats
    socket.on("getRoomStats", () => {
      try {
        metrics.trackSocketEvent('getRoomStats');
        
        socket.emit("roomStats", {
          stats: roomStats,
          totalConnections: io.engine.clientsCount,
        });
      } catch (err) {
        log.error('Error in getRoomStats', { socketId: socket.id, error: err.message });
        metrics.trackSocketError('getRoomStats_error');
      }
    });

    // Ping/Pong
    socket.on("ping", () => {
      metrics.trackSocketEvent('ping');
      socket.emit("pong", { timestamp: Date.now() });
    });

    // Disconnect
    socket.on("disconnect", (reason) => {
      const connectDuration = socketConnectionTimes.has(socket.id) 
        ? (Date.now() - socketConnectionTimes.get(socket.id)) / 1000 
        : 0;
      
      log.socketDisconnect(socket.id, reason);
      
      // Track disconnection metrics
      const transport = socket.conn?.transport?.name || 'unknown';
      metrics.trackDisconnection(transport, reason, connectDuration);
      
      const rooms = Array.from(socket.rooms);
      rooms.forEach((room) => {
        if (room !== socket.id && roomStats[room]) {
          roomStats[room]--;
          if (roomStats[room] <= 0) delete roomStats[room];
          
          // Track room leave
          const roomType = getRoomType(room);
          metrics.trackRoomLeave(room, roomType);
          
          // Track branch disconnection
          const branchMatch = room.match(/branch_(\w+)/);
          if (branchMatch) {
            metrics.trackBranchDisconnection(branchMatch[1]);
          }
        }
      });
      
      // Clean up connection time tracking
      socketConnectionTimes.delete(socket.id);
    });

    // Error handler
    socket.on("error", (err) => {
      log.error('Socket error', { socketId: socket.id, error: err.message });
      metrics.trackSocketError('socket_error');
    });
  });

  // Server error
  io.on("error", (err) => {
    log.error('Socket.IO server error', { error: err.message, stack: err.stack });
    metrics.trackSocketError('server_error');
  });

  // Periodic room stats update
  setInterval(() => {
    metrics.updateRoomStats(roomStats);
  }, 15000); // Every 15 seconds

  return io;
}// import { redisSub } from "../conf/redis.js";
// import { log } from "../utility/winston-loger-realtime.js";

// const MAX_ROOMS_PER_SOCKET = 50;
// const MAX_ROOM_NAME_LENGTH = 200;

// export default function socketHandler(io) {
//   const roomStats = {};

//   io.on("connection", (socket) => {
//     log.socketConnect(socket.id, { 
//       address: socket.handshake.address,
//       transport: socket.conn.transport.name 
//     });

//     // Track rooms joined by this socket
//     socket.roomCount = 0;

//     // Validate room name
//     const isValidRoom = (room) => {
//       if (!room || typeof room !== 'string') return false;
//       if (room.length > MAX_ROOM_NAME_LENGTH) return false;
//       if (!/^[a-zA-Z0-9_:-]+$/.test(room)) return false;
//       return true;
//     };

//     // Join multiple rooms
//     socket.on("joinRooms", (rooms) => {
//       try {
//         if (!Array.isArray(rooms)) {
//           socket.emit("error", { message: "Rooms must be an array" });
//           log.warn('Invalid joinRooms request', { socketId: socket.id, rooms });
//           return;
//         }

//         if (socket.roomCount + rooms.length > MAX_ROOMS_PER_SOCKET) {
//           socket.emit("error", { message: `Max ${MAX_ROOMS_PER_SOCKET} rooms allowed` });
//           log.securityEvent('Max rooms exceeded', { socketId: socket.id, attempted: rooms.length });
//           return;
//         }

//         const validRooms = rooms.filter(isValidRoom);
//         if (validRooms.length !== rooms.length) {
//           log.warn('Some rooms invalid', { socketId: socket.id, invalid: rooms.length - validRooms.length });
//         }

//         validRooms.forEach((room) => {
//           socket.join(room);
//           if (!roomStats[room]) roomStats[room] = 0;
//           roomStats[room]++;
//           socket.roomCount++;
//         });

//         log.debug('Socket joined rooms', { socketId: socket.id, count: validRooms.length });
//         socket.emit("roomsJoined", { rooms: validRooms, success: true });
//       } catch (err) {
//         log.error('Error in joinRooms', { socketId: socket.id, error: err.message });
//         socket.emit("error", { message: "Failed to join rooms" });
//       }
//     });

//     // Join single room
//     socket.on("joinRoom", (room) => {
//       try {
//         if (!isValidRoom(room)) {
//           socket.emit("error", { message: "Invalid room name" });
//           log.warn('Invalid room name', { socketId: socket.id, room });
//           return;
//         }

//         if (socket.roomCount >= MAX_ROOMS_PER_SOCKET) {
//           socket.emit("error", { message: `Max ${MAX_ROOMS_PER_SOCKET} rooms allowed` });
//           log.securityEvent('Max rooms exceeded', { socketId: socket.id });
//           return;
//         }

//         socket.join(room);
//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//         socket.roomCount++;

//         const [fullPrefix, roomType] = room.split(':');
//         const branchId = fullPrefix?.replace('branch_', '');

//         log.info('Socket joined room', { 
//           socketId: socket.id, 
//           room, 
//           roomType: roomType || 'unknown',
//           branchId 
//         });

//         socket.emit("roomJoined", { room, success: true });
//       } catch (err) {
//         log.error('Error in joinRoom', { socketId: socket.id, error: err.message });
//         socket.emit("error", { message: "Failed to join room" });
//       }
//     });

//     // Join printing room
//     socket.on("join:printing", ({ branchId, userId }) => {
//       try {
//         if (!branchId || !userId) {
//           socket.emit("join:printing:error", { 
//             message: "Both branchId and userId are required" 
//           });
//           log.warn('Printing join rejected', { socketId: socket.id, branchId, userId });
//           return;
//         }

//         const room = `branch_${branchId}:user_${userId}:printing`;
//         socket.join(room);
        
//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//         socket.roomCount++;
        
//         log.info('Socket joined printing room', { 
//           socketId: socket.id, 
//           room, 
//           branchId, 
//           userId 
//         });
        
//         socket.emit("join:printing:success", { room, branchId, userId });
//       } catch (err) {
//         log.error('Error in join:printing', { socketId: socket.id, error: err.message });
//         socket.emit("join:printing:error", { message: "Failed to join printing room" });
//       }
//     });

//     // Join Razorpay init room
//     socket.on("join:razorpay_init", async ({ orderId }) => {
//       try {
//         if (!orderId) {
//           socket.emit("error", { message: "orderId required" });
//           log.warn('Razorpay join rejected', { socketId: socket.id });
//           return;
//         }

//         const room = `init_data:order_${orderId}`;
//         socket.join(room);

//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//         socket.roomCount++;

//         const redisKey = `razor_init_data:${orderId}`;
        
//         try {
//           const cached = await redisSub.get(redisKey);

//           if (cached) {
//             const parsedData = JSON.parse(cached);
//             socket.emit('razorpay:update', parsedData);
//             log.info('Razorpay init data sent (cached)', { 
//               socketId: socket.id, 
//               orderId, 
//               room 
//             });
//           } else {
//             log.info('Razorpay init data waiting', { 
//               socketId: socket.id, 
//               orderId, 
//               room 
//             });
//           }

//           socket.emit("join:razorpay_init:success", { room, orderId, cached: !!cached });
//         } catch (err) {
//           log.error('Redis get error for Razorpay', { 
//             socketId: socket.id, 
//             redisKey, 
//             error: err.message 
//           });
//           socket.emit("join:razorpay_init:success", { room, orderId, cached: false });
//         }
//       } catch (err) {
//         log.error('Error in join:razorpay_init', { socketId: socket.id, error: err.message });
//         socket.emit("error", { message: "Failed to join Razorpay room" });
//       }
//     });

//     // Leave printing room
//     socket.on("leave:printing", ({ branchId, userId }) => {
//       try {
//         if (!branchId || !userId) {
//           socket.emit("error", { message: "Both branchId and userId required" });
//           return;
//         }

//         const room = `branch_${branchId}:user_${userId}:printing`;
//         socket.leave(room);
        
//         if (roomStats[room]) {
//           roomStats[room]--;
//           if (roomStats[room] <= 0) delete roomStats[room];
//         }
//         socket.roomCount = Math.max(0, socket.roomCount - 1);
        
//         log.debug('Socket left printing room', { socketId: socket.id, room });
//         socket.emit("leave:printing:success", { room });
//       } catch (err) {
//         log.error('Error in leave:printing', { socketId: socket.id, error: err.message });
//       }
//     });

//     // Leave room
//     socket.on("leaveRoom", (room) => {
//       try {
//         socket.leave(room);
//         if (roomStats[room]) roomStats[room]--;
//         socket.roomCount = Math.max(0, socket.roomCount - 1);
        
//         log.debug('Socket left room', { socketId: socket.id, room });
//         socket.emit("roomLeft", { room, success: true });
//       } catch (err) {
//         log.error('Error in leaveRoom', { socketId: socket.id, error: err.message });
//       }
//     });

//     // Get stats
//     socket.on("getRoomStats", () => {
//       try {
//         socket.emit("roomStats", {
//           stats: roomStats,
//           totalConnections: io.engine.clientsCount,
//         });
//       } catch (err) {
//         log.error('Error in getRoomStats', { socketId: socket.id, error: err.message });
//       }
//     });

//     // Ping/Pong
//     socket.on("ping", () => {
//       socket.emit("pong", { timestamp: Date.now() });
//     });

//     // Disconnect
//     socket.on("disconnect", (reason) => {
//       log.socketDisconnect(socket.id, reason);
      
//       const rooms = Array.from(socket.rooms);
//       rooms.forEach((room) => {
//         if (room !== socket.id && roomStats[room]) {
//           roomStats[room]--;
//           if (roomStats[room] <= 0) delete roomStats[room];
//         }
//       });
//     });

//     // Error handler
//     socket.on("error", (err) => {
//       log.error('Socket error', { socketId: socket.id, error: err.message });
//     });
//   });

//   // Server error
//   io.on("error", (err) => {
//     log.error('Socket.IO server error', { error: err.message, stack: err.stack });
//   });

//   return io;
// }
// import { redisSub } from "../conf/redis.js";

// export default function socketHandler(io) {
//   const roomStats = {};

//   io.on("connection", (socket) => {
//     console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//     console.log("✅ CLIENT CONNECTED TO SWIFTGO SOCKETS");
//     console.log(`🆔 Socket ID: ${socket.id}`);
//     console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

//     // Join multiple rooms
//     socket.on("joinRooms", (rooms) => {
//       if (!Array.isArray(rooms)) {
//         socket.emit("error", { message: "Rooms must be an array" });
//         return;
//       }

//       rooms.forEach((room) => {
//         socket.join(room);
//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//       });

//       console.log(`📍 Socket ${socket.id} joined ${rooms.length} rooms:`, rooms);
//       socket.emit("roomsJoined", { rooms, success: true });
//     });

//     // Join single room
//     socket.on("joinRoom", (room) => {
//       if (!room || typeof room !== 'string') {
//         socket.emit("error", { message: "Invalid room name" });
//         return;
//       }

//       socket.join(room);
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;

//       const [fullPrefix, roomType] = room.split(':');
//       const branchId = fullPrefix?.replace('branch_', '');

//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//       console.log(`✅ CLIENT CONNECTED TO ${roomType?.toUpperCase() || 'UNKNOWN'} EVENT`);
//       console.log(`📦 Room Name: ${roomType || 'unknown'}`);
//       if (branchId) console.log(`🏢 Branch ID: ${branchId}`);
//       console.log(`🔗 Full Room: ${room}`);
//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

//       socket.emit("roomJoined", { room, success: true });
//     });

//     // 🖨️ Join printing room
//     socket.on("join:printing", ({ branchId, userId }) => {
//       if (!branchId || !userId) {
//         socket.emit("join:printing:error", { 
//           message: "Both branchId and userId are required to join printing room" 
//         });
//         console.warn(`❌ Printing join rejected - Missing data`, { branchId, userId, socketId: socket.id });
//         return;
//       }

//       const room = `branch_${branchId}:user_${userId}:printing`;
//       socket.join(room);
      
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;
      
//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//       console.log("✅ CLIENT CONNECTED TO PRINTING EVENT");
//       console.log(`📦 Room Name: printing`);
//       console.log(`🏢 Branch ID: ${branchId}`);
//       console.log(`👤 User ID: ${userId}`);
//       console.log(`🔗 Full Room: ${room}`);
//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      
//       socket.emit("join:printing:success", { room, branchId, userId });
//     });

//     // 💳 Join Razorpay init room (NEW)
//     socket.on("join:razorpay_init", async ({ orderId }) => {
//       if (!orderId) {
//         socket.emit("error", { message: "orderId required" });
//         return;
//       }

//       const room = `init_data:order_${orderId}`;
//       socket.join(room);

//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;

//       // Check Redis for cached data
//       const redisKey = `razor_init_data:${orderId}`;
      
//       try {
//         const cached = await redisSub.get(redisKey);

//         if (cached) {
//           const parsedData = JSON.parse(cached);
//           socket.emit('razorpay:update', parsedData);
//           console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//           console.log("✅ RAZORPAY INIT DATA SENT (CACHED)");
//           console.log(`📦 Order ID: ${orderId}`);
//           console.log(`🔗 Full Room: ${room}`);
//           console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//         } else {
//           console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//           console.log("⏳ RAZORPAY INIT DATA WAITING");
//           console.log(`📦 Order ID: ${orderId}`);
//           console.log(`🔗 Full Room: ${room}`);
//           console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//         }

//         socket.emit("join:razorpay_init:success", { room, orderId, cached: !!cached });
//       } catch (err) {
//         console.error(`❌ Redis get error for ${redisKey}:`, err.message);
//         socket.emit("join:razorpay_init:success", { room, orderId, cached: false });
//       }
//     });

//     // 🖨️ Leave printing room
//     socket.on("leave:printing", ({ branchId, userId }) => {
//       if (!branchId || !userId) {
//         socket.emit("error", { message: "Both branchId and userId required to leave printing room" });
//         return;
//       }

//       const room = `branch_${branchId}:user_${userId}:printing`;
//       socket.leave(room);
      
//       if (roomStats[room]) {
//         roomStats[room]--;
//         if (roomStats[room] <= 0) delete roomStats[room];
//       }
      
//       console.log(`📤 Socket ${socket.id} left printing room: ${room}`);
//       socket.emit("leave:printing:success", { room });
//     });

//     // Leave room
//     socket.on("leaveRoom", (room) => {
//       socket.leave(room);
//       if (roomStats[room]) roomStats[room]--;
//       console.log(`🚪 Socket ${socket.id} left room: ${room}`);
//       socket.emit("roomLeft", { room, success: true });
//     });

//     // Get stats
//     socket.on("getRoomStats", () => {
//       socket.emit("roomStats", {
//         stats: roomStats,
//         totalConnections: io.engine.clientsCount,
//       });
//     });

//     // Ping/Pong
//     socket.on("ping", () => {
//       socket.emit("pong", { timestamp: Date.now() });
//     });

//     // Disconnect
//     socket.on("disconnect", (reason) => {
//       console.log(`❌ Client disconnected: ${socket.id} (${reason})`);
      
//       const rooms = Array.from(socket.rooms);
//       rooms.forEach((room) => {
//         if (roomStats[room]) {
//           roomStats[room]--;
//           if (roomStats[room] <= 0) delete roomStats[room];
//         }
//       });
//     });

//     // Error handler
//     socket.on("error", (err) => {
//       console.error(`❌ Socket error [${socket.id}]:`, err);
//     });
//   });

//   // Server error
//   io.on("error", (err) => {
//     console.error("❌ Socket.IO server error:", err);
//   });

//   return io;
// }
// export default function socketHandler(io) {
//   const roomStats = {};

//   io.on("connection", (socket) => {
//     console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//     console.log("✅ CLIENT CONNECTED TO SWIFTGO SOCKETS");
//     console.log(`🆔 Socket ID: ${socket.id}`);
//     console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

//     // Join multiple rooms
//     socket.on("joinRooms", (rooms) => {
//       if (!Array.isArray(rooms)) {
//         socket.emit("error", { message: "Rooms must be an array" });
//         return;
//       }

//       rooms.forEach((room) => {
//         socket.join(room);
//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//       });

//       console.log(`📍 Socket ${socket.id} joined ${rooms.length} rooms:`, rooms);
//       socket.emit("roomsJoined", { rooms, success: true });
//     });

//     // Join single room
//     socket.on("joinRoom", (room) => {
//       if (!room || typeof room !== 'string') {
//         socket.emit("error", { message: "Invalid room name" });
//         return;
//       }

//       socket.join(room);
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;

//       // ✅ Extract room type and IDs
//       const [fullPrefix, roomType] = room.split(':');
//       const branchId = fullPrefix?.replace('branch_', '');

//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//       console.log(`✅ CLIENT CONNECTED TO ${roomType?.toUpperCase() || 'UNKNOWN'} EVENT`);
//       console.log(`📦 Room Name: ${roomType || 'unknown'}`);
//       if (branchId) console.log(`🏢 Branch ID: ${branchId}`);
//       console.log(`🔗 Full Room: ${room}`);
//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

//       socket.emit("roomJoined", { room, success: true });
//     });

//     // 🖨️ Join printing room - REQUIRES both branchId AND userId
//     socket.on("join:printing", ({ branchId, userId }) => {
      
//       // 🔒 STRICT VALIDATION
//       if (!branchId || !userId) {
//         socket.emit("join:printing:error", { 
//           message: "Both branchId and userId are required to join printing room" 
//         });
//         console.warn(`❌ Printing join rejected - Missing data`, { branchId, userId, socketId: socket.id });
//         return;
//       }

//       // ✅ Create combined room name
//       const room = `branch_${branchId}:user_${userId}:printing`;
//       socket.join(room);
      
//       // Update stats
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;
      
//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
//       console.log("✅ CLIENT CONNECTED TO PRINTING EVENT");
//       console.log(`📦 Room Name: printing`);
//       console.log(`🏢 Branch ID: ${branchId}`);
//       console.log(`👤 User ID: ${userId}`);
//       console.log(`🔗 Full Room: ${room}`);
//       console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      
//       socket.emit("join:printing:success", { 
//         room,
//         branchId,
//         userId 
//       });
//     });

//     // 🖨️ Leave printing room
//     socket.on("leave:printing", ({ branchId, userId }) => {
//       if (!branchId || !userId) {
//         socket.emit("error", { message: "Both branchId and userId required to leave printing room" });
//         return;
//       }

//       const room = `branch_${branchId}:user_${userId}:printing`;
//       socket.leave(room);
      
//       // Update stats
//       if (roomStats[room]) {
//         roomStats[room]--;
//         if (roomStats[room] <= 0) delete roomStats[room];
//       }
      
//       console.log(`📤 Socket ${socket.id} left printing room: ${room}`);
//       socket.emit("leave:printing:success", { room });
//     });

//     // Leave room
//     socket.on("leaveRoom", (room) => {
//       socket.leave(room);
//       if (roomStats[room]) roomStats[room]--;
//       console.log(`🚪 Socket ${socket.id} left room: ${room}`);
//       socket.emit("roomLeft", { room, success: true });
//     });

//     // Get stats
//     socket.on("getRoomStats", () => {
//       socket.emit("roomStats", {
//         stats: roomStats,
//         totalConnections: io.engine.clientsCount,
//       });
//     });

//     // Ping/Pong
//     socket.on("ping", () => {
//       socket.emit("pong", { timestamp: Date.now() });
//     });

//     // Disconnect
//     socket.on("disconnect", (reason) => {
//       console.log(`❌ Client disconnected: ${socket.id} (${reason})`);
      
//       const rooms = Array.from(socket.rooms);
//       rooms.forEach((room) => {
//         if (roomStats[room]) {
//           roomStats[room]--;
//           if (roomStats[room] <= 0) delete roomStats[room];
//         }
//       });
//     });

//     // Error handler
//     socket.on("error", (err) => {
//       console.error(`❌ Socket error [${socket.id}]:`, err);
//     });
//   });

//   // Server error
//   io.on("error", (err) => {
//     console.error("❌ Socket.IO server error:", err);
//   });

//   return io;
// }







































// export default function socketHandler(io) {
//   const roomStats = {};

//   io.on("connection", (socket) => {
//     console.log(`✅ Client connected: ${socket.id}`);

//     // Join multiple rooms
//     socket.on("joinRooms", (rooms) => {
//       if (!Array.isArray(rooms)) {
//         socket.emit("error", { message: "Rooms must be an array" });
//         return;
//       }

//       rooms.forEach((room) => {
//         socket.join(room);
//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//       });

//       console.log(`🔐 Socket ${socket.id} joined ${rooms.length} rooms:`, rooms);
//       socket.emit("roomsJoined", { rooms, success: true });
//     });

//     // Join single room
//     socket.on("joinRoom", (room) => {
//       if (!room || typeof room !== 'string') {
//         socket.emit("error", { message: "Invalid room name" });
//         return;
//       }

//       socket.join(room);
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;

//       console.log(`🔐 Socket ${socket.id} joined room: ${room}`);
//       socket.emit("roomJoined", { room, success: true });
//     });

//     // 🖨️ Join printing room - REQUIRES both branchId AND userId
//     socket.on("join:printing", ({ branchId, userId }) => {
      
//       // 🔒 STRICT VALIDATION
//       if (!branchId || !userId) {
//         socket.emit("join:printing:error", { 
//           message: "Both branchId and userId are required to join printing room" 
//         });
//         console.warn(`❌ Printing join rejected - Missing data`, { branchId, userId, socketId: socket.id });
//         return;
//       }

//       // ✅ Create combined room name
//       const room = `branch_${branchId}:user_${userId}:printing`;
//       socket.join(room);
      
//       // Update stats
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;
      
//       console.log(`✅ Socket ${socket.id} joined printing room: ${room}`);
      
//       socket.emit("join:printing:success", { 
//         room,
//         branchId,
//         userId 
//       });
//     });

//     // 🖨️ Leave printing room
//     socket.on("leave:printing", ({ branchId, userId }) => {
//       if (!branchId || !userId) {
//         socket.emit("error", { message: "Both branchId and userId required to leave printing room" });
//         return;
//       }

//       const room = `branch_${branchId}:user_${userId}:printing`;
//       socket.leave(room);
      
//       // Update stats
//       if (roomStats[room]) {
//         roomStats[room]--;
//         if (roomStats[room] <= 0) delete roomStats[room];
//       }
      
//       console.log(`📤 Socket ${socket.id} left printing room: ${room}`);
//       socket.emit("leave:printing:success", { room });
//     });

//     // Leave room
//     socket.on("leaveRoom", (room) => {
//       socket.leave(room);
//       if (roomStats[room]) roomStats[room]--;
//       console.log(`🚪 Socket ${socket.id} left room: ${room}`);
//       socket.emit("roomLeft", { room, success: true });
//     });

//     // Get stats
//     socket.on("getRoomStats", () => {
//       socket.emit("roomStats", {
//         stats: roomStats,
//         totalConnections: io.engine.clientsCount,
//       });
//     });

//     // Ping/Pong
//     socket.on("ping", () => {
//       socket.emit("pong", { timestamp: Date.now() });
//     });

//     // Disconnect
//     socket.on("disconnect", (reason) => {
//       console.log(`❌ Client disconnected: ${socket.id} (${reason})`);
      
//       const rooms = Array.from(socket.rooms);
//       rooms.forEach((room) => {
//         if (roomStats[room]) {
//           roomStats[room]--;
//           if (roomStats[room] <= 0) delete roomStats[room];
//         }
//       });
//     });

//     // Error handler
//     socket.on("error", (err) => {
//       console.error(`❌ Socket error [${socket.id}]:`, err);
//     });
//   });

//   // Server error
//   io.on("error", (err) => {
//     console.error("❌ Socket.IO server error:", err);
//   });

//   return io;
// }








































































// export default function socketHandler(io) {
//   const roomStats = {};

//   io.on("connection", (socket) => {
//     console.log(`✅ Client connected: ${socket.id}`);

//     // Join multiple rooms
//     socket.on("joinRooms", (rooms) => {
//       if (!Array.isArray(rooms)) {
//         socket.emit("error", { message: "Rooms must be an array" });
//         return;
//       }

//       rooms.forEach((room) => {
//         socket.join(room);
//         if (!roomStats[room]) roomStats[room] = 0;
//         roomStats[room]++;
//       });

//       console.log(`🔐 Socket ${socket.id} joined ${rooms.length} rooms:`, rooms);
//       socket.emit("roomsJoined", { rooms, success: true });
//     });

//     // Join single room
//     socket.on("joinRoom", (room) => {
//       if (!room || typeof room !== 'string') {
//         socket.emit("error", { message: "Invalid room name" });
//         return;
//       }

//       socket.join(room);
//       if (!roomStats[room]) roomStats[room] = 0;
//       roomStats[room]++;

//       console.log(`🔐 Socket ${socket.id} joined room: ${room}`);
//       socket.emit("roomJoined", { room, success: true });
//     });

//     // Leave room
//     socket.on("leaveRoom", (room) => {
//       socket.leave(room);
//       if (roomStats[room]) roomStats[room]--;
//       console.log(`🚪 Socket ${socket.id} left room: ${room}`);
//       socket.emit("roomLeft", { room, success: true });
//     });

//     // Get stats
//     socket.on("getRoomStats", () => {
//       socket.emit("roomStats", {
//         stats: roomStats,
//         totalConnections: io.engine.clientsCount,
//       });
//     });

//     // Ping/Pong
//     socket.on("ping", () => {
//       socket.emit("pong", { timestamp: Date.now() });
//     });

//     // Disconnect
//     socket.on("disconnect", (reason) => {
//       console.log(`❌ Client disconnected: ${socket.id} (${reason})`);
      
//       const rooms = Array.from(socket.rooms);
//       rooms.forEach((room) => {
//         if (roomStats[room]) {
//           roomStats[room]--;
//           if (roomStats[room] <= 0) delete roomStats[room];
//         }
//       });
//     });

//     // Error handler
//     socket.on("error", (err) => {
//       console.error(`❌ Socket error [${socket.id}]:`, err);
//     });
//   });

//   // Server error
//   io.on("error", (err) => {
//     console.error("❌ Socket.IO server error:", err);
//   });

//   return io;
// }