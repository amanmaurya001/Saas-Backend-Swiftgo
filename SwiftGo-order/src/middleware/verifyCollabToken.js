import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-order.js";
dotenv.config();
export const verifyCollabToken = (req, res, next) => {
  try {
    const adminToken = req.cookies.tokenmain;
    const employeeToken = req.cookies.branchEmployeeToken;
    const guestToken = req.cookies.guestCartToken;

    const tokenCount = [adminToken, employeeToken, guestToken].filter(Boolean).length;

    if (tokenCount === 0) {
      log.security("No token provided", { event: "COLLAB_NO_TOKEN" });
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No token provided",
      });
    }

    // ✅ PRIORITY: Guest > Employee > Admin
    let tokenToVerify;
    let tokenType;

    if (guestToken) {
      tokenToVerify = guestToken;
      tokenType = 'guest';
    } else if (employeeToken) {
      tokenToVerify = employeeToken;
      tokenType = 'employee';
    } else if (adminToken) {
      tokenToVerify = adminToken;
      tokenType = 'admin';
    }

    // ✅ Log warning if multiple tokens (for monitoring)
    if (tokenCount > 1) {
      log.warn("Multiple tokens detected - using priority", { 
        event: "COLLAB_MULTIPLE_TOKENS_PRIORITY",
        tokenUsed: tokenType,
        tokenCount: tokenCount
      });
    }

    jwt.verify(tokenToVerify, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        log.security("Token verification failed", { 
          event: "COLLAB_INVALID_TOKEN", 
          error: err.message 
        });
        return res.status(401).json({
          success: false,
          message: "Unauthorized: Invalid token",
        });
      }

      if (tokenType === 'admin') {
        req.admin = {
          customer_id: decoded.customer_id,
          name: decoded.name,
          business_type: decoded.business_type,
        };
        log.debug("Admin authenticated", { 
          event: "COLLAB_ADMIN_SUCCESS", 
          customer_id: decoded.customer_id 
        });
      } else if (tokenType === 'employee') {
        req.staff = {
          staffId: decoded.staffId,
          branchId: decoded.branchId,
          role: decoded.role,
        };
        log.debug("Employee authenticated", { 
          event: "COLLAB_EMPLOYEE_SUCCESS", 
          staffId: decoded.staffId 
        });
      } else {
        req.guest = {
          guestId: decoded.guestId,
        };
        log.debug("Guest authenticated", { 
          event: "COLLAB_GUEST_SUCCESS", 
          guestId: decoded.guestId 
        });
      }

      next();
    });
  } catch (error) {
    log.error("Collab token verification error", {
      event: "COLLAB_AUTH_ERROR",
      error: error.message,
      stack: error.stack
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};
// export const verifyCollabToken = (req, res, next) => {
//   try {
//     const adminToken = req.cookies.tokenmain;
//     const employeeToken = req.cookies.branchEmployeeToken;
//     const guestToken = req.cookies.guestCartToken;

//     const tokenCount = [adminToken, employeeToken, guestToken].filter(Boolean).length;

//     if (tokenCount === 0) {
//       log.security("No token provided", { event: "COLLAB_NO_TOKEN" });
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized: No token provided",
//       });
//     }

//     if (tokenCount > 1) {
//       log.security("Multiple tokens detected", { event: "COLLAB_MULTIPLE_TOKENS" });
//       return res.status(400).json({
//         success: false,
//         message: "Error: Multiple tokens detected",
//       });
//     }

//     jwt.verify(
//       adminToken || employeeToken || guestToken,
//       process.env.JWT_SECRET,
//       (err, decoded) => {
//         if (err) {
//           log.security("Token verification failed", { 
//             event: "COLLAB_INVALID_TOKEN", 
//             error: err.message 
//           });
//           return res.status(401).json({
//             success: false,
//             message: "Unauthorized: Invalid token",
//           });
//         }

//         if (adminToken) {
//           req.admin = {
//             customer_id: decoded.customer_id,
//             name: decoded.name,
//             business_type: decoded.business_type,
//           };
//           log.debug("Admin authenticated", { 
//             event: "COLLAB_ADMIN_SUCCESS", 
//             customer_id: decoded.customer_id 
//           });
//         } else if (employeeToken) {
//           req.staff = {
//             staffId: decoded.staffId,
//             branchId: decoded.branchId,
//             role: decoded.role,
//           };
//           log.debug("Employee authenticated", { 
//             event: "COLLAB_EMPLOYEE_SUCCESS", 
//             staffId: decoded.staffId 
//           });
//         } else {
//           req.guest = {
//             guestId: decoded.guestId,
//           };
//           log.debug("Guest authenticated", { 
//             event: "COLLAB_GUEST_SUCCESS", 
//             guestId: decoded.guestId 
//           });
//         }

//         next();
//       }
//     );
//   } catch (error) {
//     log.error("Collab token verification error", {
//       event: "COLLAB_AUTH_ERROR",
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };
