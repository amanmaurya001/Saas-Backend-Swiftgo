import dotenv from "dotenv";
import app from "./app.js";
import pool from "./data-source.js";
import mongoose from "mongoose";

dotenv.config();

const port = process.env.BUSSINESS_PORT;

(async () => {
  try {
    // PostgreSQL
    await pool.query("SELECT NOW()");
    console.log("✅ Business PostgreSQL connected");

    // MongoDB
    await mongoose.connect(process.env.MONGO_URI);
    console.log("✅ Business MongoDB connected");

    app.listen(port, () => {
      console.log(`🚀 Business service started at http://localhost:${port}`);
    });
  } catch (err) {
    console.error("❌ Startup error:", err.message);
    process.exit(1);
  }
})();


// import dotenv from "dotenv";
// import app from "./app.js";
// import pool from "./data-source.js";
// // ✅ MongoDB connection import

// dotenv.config();

// const port = process.env.BUSSINESS_PORT;

// (async () => {
//   try {
//     // ✅ 1️⃣ PostgreSQL check
//     await pool.query("SELECT NOW()");
//     console.log("✅ bussiness  psotgree DB connected");



//     // ✅ 3️⃣ Server start
//     app.listen(port, () => {
//       console.log(`🚀 bussiness  service started at http://localhost:${port}`);
//     });
//   } catch (err) {
//     console.error("❌ Startup error:", err.message);
//     process.exit(1);
//   }
// })();
// import dotenv from "dotenv";
// import app from "./app.js";  // ✅ Import configured app
// import pool from "./data-source.js";

// dotenv.config();

// const port = process.env.AUTH_PORT || 4002;

// // PostgreSQL check and start server
// (async () => {
//   try {
//     await pool.query("SELECT NOW()");
//     console.log("✅ bussiness DB connected");

//     app.listen(port, () => {
//       console.log(`🚀 bussiness service started at http://localhost:${port}`);
//     });
//   } catch (err) {
//     console.error("❌ bussiness DB error:", err.message);
//     process.exit(1);
//   }
// })();