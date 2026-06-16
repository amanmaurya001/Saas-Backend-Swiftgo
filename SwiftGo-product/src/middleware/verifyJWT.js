import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utilities/winston-log-product.js";
dotenv.config();

export const verifyAdminJWT = (req, res, next) => {
  try {
    const token = req.cookies.tokenmain;
    if (!token) {
      log.security('JWT token missing', { ip: req.ip, path: req.path });
      return res.status(401).json({ error: "No token found. Please login." });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // JWT me business_type add karke attach karte hain
    req.admin = {
      customer_id: decoded.customer_id,
      name: decoded.name,
      business_type: decoded.business_type // ✅ add this
    };

    log.debug('JWT verified successfully', { 
      customerId: decoded.customer_id,
      path: req.path 
    });

    next();
  } catch (err) {
    log.security('JWT verification failed', { 
      ip: req.ip,
      path: req.path,
      error: err.message 
    });
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};