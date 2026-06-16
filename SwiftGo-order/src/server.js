import dotenv from "dotenv";
import app from "./app.js";
import pool from "./data-source.js";
import connectMongo from "./mong-source.js";

dotenv.config();

const port = process.env.ORDER_PORT || 4004;

// ========== STARTUP SEQUENCE ==========
(async () => {
  try {
    console.log('🔄 Starting order service...\n');

    // ========== 1. PostgreSQL Connection ==========
    console.log('📊 Connecting to PostgreSQL...');
    await pool.query("SELECT NOW()");
    console.log("✅ Order DB (PostgreSQL) connected\n");

    // ========== 2. MongoDB Connection ==========
    console.log('📊 Connecting to MongoDB...');
    await connectMongo();
    console.log("✅ Order DB (MongoDB) connected\n");

    // ========== 3. Server Start ==========
    app.listen(port, () => {
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.log(`🚀 Order service started successfully`);
      console.log(`📍 Server running at http://localhost:${port}`);
      console.log(`🏥 Health check: http://localhost:${port}/health`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    });

  } catch (err) {
    console.error('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.error("❌ STARTUP ERROR:");
    console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.error('Error:', err.message);
    console.error('Stack:', err.stack);
    console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    process.exit(1);
  }
})();

// ========== GRACEFUL SHUTDOWN HANDLERS ==========
const shutdown = async (signal) => {
  console.log(`\n⚠️ ${signal} received, shutting down gracefully...`);
  
  try {
    // Close PostgreSQL pool
    await pool.end();
    console.log('✅ PostgreSQL connection closed');
    
    // MongoDB closes automatically via mongoose
    console.log('✅ MongoDB connection closed');
    
    console.log('👋 Order service stopped\n');
    process.exit(0);
  } catch (err) {
    console.error('❌ Error during shutdown:', err.message);
    process.exit(1);
  }
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));




// import dotenv from "dotenv";
// import app from "./app.js";
// import pool from "./data-source.js";
// import connectMongo from "./mong-source.js"; // ✅ MongoDB connection import

// dotenv.config();

// const port = process.env.AUTH_PORT || 4004;

// (async () => {
//   try {
//     // ✅ 1️⃣ PostgreSQL check
//     await pool.query("SELECT NOW()");
//     console.log("✅ order DB (PostgreSQL) connected");

//     // ✅ 2️⃣ MongoDB connect
//     await connectMongo();

//     // ✅ 3️⃣ Server start
//     app.listen(port, () => {
//       console.log(`🚀 order service started at http://localhost:${port}`);
//     });
//   } catch (err) {
//     console.error("❌ Startup error:", err.message);
//     process.exit(1);
//   }
// })();
