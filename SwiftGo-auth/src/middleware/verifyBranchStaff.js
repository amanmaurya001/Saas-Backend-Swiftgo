import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

export const verifyBranchStaff = (req, res, next) => {
  try {
    const token = req.cookies.branchEmployeeToken;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No token provided",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    req.staff = {
      staffId: decoded.staffId,
      branchId: decoded.branchId,
      role: decoded.role,
    };

    next();

  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Invalid or expired token",
      });
    }

    console.error("Token verify error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};