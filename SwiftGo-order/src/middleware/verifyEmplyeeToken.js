import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-order.js";
dotenv.config();

export const verifyEmployee = (req, res, next) => {
  try {
    const token = req.cookies.branchEmployeeToken;

    if (!token) {
      log.security("No employee token provided", { event: "EMPLOYEE_NO_TOKEN" });
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No token provided",
      });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        log.security("Employee token invalid", { 
          event: "EMPLOYEE_INVALID_TOKEN", 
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

      log.debug("Employee verified", { 
        event: "EMPLOYEE_VERIFIED", 
        staffId: decoded.staffId 
      });

      next();
    });
  } catch (error) {
    log.error("Employee token verification error", {
      event: "EMPLOYEE_AUTH_ERROR",
      error: error.message,
      stack: error.stack
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};
// import jwt from "jsonwebtoken";
// import dotenv from "dotenv";
// dotenv.config();

// export const verifyEmployee = (req, res, next) => {
//   try {
//     const token = req.cookies.branchEmployeeToken; // ✅ Cookie se read

//     if (!token) {
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized: No token provided",
//       });
//     }

//     jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
//       if (err) {
//         return res.status(401).json({
//           success: false,
//           message: "Unauthorized: Invalid token",
//         });
//       }

//       // ✅ Token ka data request me daal diya
//       req.staff = {
//         staffId: decoded.staffId,
//         branchId: decoded.branchId,
//         role: decoded.role,
//       };

//       next(); // continue request
//     });
//   } catch (error) {
//     console.error("Token verify error:", error);
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };
