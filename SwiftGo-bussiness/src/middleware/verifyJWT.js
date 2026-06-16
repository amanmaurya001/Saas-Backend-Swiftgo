// verifyJWT.js
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-bussiness.js";
dotenv.config();

export const verifyAdminJWT = (req, res, next) => {
  try {
    const token = req.cookies.tokenmain;
    
    if (!token) {
      log.security('Admin token missing', { ip: req.ip, path: req.path });
      return res.status(401).json({ error: "No token found. Please login." });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    req.admin = {
      customer_id: decoded.customer_id,
      name: decoded.name,
      business_type: decoded.business_type
    };

    log.info('Admin authenticated', { 
      customerId: decoded.customer_id,
      businessType: decoded.business_type,
      ip: req.ip 
    });

    next();
  } catch (err) {
    log.security('Invalid admin JWT', { 
      ip: req.ip,
      path: req.path,
      error: err.message 
    });
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};