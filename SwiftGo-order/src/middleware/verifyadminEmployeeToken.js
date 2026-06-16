import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-order.js";
dotenv.config();

export const verifyAdminEmployeeToken = (req, res, next) => {
  try {
    const adminToken = req.cookies.tokenmain;
    const employeeToken = req.cookies.branchEmployeeToken;

    const tokenCount = [adminToken, employeeToken].filter(Boolean).length;

    if (tokenCount === 0) {
      log.security("No token provided", { event: "AUTH_NO_TOKEN" });
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No token provided",
      });
    }

    if (tokenCount > 1) {
      log.security("Multiple tokens detected", { event: "AUTH_MULTIPLE_TOKENS" });
      return res.status(400).json({
        success: false,
        message: "Error: Multiple tokens detected",
      });
    }

    const tokenToVerify = adminToken || employeeToken;

    jwt.verify(tokenToVerify, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        log.security("Token verification failed", { 
          event: "AUTH_INVALID_TOKEN", 
          error: err.message 
        });
        return res.status(401).json({
          success: false,
          message: "Unauthorized: Invalid token",
        });
      }

      if (adminToken) {
        req.admin = {
          customer_id: decoded.customer_id,
          name: decoded.name,
          business_type: decoded.business_type,
        };
        log.debug("Admin authenticated", { 
          event: "AUTH_ADMIN_SUCCESS", 
          customer_id: decoded.customer_id 
        });
      } else {
        req.staff = {
          staffId: decoded.staffId,
          branchId: decoded.branchId,
          role: decoded.role,
        };
        log.debug("Employee authenticated", { 
          event: "AUTH_EMPLOYEE_SUCCESS", 
          staffId: decoded.staffId 
        });
      }

      next();
    });
  } catch (error) {
    log.error("Token verification error", {
      event: "AUTH_ERROR",
      error: error.message,
      stack: error.stack
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};
// import dotenv from "dotenv";
//  import jwt from "jsonwebtoken";
// dotenv.config();

// export const verifyAdminEmployeeToken = (req, res, next) => {
//   try {
//     console.debug("[DEBUG] verifyAdminEmployeeToken called");

//     const adminToken = req.cookies.tokenmain;
//     const employeeToken = req.cookies.branchEmployeeToken;

//     console.debug("[DEBUG] Tokens received", {
//       hasAdminToken: !!adminToken,
//       hasEmployeeToken: !!employeeToken,
//     });

//     const tokenCount = [adminToken, employeeToken].filter(Boolean).length;

//     console.debug("[DEBUG] Token count", { tokenCount });

//     if (tokenCount === 0) {
//       console.debug("[DEBUG] No token provided");
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized: No token provided",
//       });
//     }

//     if (tokenCount > 1) {
//       console.debug("[DEBUG] Multiple tokens detected");
//       return res.status(400).json({
//         success: false,
//         message: "Error: Multiple tokens detected",
//       });
//     }

//     const tokenToVerify = adminToken || employeeToken;

//     console.debug("[DEBUG] Verifying token");

//     jwt.verify(tokenToVerify, process.env.JWT_SECRET, (err, decoded) => {
//       if (err) {
//         console.debug("[DEBUG] Token verification failed", {
//           error: err.message,
//         });

//         return res.status(401).json({
//           success: false,
//           message: "Unauthorized: Invalid token",
//         });
//       }

//       console.debug("[DEBUG] Token verified successfully", {
//         decoded,
//       });

//       if (adminToken) {
//         console.debug("[DEBUG] Admin token detected");

//         req.admin = {
//           customer_id: decoded.customer_id,
//           name: decoded.name,
//           business_type: decoded.business_type,
//         };

//         console.debug("[DEBUG] Admin attached to request", req.admin);
//       } else {
//         console.debug("[DEBUG] Employee token detected");

//         req.staff = {
//           staffId: decoded.staffId,
//           branchId: decoded.branchId,
//           role: decoded.role,
//         };

//         console.debug("[DEBUG] Staff attached to request", req.staff);
//       }

//       console.debug("[DEBUG] Moving to next middleware");
//       next();
//     });
//   } catch (error) {
//     console.debug("[DEBUG] Exception in verifyAdminEmployeeToken", {
//       error: error.message,
//       stack: error.stack,
//     });

//     console.error("Token verify error:", error);
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };
// import jwt from "jsonwebtoken";
// import dotenv from "dotenv";
// dotenv.config();

// export const verifyAdminEmployeeToken = (req, res, next) => {
//   try {
//     const adminToken = req.cookies.tokenmain;
//     const employeeToken = req.cookies.branchEmployeeToken;

//     const tokenCount = [adminToken, employeeToken].filter(Boolean).length;

//     if (tokenCount === 0) {
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized: No token provided",
//       });
//     }

//     if (tokenCount > 1) {
//       return res.status(400).json({
//         success: false,
//         message: "Error: Multiple tokens detected",
//       });
//     }

//     jwt.verify(
//       adminToken || employeeToken,
//       process.env.JWT_SECRET,
//       (err, decoded) => {
//         if (err) {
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
//         } else {
//           req.staff = {
//             staffId: decoded.staffId,
//             branchId: decoded.branchId,
//             role: decoded.role,
//           };
//         }

//         next();
//       }
//     );
//   } catch (error) {
//     console.error("Token verify error:", error);
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };import jwt from "jsonwebtoken";
