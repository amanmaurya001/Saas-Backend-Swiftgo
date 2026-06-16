import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

export const verifyEmployee = (req, res, next) => {
  try {
    const token = req.cookies.branchEmployeeToken; // ✅ Cookie se read

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: No token provided",
      });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized: Invalid token",
        });
      }

      // ✅ Token ka data request me daal diya
      req.staff = {
        staffId: decoded.staffId,
        branchId: decoded.branchId,
        role: decoded.role,
      };

      next(); // continue request
    });
  } catch (error) {
    console.error("Token verify error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
