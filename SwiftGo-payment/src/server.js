import dotenv from "dotenv";
dotenv.config(); // ⬅️ PEHLE CONFIG KARO

// 🔍 TEMPORARY DEBUG CHECK (baad me hata dena)


// Ab imports
import app from "./app.js";
import connectMongo from "./mong-source.js";

const port = process.env.PAYMENT_PORT ;

(async () => {
  try {
    // ❌ PostgreSQL removed

    await connectMongo();
    console.log("✅ MongoDB connected (payment)");

    app.listen(port, () => {
      console.log(`🚀 payment service started at http://localhost:${port}`);
    });
  } catch (err) {
    console.error("❌ Startup error:", err.message);
    process.exit(1);
  }
})();
