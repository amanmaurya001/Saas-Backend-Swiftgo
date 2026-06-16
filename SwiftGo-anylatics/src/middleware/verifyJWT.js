import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

export const verifyAdminJWT = (req, res, next) => {
  try {
    const token = req.cookies.tokenmain;
    if (!token) {
      return res.status(401).json({ error: "No token found. Please login." });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // JWT me business_type add karke attach karte hain
    req.admin = {
      customer_id: decoded.customer_id,
      name: decoded.name,
      business_type: decoded.business_type // ✅ add this
    };

    next();
  } catch (err) {
    console.error("JWT verification error:", err);
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};
