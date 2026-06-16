import dotenv from "dotenv";
import app from "./app.js";  // ✅ Import configured app
import pool from "./data-source.js";

dotenv.config();

const port = process.env.AUTH_PORT || 4000;

// PostgreSQL check and start server
(async () => {
  try {
    await pool.query("SELECT NOW()");
    console.log("✅ Auth DB connected");

    app.listen(port, () => {
      console.log(`🚀 Auth service started at http://localhost:${port}`);
    });
  } catch (err) {
    console.error("❌ Auth DB error:", err.message);
    process.exit(1);
  }
})();