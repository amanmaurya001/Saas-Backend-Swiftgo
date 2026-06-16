import dotenv from "dotenv";
import app from "./app.js";
import pool from "./data-source.js";
import connectMongo from "./mong-source.js"; // ✅ MongoDB connection import

dotenv.config();

const port = process.env.AUTH_PORT || 4009;

(async () => {
  try {
    // ✅ 1️⃣ PostgreSQL check
    await pool.query("SELECT NOW()");
    console.log("✅ anylysis DB (PostgreSQL) connected");

    // ✅ 2️⃣ MongoDB connect
    await connectMongo();

    // ✅ 3️⃣ Server start
    app.listen(port, () => {
      console.log(`🚀 anylysis service started at http://localhost:${port}`);
    });
  } catch (err) {
    console.error("❌ Startup error:", err.message);
    process.exit(1);
  }
})();
