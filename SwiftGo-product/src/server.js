import dotenv from "dotenv";
import app from "./app.js";  // ✅ Import configured app
import pool from "./data-source.js";

dotenv.config();

const port = process.env.PRODUCT_PORT ;

// PostgreSQL check and start server
(async () => {
  try {
    await pool.query("SELECT NOW()");
    console.log("✅ product DB connected");

    app.listen(port, () => {
      console.log(`🚀 product service started at http://localhost:${port}`);
    });
  } catch (err) {
    console.error("❌ product DB error:", err.message);
    process.exit(1);
  }
})();