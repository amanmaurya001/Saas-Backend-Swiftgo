import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-order.js";
dotenv.config();

export const verifyUser = (req, res, next) => {
  try {
    const internalCall = req.headers["x-internal-call"];

    if (internalCall === "guest-pickup" || internalCall === "guest-table") {
      log.debug("Internal guest call authenticated", { 
        event: "AUTH_INTERNAL_CALL", 
        callType: internalCall 
      });

      // ✅ UNWRAP NESTED PAYLOAD
      console.log("🔍 UNWRAPPER HIT - Before:", JSON.stringify(req.body, null, 2));
      
      if (req.body?.body && req.body?.user) {
        req.user = req.body.user;
        req.body = req.body.body;
        console.log("✅ UNWRAPPED - After:", JSON.stringify(req.body, null, 2));
      } else {
        console.log("⏭️ SKIPPED - No nested structure");
        
        if (req.body?.user) {
          req.user = req.body.user;
        } else {
          log.warn("Internal call missing user payload", { 
            event: "AUTH_INTERNAL_NO_USER", 
            callType: internalCall 
          });
        }
      }

      return next();
    }

    const adminToken = req.cookies?.tokenmain;
    const employeeToken = req.cookies?.branchEmployeeToken;
    // const guestCartToken = req.cookies?.guestCartToken;

    // CASE 1: ADMIN
    if (adminToken) {
      try {
        const decoded = jwt.verify(adminToken, process.env.JWT_SECRET);
        req.user = {
          userType: "admin",
          userId: decoded.customer_id,
          name: decoded.name,
          business_type: decoded.business_type,
        };
        log.debug("Admin user authenticated", { 
          event: "AUTH_ADMIN", 
          userId: decoded.customer_id 
        });
        return next();
      } catch (err) {
        log.security("Admin token invalid", { 
          event: "AUTH_ADMIN_INVALID", 
          error: err.message 
        });
        return res.status(401).json({
          success: false,
          message: "Invalid admin token",
        });
      }
    }

    // CASE 2: EMPLOYEE
    if (employeeToken) {
      try {
        const decoded = jwt.verify(employeeToken, process.env.JWT_SECRET);
        req.user = {
          userType: "employee",
          userId: decoded.staffId,
          staffId: decoded.staffId,
          role: decoded.role,
        };
        log.debug("Employee user authenticated", { 
          event: "AUTH_EMPLOYEE", 
          staffId: decoded.staffId 
        });
        return next();
      } catch (err) {
        log.security("Employee token invalid", { 
          event: "AUTH_EMPLOYEE_INVALID", 
          error: err.message 
        });
        return res.status(401).json({
          success: false,
          message: "Invalid employee token",
        });
      }
    }

    // // CASE 3: GUEST CART USER
    // if (guestCartToken) {
    //   try {
    //     const decoded = jwt.verify(guestCartToken, process.env.JWT_SECRET);
    //     req.user = {
    //       userType: "guest",
    //       guestId: decoded.guestId,
    //     };
    //     log.debug("Guest user authenticated", { 
    //       event: "AUTH_GUEST", 
    //       guestId: decoded.guestId 
    //     });
    //     return next();
    //   } catch (err) {
    //     log.security("Guest token invalid", { 
    //       event: "AUTH_GUEST_INVALID", 
    //       error: err.message 
    //     });
    //     return res.status(401).json({
    //       success: false,
    //       message: "Invalid guest cart token",
    //     });
    //   }
    // }

    // CASE 4: NO TOKEN
    log.security("No auth token found", { event: "AUTH_NO_TOKEN" });
    return res.status(401).json({
      success: false,
      message: "No auth token found",
    });

  } catch (error) {
    log.error("User verification fatal error", {
      event: "AUTH_FATAL_ERROR",
      error: error.message,
      stack: error.stack
    });
    return res.status(500).json({
      success: false,
      message: "Server error during authentication",
    });
  }
};
// import jwt from "jsonwebtoken";
// import dotenv from "dotenv";
// import { log } from "../utility/winston-log-order.js";
// dotenv.config();

// export const verifyUser = (req, res, next) => {
//   try {
//     const internalCall = req.headers["x-internal-call"];

//     if (internalCall === "guest-pickup" || internalCall === "guest-table") {
//       log.debug("Internal guest call authenticated", { 
//         event: "AUTH_INTERNAL_CALL", 
//         callType: internalCall 
//       });

//       if (req.body?.user) {
//         req.user = req.body.user;
//       } else {
//         log.warn("Internal call missing user payload", { 
//           event: "AUTH_INTERNAL_NO_USER", 
//           callType: internalCall 
//         });
//       }

//       return next();
//     }

//     const adminToken = req.cookies?.tokenmain;
//     const employeeToken = req.cookies?.branchEmployeeToken;
//     const guestCartToken = req.cookies?.guestCartToken;

//     // CASE 1: ADMIN
//     if (adminToken) {
//       try {
//         const decoded = jwt.verify(adminToken, process.env.JWT_SECRET);
//         req.user = {
//           userType: "admin",
//           userId: decoded.customer_id,
//           name: decoded.name,
//           business_type: decoded.business_type,
//         };
//         log.debug("Admin user authenticated", { 
//           event: "AUTH_ADMIN", 
//           userId: decoded.customer_id 
//         });
//         return next();
//       } catch (err) {
//         log.security("Admin token invalid", { 
//           event: "AUTH_ADMIN_INVALID", 
//           error: err.message 
//         });
//         return res.status(401).json({
//           success: false,
//           message: "Invalid admin token",
//         });
//       }
//     }

//     // CASE 2: EMPLOYEE
//     if (employeeToken) {
//       try {
//         const decoded = jwt.verify(employeeToken, process.env.JWT_SECRET);
//         req.user = {
//           userType: "employee",
//           userId: decoded.staffId,
//           staffId: decoded.staffId,
//           role: decoded.role,
//         };
//         log.debug("Employee user authenticated", { 
//           event: "AUTH_EMPLOYEE", 
//           staffId: decoded.staffId 
//         });
//         return next();
//       } catch (err) {
//         log.security("Employee token invalid", { 
//           event: "AUTH_EMPLOYEE_INVALID", 
//           error: err.message 
//         });
//         return res.status(401).json({
//           success: false,
//           message: "Invalid employee token",
//         });
//       }
//     }

//     // CASE 3: GUEST CART USER
//     if (guestCartToken) {
//       try {
//         const decoded = jwt.verify(guestCartToken, process.env.JWT_SECRET);
//         req.user = {
//           userType: "guest",
//           guestId: decoded.guestId,
//         };
//         log.debug("Guest user authenticated", { 
//           event: "AUTH_GUEST", 
//           guestId: decoded.guestId 
//         });
//         return next();
//       } catch (err) {
//         log.security("Guest token invalid", { 
//           event: "AUTH_GUEST_INVALID", 
//           error: err.message 
//         });
//         return res.status(401).json({
//           success: false,
//           message: "Invalid guest cart token",
//         });
//       }
//     }

//     // CASE 4: NO TOKEN
//     log.security("No auth token found", { event: "AUTH_NO_TOKEN" });
//     return res.status(401).json({
//       success: false,
//       message: "No auth token found",
//     });

//   } catch (error) {
//     log.error("User verification fatal error", {
//       event: "AUTH_FATAL_ERROR",
//       error: error.message,
//       stack: error.stack
//     });
//     return res.status(500).json({
//       success: false,
//       message: "Server error during authentication",
//     });
//   }
// };