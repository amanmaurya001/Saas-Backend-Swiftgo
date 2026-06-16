// verifyEmplyeeToken.js
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-bussiness.js";
dotenv.config();

export const verifyEmployee = (req, res, next) => {
  try {
    const token = req.cookies.branchEmployeeToken;

    if (!token) {
      log.security('Employee token missing', { ip: req.ip, path: req.path });
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No token provided",
      });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        log.security('Invalid employee token', { 
          ip: req.ip, 
          path: req.path,
          error: err.message 
        });
        return res.status(401).json({
          success: false,
          message: "Unauthorized: Invalid token",
        });
      }

      req.staff = {
        staffId: decoded.staffId,
        branchId: decoded.branchId,
        role: decoded.role,
      };

      log.staff.login(decoded.staffId, decoded.role, { 
        branchId: decoded.branchId,
        ip: req.ip 
      });

      next();
    });
  } catch (error) {
    log.error('Employee token verification failed', { 
      error: error.message,
      stack: error.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};