import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-order.js";
dotenv.config();

export const verifyGuestCart = (req, res, next) => {
  try {

        console.log('🔍 Cookies:', req.cookies);  // ADD
    console.log('🔍 Headers:', req.headers);  // ADD
    const token = req.cookies.guestCartToken;

    if (!token) {
      log.security("No guest cart token", { event: "GUEST_NO_TOKEN" });
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No guest cart token",
      });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        log.security("Guest cart token invalid", { 
          event: "GUEST_INVALID_TOKEN", 
          error: err.message 
        });
        return res.status(401).json({
          success: false,
          message: "Unauthorized: Invalid guest cart token",
        });
      }

      req.guest = {
        guestId: decoded.guestId,
      };

      log.debug("Guest cart verified", { 
        event: "GUEST_VERIFIED", 
        guestId: decoded.guestId 
      });

      next();
    });
  } catch (error) {
    log.error("Guest cart token verification error", {
      event: "GUEST_AUTH_ERROR",
      error: error.message,
      stack: error.stack
    });
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
// import jwt from "jsonwebtoken";
// import dotenv from "dotenv";
// dotenv.config();

// export const verifyGuestCart = (req, res, next) => {
//   try {
//     const token = req.cookies.guestCartToken; // ✅ Cookie se read

//     if (!token) {
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized: No guest cart token",
//       });
//     }

//     jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
//       if (err) {
//         return res.status(401).json({
//           success: false,
//           message: "Unauthorized: Invalid guest cart token",
//         });
//       }

//       // ✅ Token se guestId inject kar diya
//       req.guest = {
//         guestId: decoded.guestId,
//       };

//       next();
//     });
//   } catch (error) {
//     console.error("Guest cart token verify error:", error);
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };
