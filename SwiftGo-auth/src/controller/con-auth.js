import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import crypto from "crypto";
import dotenv from "dotenv";
import pool from "../data-source.js";
import { log } from "../utility/winston-log-auth.js";
dotenv.config();

export const loginAdmin = async (req, res) => {
  const { username, password } = req.body;

  try {
    if (!username || !password) {
      log.auth.loginFailed("missing credentials", {
        hasUsername: !!username,
        hasPassword: !!password,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "Required credentials missing" });
    }

    const result = await pool.query(
      "SELECT * FROM users WHERE username = $1",
      [username]
    );

    if (result.rows.length === 0) {
      log.auth.loginFailed("user not found", {
        username,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const admin = result.rows[0];

    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch) {
      log.auth.loginFailed("invalid password", {
        username,
        customerId: admin.customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign(
      { customer_id: admin.customer_id },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    const csrfToken = crypto.randomBytes(32).toString('hex');

    res.cookie("tokenmain", token, {
      httpOnly: true,
      secure: false, // Dev mode: false
      sameSite: "strict",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.cookie("_csrf", csrfToken, {
      httpOnly: false,
      secure: false, // Dev mode: false
      sameSite: "strict",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    const defaultBranchRes = await pool.query(
      "SELECT branch_id FROM user_defaults WHERE customer_id = $1",
      [admin.customer_id]
    );

    let branch_id = null;
    let branch_name = null;

    if (defaultBranchRes.rows.length > 0) {
      branch_id = defaultBranchRes.rows[0].branch_id;

      await pool.query(
        "UPDATE users SET current_branch_id = $1 WHERE customer_id = $2",
        [branch_id, admin.customer_id]
      );
    }

    const currentBranchRes = await pool.query(
      "SELECT current_branch_id FROM users WHERE customer_id = $1",
      [admin.customer_id]
    );

    const currentBranchId =
      currentBranchRes.rows[0]?.current_branch_id || branch_id;

    if (currentBranchId) {
      const branchNameRes = await pool.query(
        "SELECT branch_name FROM branches WHERE branch_id = $1",
        [currentBranchId]
      );

      if (branchNameRes.rows.length > 0) {
        branch_name = branchNameRes.rows[0].branch_name;
      }
    }

    log.auth.loginSuccess( {
      customerId: admin.customer_id,
      username: admin.username,
      businessType: admin.business_type,
      branchId: currentBranchId,
      branchName: branch_name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    return res.status(200).json({
      message: "Login successful",
      csrfToken: csrfToken, // ✅ Send to frontend for localStorage
      admin: {
        user_name: admin.name,
        business_type: admin.business_type,
        branch_id: currentBranchId,
        branch_name,
        subscription_level: null,
      },
    });
  } catch (err) {
    log.error("Admin login error - internal server error", {
      username,
      errorMessage: err.message,
      errorStack: err.stack,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    return res.status(500).json({ error: "Unable to process login request" });
  }
};

export const logoutAdmin = async (req, res) => {
  try {
    const customerId = req.admin?.customer_id;

    res.clearCookie("tokenmain", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });

    log.auth.logout( {
      customerId,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({ message: "Logout successful" });
  } catch (err) {
    log.error("Admin logout error", {
      customerId: req.admin?.customer_id,
      errorMessage: err.message,
      errorStack: err.stack,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    res.status(500).json({ error: "Logout failed" });
  }
};

export const changePassword = async (req, res) => {
  const { customer_id } = req.admin;
  const { currentPassword, newPassword, confirmNewPassword } = req.body;

  try {
    if (!currentPassword || !newPassword || !confirmNewPassword) {
      log.auth.passwordChangeFailed("missing fields", {
        customerId: customer_id,
        hasCurrentPassword: !!currentPassword,
        hasNewPassword: !!newPassword,
        hasConfirmPassword: !!confirmNewPassword,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "Required fields missing" });
    }

    if (newPassword !== confirmNewPassword) {
      log.auth.passwordChangeFailed("password mismatch", {
        customerId: customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "Password confirmation does not match" });
    }

    const userResult = await pool.query(
      "SELECT password FROM users WHERE customer_id = $1",
      [customer_id]
    );

    if (userResult.rowCount === 0) {
      log.error("Password change failed - user not found", {
        customerId: customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ error: "Account not found" });
    }

    const isMatch = await bcrypt.compare(
      currentPassword,
      userResult.rows[0].password
    );

    if (!isMatch) {
      log.auth.passwordChangeFailed("invalid current password", {
        customerId: customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ error: "Invalid current password" });
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);

    await pool.query(
      "UPDATE users SET password = $1 WHERE customer_id = $2",
      [hashedNewPassword, customer_id]
    );

    log.auth.passwordChanged( {
      customerId: customer_id,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({ message: "Password updated successfully" });
  } catch (err) {
    log.error("Password change error - internal server error", {
      customerId: customer_id,
      errorMessage: err.message,
      errorStack: err.stack,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    res.status(500).json({ error: "Unable to change password" });
  }
};

export const updateReduxAdmin = async (req, res) => {
  try {
    const customer_id = req.admin?.customer_id;
    
    if (!customer_id) {
      log.warn("Redux update failed - unauthorized request", {
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(401).json({ error: "Unauthorized request" });
    }

    const result = await pool.query(
      "SELECT * FROM users WHERE customer_id = $1",
      [customer_id]
    );

    if (result.rows.length === 0) {
      log.error("Redux update failed - admin not found", {
        customerId: customer_id,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ error: "Admin account not found" });
    }

    const admin = result.rows[0];
    const currentBranchId = admin.current_branch_id;
    let branch_name = null;

    if (currentBranchId) {
      const branchNameRes = await pool.query(
        "SELECT branch_name FROM branches WHERE branch_id = $1",
        [currentBranchId]
      );
      if (branchNameRes.rows.length > 0) {
        branch_name = branchNameRes.rows[0].branch_name;
      }
    }

    log.info("Redux update successful", {
      customerId: customer_id,
      branchId: currentBranchId,
      branchName: branch_name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      message: "Redux state synchronized",
      admin: {
        user_name: admin.name,
        business_type: admin.business_type,
        branch_id: currentBranchId,
        branch_name,
        subscription_level: null,
      },
    });
  } catch (err) {
    log.error("Redux update error - internal server error", {
      customerId: req.admin?.customer_id,
      errorMessage: err.message,
      errorStack: err.stack,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    res.status(500).json({ error: "Failed to refresh admin state" });
  }
};

export const staffLogin = async (req, res) => {
  const { username, password } = req.body;

  try {
    if (!username || !password) {
      log.auth.loginFailed("staff missing credentials", {
        hasUsername: !!username,
        hasPassword: !!password,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ success: false, message: "Credentials required" });
    }

    const staffResult = await pool.query(
      "SELECT * FROM branch_staff WHERE username = $1",
      [username]
    );

    if (staffResult.rows.length === 0) {
      log.auth.loginFailed("staff not found", {
        username,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(401).json({ success: false, message: "Invalid login credentials" });
    }

    const staff = staffResult.rows[0];

    if (!staff.password_hash) {
      log.error("Staff login failed - password hash missing", {
        staffId: staff.staff_id,
        username,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(500).json({ success: false, message: "Account configuration error" });
    }

    const isMatch = await bcrypt.compare(password, staff.password_hash);
    if (!isMatch) {
      log.auth.loginFailed("staff invalid password", {
        staffId: staff.staff_id,
        username,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(401).json({ success: false, message: "Invalid login credentials" });
    }

    const branchResult = await pool.query(
      "SELECT branch_name FROM branches WHERE branch_id = $1",
      [staff.branch_id]
    );

    const branchName = branchResult.rows[0]?.branch_name || "Unknown Branch";

    const token = jwt.sign(
      { staffId: staff.staff_id, branchId: staff.branch_id, role: staff.role },
      process.env.JWT_SECRET,
      { expiresIn: "12h" }
    );

    const csrfToken = crypto.randomBytes(32).toString('hex');

    res.cookie("branchEmployeeToken", token, {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      maxAge: 12 * 60 * 60 * 1000,
    });

    res.cookie("_csrf", csrfToken, {
      httpOnly: false,
      secure: false,
      sameSite: "strict",
      maxAge: 12 * 60 * 60 * 1000,
    });

    log.auth.loginSuccess( {
      staffId: staff.staff_id,
      staffName: staff.staff_name,
      branchId: staff.branch_id,
      branchName,
      role: staff.role,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    res.json({
      success: true,
      csrfToken: csrfToken, // ✅ Send to frontend for localStorage
      staff: {
        staffId: staff.staff_id,
        staffName: staff.staff_name,
        branchId: staff.branch_id,
        branchName,
        role: staff.role,
      },
    });
  } catch (err) {
    log.error("Staff login error - internal server error", {
      username,
      errorMessage: err.message,
      errorStack: err.stack,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    res.status(500).json({ success: false, message: "Login failed" });
  }
};

export const updateReduxBranch = async (req, res) => {
  try {
    const token = req.cookies.branchEmployeeToken;
    
    if (!token) {
      log.warn("Staff redux update - no token", {
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const staffResult = await pool.query(
      "SELECT staff_id, staff_name, branch_id, role FROM branch_staff WHERE staff_id = $1",
      [decoded.staffId]
    );

    if (staffResult.rows.length === 0) {
      log.error("Staff redux update - staff not found", {
        staffId: decoded.staffId,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ success: false, message: "Staff record not found" });
    }

    const staff = staffResult.rows[0];

    const branchResult = await pool.query(
      "SELECT branch_name FROM branches WHERE branch_id = $1",
      [staff.branch_id]
    );

    const branchName = branchResult.rows[0]?.branch_name || "Unknown Branch";

    log.info("Staff redux update successful", {
      staffId: staff.staff_id,
      branchId: staff.branch_id,
      branchName,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    res.json({
      success: true,
      staff: {
        staffId: staff.staff_id,
        staffName: staff.staff_name,
        branchId: staff.branch_id,
        branchName,
        role: staff.role,
      },
    });
  } catch (err) {
    log.error("Staff redux update - token verification failed", {
      errorMessage: err.message,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    res.status(401).json({ success: false, message: "Session expired or invalid" });
  }
};

export const staffLogout = async (req, res) => {
  try {
    const token = req.cookies.branchEmployeeToken;
    let staffId = null;

    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        staffId = decoded.staffId;
      } catch (tokenErr) {
        log.warn("Staff logout - invalid token", {
          errorMessage: tokenErr.message,
          ip: req.ip,
          timestamp: new Date().toISOString()
        });
      }
    }

    res.clearCookie("branchEmployeeToken", {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
    });

    res.clearCookie("_csrf", {
      httpOnly: false,
      secure: false,
      sameSite: "strict",
    });

    log.auth.logout( {
      staffId,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      message: "Staff logged out successfully",
    });
  } catch (err) {
    log.error("Staff logout error", {
      errorMessage: err.message,
      errorStack: err.stack,
      errorName: err.name,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });
    res.status(500).json({
      success: false,
      message: "Unable to logout",
    });
  }
};





// import jwt from "jsonwebtoken";
// import bcrypt from "bcrypt";
// import crypto from "crypto";
// import dotenv from "dotenv";
// import pool from "../data-source.js";
// import logger from "../utility/winston-log-auth.js";
// dotenv.config();

// // ===================================================================================================
// // ADMIN AUTHENTICATION
// // ===================================================================================================
// export const loginAdmin = async (req, res) => {
//   const { username, password } = req.body;

//   try {
//     if (!username || !password) {
//       logger.warn("Admin login validation failed - missing credentials", {
//         hasUsername: !!username,
//         hasPassword: !!password,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Required credentials missing" });
//     }

//     const result = await pool.query(
//       "SELECT * FROM users WHERE username = $1",
//       [username]
//     );

//     if (result.rows.length === 0) {
//       logger.warn("Admin login failed - user not found", {
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ error: "Invalid credentials" });
//     }

//     const admin = result.rows[0];

//     const isMatch = await bcrypt.compare(password, admin.password);
//     if (!isMatch) {
//       logger.warn("Admin login failed - invalid password", {
//         username,
//         customerId: admin.customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ error: "Invalid credentials" });
//     }

//     const token = jwt.sign(
//       { customer_id: admin.customer_id },
//       process.env.JWT_SECRET,
//       { expiresIn: "7d" }
//     );

//     // ✅ Generate CSRF token
//     const csrfToken = crypto.randomBytes(32).toString('hex');

//     // ✅ Set JWT cookie (httpOnly)
//     res.cookie("tokenmain", token, {
//       httpOnly: true,
//       secure: false, // Dev mode: false
//       sameSite: "strict",
//       maxAge: 7 * 24 * 60 * 60 * 1000,
//     });

//     // ✅ Set CSRF cookie (readable by frontend)
//     res.cookie("_csrf", csrfToken, {
//       httpOnly: false,
//       secure: false, // Dev mode: false
//       sameSite: "strict",
//       maxAge: 7 * 24 * 60 * 60 * 1000,
//     });

//     const defaultBranchRes = await pool.query(
//       "SELECT branch_id FROM user_defaults WHERE customer_id = $1",
//       [admin.customer_id]
//     );

//     let branch_id = null;
//     let branch_name = null;

//     if (defaultBranchRes.rows.length > 0) {
//       branch_id = defaultBranchRes.rows[0].branch_id;

//       await pool.query(
//         "UPDATE users SET current_branch_id = $1 WHERE customer_id = $2",
//         [branch_id, admin.customer_id]
//       );
//     }

//     const currentBranchRes = await pool.query(
//       "SELECT current_branch_id FROM users WHERE customer_id = $1",
//       [admin.customer_id]
//     );

//     const currentBranchId =
//       currentBranchRes.rows[0]?.current_branch_id || branch_id;

//     if (currentBranchId) {
//       const branchNameRes = await pool.query(
//         "SELECT branch_name FROM branches WHERE branch_id = $1",
//         [currentBranchId]
//       );

//       if (branchNameRes.rows.length > 0) {
//         branch_name = branchNameRes.rows[0].branch_name;
//       }
//     }

//     logger.info("Admin login successful", {
//       customerId: admin.customer_id,
//       username: admin.username,
//       businessType: admin.business_type,
//       branchId: currentBranchId,
//       branchName: branch_name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     return res.status(200).json({
//       message: "Login successful",
//       csrfToken: csrfToken, // ✅ Send to frontend for localStorage
//       admin: {
//         user_name: admin.name,
//         business_type: admin.business_type,
//         branch_id: currentBranchId,
//         branch_name,
//         subscription_level: null,
//       },
//     });
//   } catch (err) {
//     logger.error("Admin login error - internal server error", {
//       username,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     return res.status(500).json({ error: "Unable to process login request" });
//   }
// };


// // ===================================================================================================
// // ADMIN LOGOUT
// // ===================================================================================================
// export const logoutAdmin = async (req, res) => {
//   try {
//     const customerId = req.admin?.customer_id;

//     res.clearCookie("tokenmain", {
//       httpOnly: true,
//       secure: process.env.NODE_ENV === "production",
//       sameSite: "strict",
//     });

//     logger.info("Admin logout successful", {
//       customerId,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({ message: "Logout successful" });
//   } catch (err) {
//     logger.error("Admin logout error - failed to clear session", {
//       customerId: req.admin?.customer_id,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ error: "Logout failed" });
//   }
// };

// // ===================================================================================================
// // ADMIN CHANGE PASSWORD
// // ===================================================================================================
// export const changePassword = async (req, res) => {
//   const { customer_id } = req.admin;
//   const { currentPassword, newPassword, confirmNewPassword } = req.body;

//   try {
//     // Validation
//     if (!currentPassword || !newPassword || !confirmNewPassword) {
//       logger.warn("Password change validation failed - missing fields", {
//         customerId: customer_id,
//         hasCurrentPassword: !!currentPassword,
//         hasNewPassword: !!newPassword,
//         hasConfirmPassword: !!confirmNewPassword,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Required fields missing" });
//     }

//     if (newPassword !== confirmNewPassword) {
//       logger.warn("Password change validation failed - password mismatch", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Password confirmation does not match" });
//     }

//     // Fetch user
//     const userResult = await pool.query(
//       "SELECT password FROM users WHERE customer_id = $1",
//       [customer_id]
//     );

//     if (userResult.rowCount === 0) {
//       logger.error("Password change failed - user not found in database", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ error: "Account not found" });
//     }

//     // Verify current password
//     const isMatch = await bcrypt.compare(
//       currentPassword,
//       userResult.rows[0].password
//     );

//     if (!isMatch) {
//       logger.warn("Password change failed - invalid current password", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Invalid current password" });
//     }

//     // Hash and update new password
//     const hashedNewPassword = await bcrypt.hash(newPassword, 10);

//     await pool.query(
//       "UPDATE users SET password = $1 WHERE customer_id = $2",
//       [hashedNewPassword, customer_id]
//     );

//     logger.info("Password change successful", {
//       customerId: customer_id,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({ message: "Password updated successfully" });
//   } catch (err) {
//     logger.error("Password change error - internal server error", {
//       customerId: customer_id,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ error: "Unable to change password" });
//   }
// };

// // ===================================================================================================
// // ADMIN REDUX STATE UPDATE
// // ===================================================================================================
// export const updateReduxAdmin = async (req, res) => {
//   try {
//     const customer_id = req.admin?.customer_id;
    
//     if (!customer_id) {
//       logger.warn("Redux update failed - unauthorized request", {
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ error: "Unauthorized request" });
//     }

//     const result = await pool.query(
//       "SELECT * FROM users WHERE customer_id = $1",
//       [customer_id]
//     );

//     if (result.rows.length === 0) {
//       logger.error("Redux update failed - admin not found", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ error: "Admin account not found" });
//     }

//     const admin = result.rows[0];
//     const currentBranchId = admin.current_branch_id;
//     let branch_name = null;

//     if (currentBranchId) {
//       const branchNameRes = await pool.query(
//         "SELECT branch_name FROM branches WHERE branch_id = $1",
//         [currentBranchId]
//       );
//       if (branchNameRes.rows.length > 0) {
//         branch_name = branchNameRes.rows[0].branch_name;
//       }
//     }

//     logger.info("Redux update successful", {
//       customerId: customer_id,
//       branchId: currentBranchId,
//       branchName: branch_name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       message: "Redux state synchronized",
//       admin: {
//         user_name: admin.name,
//         business_type: admin.business_type,
//         branch_id: currentBranchId,
//         branch_name,
//         subscription_level: null,
//       },
//     });
//   } catch (err) {
//     logger.error("Redux update error - internal server error", {
//       customerId: req.admin?.customer_id,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ error: "Failed to refresh admin state" });
//   }
// };





































// // ===================================================================================================
// // STAFF AUTHENTICATION
// // ===================================================================================================
// export const staffLogin = async (req, res) => {
//   const { username, password } = req.body;

//   try {
//     // Input validation
//     if (!username || !password) {
//       logger.warn("Staff login validation failed - missing credentials", {
//         hasUsername: !!username,
//         hasPassword: !!password,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ success: false, message: "Credentials required" });
//     }

//     // Fetch staff
//     const staffResult = await pool.query(
//       "SELECT * FROM branch_staff WHERE username = $1",
//       [username]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("Staff login failed - user not found", {
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ success: false, message: "Invalid login credentials" });
//     }

//     const staff = staffResult.rows[0];

//     if (!staff.password_hash) {
//       logger.error("Staff login failed - password hash missing in database", {
//         staffId: staff.staff_id,
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(500).json({ success: false, message: "Account configuration error" });
//     }

//     // Verify password
//     const isMatch = await bcrypt.compare(password, staff.password_hash);
//     if (!isMatch) {
//       logger.warn("Staff login failed - invalid password", {
//         staffId: staff.staff_id,
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ success: false, message: "Invalid login credentials" });
//     }

//     // Fetch branch name
//     const branchResult = await pool.query(
//       "SELECT branch_name FROM branches WHERE branch_id = $1",
//       [staff.branch_id]
//     );

//     const branchName = branchResult.rows[0]?.branch_name || "Unknown Branch";

//     // Generate JWT
//     const token = jwt.sign(
//       { staffId: staff.staff_id, branchId: staff.branch_id, role: staff.role },
//       process.env.JWT_SECRET,
//       { expiresIn: "12h" }
//     );

//     // ✅ Generate CSRF token
//     const csrfToken = crypto.randomBytes(32).toString('hex');

//     // ✅ Set JWT cookie (httpOnly)
//     res.cookie("branchEmployeeToken", token, {
//       httpOnly: true,
//       secure: false,
//       sameSite: "strict",
//       maxAge: 12 * 60 * 60 * 1000,
//     });

//     // ✅ Set CSRF cookie (readable by frontend) - SAME NAME AS ADMIN
//     res.cookie("_csrf", csrfToken, {
//       httpOnly: false,
//       secure: false,
//       sameSite: "strict",
//       maxAge: 12 * 60 * 60 * 1000,
//     });

//     logger.info("Staff login successful", {
//       staffId: staff.staff_id,
//       staffName: staff.staff_name,
//       branchId: staff.branch_id,
//       branchName,
//       role: staff.role,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.json({
//       success: true,
//       csrfToken: csrfToken, // ✅ Send to frontend for localStorage
//       staff: {
//         staffId: staff.staff_id,
//         staffName: staff.staff_name,
//         branchId: staff.branch_id,
//         branchName,
//         role: staff.role,
//       },
//     });
//   } catch (err) {
//     logger.error("Staff login error - internal server error", {
//       username,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ success: false, message: "Login failed" });
//   }
// };

// // ===================================================================================================
// // STAFF REDUX STATE UPDATE
// // ===================================================================================================
// export const updateReduxBranch = async (req, res) => {
//   try {
//     const token = req.cookies.branchEmployeeToken;
    
//     if (!token) {
//       logger.warn("Staff redux update failed - no token provided", {
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ success: false, message: "Authentication required" });
//     }

//     const decoded = jwt.verify(token, process.env.JWT_SECRET);

//     const staffResult = await pool.query(
//       "SELECT staff_id, staff_name, branch_id, role FROM branch_staff WHERE staff_id = $1",
//       [decoded.staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.error("Staff redux update failed - staff not found", {
//         staffId: decoded.staffId,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ success: false, message: "Staff record not found" });
//     }

//     const staff = staffResult.rows[0];

//     const branchResult = await pool.query(
//       "SELECT branch_name FROM branches WHERE branch_id = $1",
//       [staff.branch_id]
//     );

//     const branchName = branchResult.rows[0]?.branch_name || "Unknown Branch";

//     logger.info("Staff redux update successful", {
//       staffId: staff.staff_id,
//       branchId: staff.branch_id,
//       branchName,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.json({
//       success: true,
//       staff: {
//         staffId: staff.staff_id,
//         staffName: staff.staff_name,
//         branchId: staff.branch_id,
//         branchName,
//         role: staff.role,
//       },
//     });
//   } catch (err) {
//     logger.error("Staff redux update error - token verification failed", {
//       errorMessage: err.message,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(401).json({ success: false, message: "Session expired or invalid" });
//   }
// };

// // ===================================================================================================
// // STAFF LOGOUT
// // ===================================================================================================
// export const staffLogout = async (req, res) => {
//   try {
//     const token = req.cookies.branchEmployeeToken;
//     let staffId = null;

//     if (token) {
//       try {
//         const decoded = jwt.verify(token, process.env.JWT_SECRET);
//         staffId = decoded.staffId;
//       } catch (tokenErr) {
//         logger.warn("Staff logout - invalid token during verification", {
//           errorMessage: tokenErr.message,
//           ip: req.ip,
//           timestamp: new Date().toISOString()
//         });
//       }
//     }

//     res.clearCookie("branchEmployeeToken", {
//       httpOnly: true,
//       secure: false,
//       sameSite: "strict",
//     });

//     // ✅ Clear CSRF cookie - SAME NAME AS ADMIN
//     res.clearCookie("_csrf", {
//       httpOnly: false,
//       secure: false,
//       sameSite: "strict",
//     });

//     logger.info("Staff logout successful", {
//       staffId,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       message: "Staff logged out successfully",
//     });
//   } catch (err) {
//     logger.error("Staff logout error - failed to clear session", {
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({
//       success: false,
//       message: "Unable to logout",
//     });
//   }
// };



















// import jwt from "jsonwebtoken";
// import bcrypt from "bcrypt";
// import crypto from "crypto";
// import dotenv from "dotenv";
// import pool from "../data-source.js";
// import logger from "../utility/winston-log-auth.js";
// dotenv.config();

// // ===================================================================================================
// // ADMIN AUTHENTICATION
// // ===================================================================================================
// export const loginAdmin = async (req, res) => {
//   const { username, password } = req.body;

//   try {
//     if (!username || !password) {
//       logger.warn("Admin login validation failed - missing credentials", {
//         hasUsername: !!username,
//         hasPassword: !!password,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Required credentials missing" });
//     }

//     const result = await pool.query(
//       "SELECT * FROM users WHERE username = $1",
//       [username]
//     );

//     if (result.rows.length === 0) {
//       logger.warn("Admin login failed - user not found", {
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ error: "Invalid credentials" });
//     }

//     const admin = result.rows[0];

//     const isMatch = await bcrypt.compare(password, admin.password);
//     if (!isMatch) {
//       logger.warn("Admin login failed - invalid password", {
//         username,
//         customerId: admin.customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ error: "Invalid credentials" });
//     }

//     const token = jwt.sign(
//       { customer_id: admin.customer_id },
//       process.env.JWT_SECRET,
//       { expiresIn: "7d" }
//     );

//     // ✅ Generate CSRF token
//     const csrfToken = crypto.randomBytes(32).toString('hex');

//     // ✅ Set JWT cookie (httpOnly)
//     res.cookie("tokenmain", token, {
//       httpOnly: true,
//       secure: false, // Dev mode: false
//       sameSite: "strict",
//       maxAge: 7 * 24 * 60 * 60 * 1000,
//     });

//     // ✅ Set CSRF cookie (readable by frontend)
//     res.cookie("_csrf", csrfToken, {
//       httpOnly: false,
//       secure: false, // Dev mode: false
//       sameSite: "strict",
//       maxAge: 7 * 24 * 60 * 60 * 1000,
//     });

//     const defaultBranchRes = await pool.query(
//       "SELECT branch_id FROM user_defaults WHERE customer_id = $1",
//       [admin.customer_id]
//     );

//     let branch_id = null;
//     let branch_name = null;

//     if (defaultBranchRes.rows.length > 0) {
//       branch_id = defaultBranchRes.rows[0].branch_id;

//       await pool.query(
//         "UPDATE users SET current_branch_id = $1 WHERE customer_id = $2",
//         [branch_id, admin.customer_id]
//       );
//     }

//     const currentBranchRes = await pool.query(
//       "SELECT current_branch_id FROM users WHERE customer_id = $1",
//       [admin.customer_id]
//     );

//     const currentBranchId =
//       currentBranchRes.rows[0]?.current_branch_id || branch_id;

//     if (currentBranchId) {
//       const branchNameRes = await pool.query(
//         "SELECT branch_name FROM branches WHERE branch_id = $1",
//         [currentBranchId]
//       );

//       if (branchNameRes.rows.length > 0) {
//         branch_name = branchNameRes.rows[0].branch_name;
//       }
//     }

//     logger.info("Admin login successful", {
//       customerId: admin.customer_id,
//       username: admin.username,
//       businessType: admin.business_type,
//       branchId: currentBranchId,
//       branchName: branch_name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     return res.status(200).json({
//       message: "Login successful",
//       csrfToken: csrfToken, // ✅ Send to frontend for localStorage
//       admin: {
//         user_name: admin.name,
//         business_type: admin.business_type,
//         branch_id: currentBranchId,
//         branch_name,
//         subscription_level: null,
//       },
//     });
//   } catch (err) {
//     logger.error("Admin login error - internal server error", {
//       username,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     return res.status(500).json({ error: "Unable to process login request" });
//   }
// };
// // ===================================================================================================
// // AUTHENTICATION CONTROLLER
// // ===================================================================================================
// // Handles authentication for admin and branch staff users
// // - Admin login/logout with JWT token management
// // - Staff login/logout with role-based access
// // - Password change functionality with validation
// // - Redux state synchronization endpoints
// // - Secure cookie-based session management
// // ===================================================================================================

// // import jwt from "jsonwebtoken";
// // import bcrypt from "bcrypt";
// // import dotenv from "dotenv";
// // import pool from "../data-source.js";
// // import logger from "../utility/winston-log-auth.js";
// // dotenv.config();

// // // ===================================================================================================
// // // ADMIN AUTHENTICATION
// // // ===================================================================================================
// // export const loginAdmin = async (req, res) => {
// //   const { username, password } = req.body;

// //   try {
// //     if (!username || !password) {
// //       logger.warn("Admin login validation failed - missing credentials", {
// //         hasUsername: !!username,
// //         hasPassword: !!password,
// //         ip: req.ip,
// //         timestamp: new Date().toISOString()
// //       });
// //       return res.status(400).json({ error: "Required credentials missing" });
// //     }

// //     const result = await pool.query(
// //       "SELECT * FROM users WHERE username = $1",
// //       [username]
// //     );

// //     if (result.rows.length === 0) {
// //       logger.warn("Admin login failed - user not found", {
// //         username,
// //         ip: req.ip,
// //         timestamp: new Date().toISOString()
// //       });
// //       return res.status(401).json({ error: "Invalid credentials" });
// //     }

// //     const admin = result.rows[0];

// //     const isMatch = await bcrypt.compare(password, admin.password);
// //     if (!isMatch) {
// //       logger.warn("Admin login failed - invalid password", {
// //         username,
// //         customerId: admin.customer_id,
// //         ip: req.ip,
// //         timestamp: new Date().toISOString()
// //       });
// //       return res.status(401).json({ error: "Invalid credentials" });
// //     }

// //     const token = jwt.sign(
// //       { customer_id: admin.customer_id },
// //       process.env.JWT_SECRET,
// //       { expiresIn: "7d" }
// //     );

// //     res.cookie("tokenmain", token, {
// //       httpOnly: true,
// //       secure: process.env.NODE_ENV === "production",
// //       sameSite: "strict",
// //       maxAge: 7 * 24 * 60 * 60 * 1000,
// //     });

// //     const defaultBranchRes = await pool.query(
// //       "SELECT branch_id FROM user_defaults WHERE customer_id = $1",
// //       [admin.customer_id]
// //     );

// //     let branch_id = null;
// //     let branch_name = null;

// //     if (defaultBranchRes.rows.length > 0) {
// //       branch_id = defaultBranchRes.rows[0].branch_id;

// //       await pool.query(
// //         "UPDATE users SET current_branch_id = $1 WHERE customer_id = $2",
// //         [branch_id, admin.customer_id]
// //       );
// //     }

// //     const currentBranchRes = await pool.query(
// //       "SELECT current_branch_id FROM users WHERE customer_id = $1",
// //       [admin.customer_id]
// //     );

// //     const currentBranchId =
// //       currentBranchRes.rows[0]?.current_branch_id || branch_id;

// //     if (currentBranchId) {
// //       const branchNameRes = await pool.query(
// //         "SELECT branch_name FROM branches WHERE branch_id = $1",
// //         [currentBranchId]
// //       );

// //       if (branchNameRes.rows.length > 0) {
// //         branch_name = branchNameRes.rows[0].branch_name;
// //       }
// //     }

// //     logger.info("Admin login successful", {
// //       customerId: admin.customer_id,
// //       username: admin.username,
// //       businessType: admin.business_type,
// //       branchId: currentBranchId,
// //       branchName: branch_name,
// //       ip: req.ip,
// //       timestamp: new Date().toISOString()
// //     });

// //     return res.status(200).json({
// //       message: "Login successful",
// //       admin: {
// //         user_name: admin.name,
// //         business_type: admin.business_type,
// //         branch_id: currentBranchId,
// //         branch_name,
// //         subscription_level: null,
// //       },
// //     });
// //   } catch (err) {
// //     logger.error("Admin login error - internal server error", {
// //       username,
// //       errorMessage: err.message,
// //       errorStack: err.stack,
// //       errorName: err.name,
// //       ip: req.ip,
// //       timestamp: new Date().toISOString()
// //     });

// //     return res.status(500).json({ error: "Unable to process login request" });
// //   }
// // };

// // ===================================================================================================
// // ADMIN LOGOUT
// // ===================================================================================================
// export const logoutAdmin = async (req, res) => {
//   try {
//     const customerId = req.admin?.customer_id;

//     res.clearCookie("tokenmain", {
//       httpOnly: true,
//       secure: process.env.NODE_ENV === "production",
//       sameSite: "strict",
//     });

//     logger.info("Admin logout successful", {
//       customerId,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({ message: "Logout successful" });
//   } catch (err) {
//     logger.error("Admin logout error - failed to clear session", {
//       customerId: req.admin?.customer_id,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ error: "Logout failed" });
//   }
// };

// // ===================================================================================================
// // ADMIN CHANGE PASSWORD
// // ===================================================================================================
// export const changePassword = async (req, res) => {
//   const { customer_id } = req.admin;
//   const { currentPassword, newPassword, confirmNewPassword } = req.body;

//   try {
//     // Validation
//     if (!currentPassword || !newPassword || !confirmNewPassword) {
//       logger.warn("Password change validation failed - missing fields", {
//         customerId: customer_id,
//         hasCurrentPassword: !!currentPassword,
//         hasNewPassword: !!newPassword,
//         hasConfirmPassword: !!confirmNewPassword,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Required fields missing" });
//     }

//     if (newPassword !== confirmNewPassword) {
//       logger.warn("Password change validation failed - password mismatch", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Password confirmation does not match" });
//     }

//     // Fetch user
//     const userResult = await pool.query(
//       "SELECT password FROM users WHERE customer_id = $1",
//       [customer_id]
//     );

//     if (userResult.rowCount === 0) {
//       logger.error("Password change failed - user not found in database", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ error: "Account not found" });
//     }

//     // Verify current password
//     const isMatch = await bcrypt.compare(
//       currentPassword,
//       userResult.rows[0].password
//     );

//     if (!isMatch) {
//       logger.warn("Password change failed - invalid current password", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ error: "Invalid current password" });
//     }

//     // Hash and update new password
//     const hashedNewPassword = await bcrypt.hash(newPassword, 10);

//     await pool.query(
//       "UPDATE users SET password = $1 WHERE customer_id = $2",
//       [hashedNewPassword, customer_id]
//     );

//     logger.info("Password change successful", {
//       customerId: customer_id,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({ message: "Password updated successfully" });
//   } catch (err) {
//     logger.error("Password change error - internal server error", {
//       customerId: customer_id,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ error: "Unable to change password" });
//   }
// };

// // ===================================================================================================
// // ADMIN REDUX STATE UPDATE
// // ===================================================================================================
// export const updateReduxAdmin = async (req, res) => {
//   try {
//     const customer_id = req.admin?.customer_id;
    
//     if (!customer_id) {
//       logger.warn("Redux update failed - unauthorized request", {
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ error: "Unauthorized request" });
//     }

//     const result = await pool.query(
//       "SELECT * FROM users WHERE customer_id = $1",
//       [customer_id]
//     );

//     if (result.rows.length === 0) {
//       logger.error("Redux update failed - admin not found", {
//         customerId: customer_id,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ error: "Admin account not found" });
//     }

//     const admin = result.rows[0];
//     const currentBranchId = admin.current_branch_id;
//     let branch_name = null;

//     if (currentBranchId) {
//       const branchNameRes = await pool.query(
//         "SELECT branch_name FROM branches WHERE branch_id = $1",
//         [currentBranchId]
//       );
//       if (branchNameRes.rows.length > 0) {
//         branch_name = branchNameRes.rows[0].branch_name;
//       }
//     }

//     logger.info("Redux update successful", {
//       customerId: customer_id,
//       branchId: currentBranchId,
//       branchName: branch_name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       message: "Redux state synchronized",
//       admin: {
//         user_name: admin.name,
//         business_type: admin.business_type,
//         branch_id: currentBranchId,
//         branch_name,
//         subscription_level: null,
//       },
//     });
//   } catch (err) {
//     logger.error("Redux update error - internal server error", {
//       customerId: req.admin?.customer_id,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ error: "Failed to refresh admin state" });
//   }
// };



// // ===================================================================================================
// // STAFF AUTHENTICATION
// // ===================================================================================================
// export const staffLogin = async (req, res) => {
//   const { username, password } = req.body;

//   try {
//     // Input validation
//     if (!username || !password) {
//       logger.warn("Staff login validation failed - missing credentials", {
//         hasUsername: !!username,
//         hasPassword: !!password,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ success: false, message: "Credentials required" });
//     }

//     // Fetch staff
//     const staffResult = await pool.query(
//       "SELECT * FROM branch_staff WHERE username = $1",
//       [username]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("Staff login failed - user not found", {
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ success: false, message: "Invalid login credentials" });
//     }

//     const staff = staffResult.rows[0];

//     if (!staff.password_hash) {
//       logger.error("Staff login failed - password hash missing in database", {
//         staffId: staff.staff_id,
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(500).json({ success: false, message: "Account configuration error" });
//     }

//     // Verify password
//     const isMatch = await bcrypt.compare(password, staff.password_hash);
//     if (!isMatch) {
//       logger.warn("Staff login failed - invalid password", {
//         staffId: staff.staff_id,
//         username,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ success: false, message: "Invalid login credentials" });
//     }

//     // Fetch branch name
//     const branchResult = await pool.query(
//       "SELECT branch_name FROM branches WHERE branch_id = $1",
//       [staff.branch_id]
//     );

//     const branchName = branchResult.rows[0]?.branch_name || "Unknown Branch";

//     // Generate JWT
//     const token = jwt.sign(
//       { staffId: staff.staff_id, branchId: staff.branch_id, role: staff.role },
//       process.env.JWT_SECRET,
//       { expiresIn: "12h" }
//     );

//     // Set secure cookie
//     res.cookie("branchEmployeeToken", token, {
//       httpOnly: true,
//       secure: false,
//       sameSite: "strict",
//       maxAge: 12 * 60 * 60 * 1000,
//     });

//     logger.info("Staff login successful", {
//       staffId: staff.staff_id,
//       staffName: staff.staff_name,
//       branchId: staff.branch_id,
//       branchName,
//       role: staff.role,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.json({
//       success: true,
//       staff: {
//         staffId: staff.staff_id,
//         staffName: staff.staff_name,
//         branchId: staff.branch_id,
//         branchName,
//         role: staff.role,
//       },
//     });
//   } catch (err) {
//     logger.error("Staff login error - internal server error", {
//       username,
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({ success: false, message: "Login failed" });
//   }
// };

// // ===================================================================================================
// // STAFF REDUX STATE UPDATE
// // ===================================================================================================
// export const updateReduxBranch = async (req, res) => {
//   try {
//     const token = req.cookies.branchEmployeeToken;
    
//     if (!token) {
//       logger.warn("Staff redux update failed - no token provided", {
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(401).json({ success: false, message: "Authentication required" });
//     }

//     const decoded = jwt.verify(token, process.env.JWT_SECRET);

//     const staffResult = await pool.query(
//       "SELECT staff_id, staff_name, branch_id, role FROM branch_staff WHERE staff_id = $1",
//       [decoded.staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.error("Staff redux update failed - staff not found", {
//         staffId: decoded.staffId,
//         ip: req.ip,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ success: false, message: "Staff record not found" });
//     }

//     const staff = staffResult.rows[0];

//     const branchResult = await pool.query(
//       "SELECT branch_name FROM branches WHERE branch_id = $1",
//       [staff.branch_id]
//     );

//     const branchName = branchResult.rows[0]?.branch_name || "Unknown Branch";

//     logger.info("Staff redux update successful", {
//       staffId: staff.staff_id,
//       branchId: staff.branch_id,
//       branchName,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.json({
//       success: true,
//       staff: {
//         staffId: staff.staff_id,
//         staffName: staff.staff_name,
//         branchId: staff.branch_id,
//         branchName,
//         role: staff.role,
//       },
//     });
//   } catch (err) {
//     logger.error("Staff redux update error - token verification failed", {
//       errorMessage: err.message,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(401).json({ success: false, message: "Session expired or invalid" });
//   }
// };

// // ===================================================================================================
// // STAFF LOGOUT
// // ===================================================================================================
// export const staffLogout = async (req, res) => {
//   try {
//     const token = req.cookies.branchEmployeeToken;
//     let staffId = null;

//     if (token) {
//       try {
//         const decoded = jwt.verify(token, process.env.JWT_SECRET);
//         staffId = decoded.staffId;
//       } catch (tokenErr) {
//         logger.warn("Staff logout - invalid token during verification", {
//           errorMessage: tokenErr.message,
//           ip: req.ip,
//           timestamp: new Date().toISOString()
//         });
//       }
//     }

//     res.clearCookie("branchEmployeeToken", {
//       httpOnly: true,
//       secure: false,
//       sameSite: "strict",
//     });

//     logger.info("Staff logout successful", {
//       staffId,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       message: "Staff logged out successfully",
//     });
//   } catch (err) {
//     logger.error("Staff logout error - failed to clear session", {
//       errorMessage: err.message,
//       errorStack: err.stack,
//       errorName: err.name,
//       ip: req.ip,
//       timestamp: new Date().toISOString()
//     });
//     res.status(500).json({
//       success: false,
//       message: "Unable to logout",
//     });
//   }
// };








































