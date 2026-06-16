import pool from "../data-source.js";
import StaffCart from "../models/mod-staffCart.js"; 
import bcrypt from "bcrypt";
import redis from '../utilities/redis.js';
import crypto from "crypto";
import { log } from "../utility/winston-log-bussiness.js";

function generateStaffId(staffName) {
  if (!staffName || staffName.length < 1) return null;

  const cleanName = staffName.toLowerCase().replace(/\s+/g, "");
  const firstThree = cleanName.substring(0, 3);
  const lastChar = cleanName.charAt(cleanName.length - 1);
  const nameLength = cleanName.length;

  const now = new Date();
  const msPart = now.getMilliseconds();
  const fullTimestamp = now.getTime();

  const multiplied = nameLength * msPart;

  return `${firstThree}${lastChar}_${multiplied}-${fullTimestamp}`;
}

export const createStaff = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const { branchId, staffName, username, password, role } = req.body;

  if (!branchId || !staffName || !username || !password || !role) {
    log.debug("CreateStaff: Missing required fields", { reqId });
    return res.status(400).json({ error: "All fields are required" });
  }

  try {
    if (role === "manager") {
      const checkManager = await pool.query(
        `SELECT staff_id FROM branch_staff 
         WHERE branch_id = $1 AND role = 'manager'
         LIMIT 1`,
        [branchId]
      );

      if (checkManager.rows.length > 0) {
        log.warn("CreateStaff: Manager already exists", { reqId, branchId });
        return res.status(400).json({
          error: "A manager already exists for this branch.",
        });
      }
    }

    const customStaffId = generateStaffId(staffName);
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const result = await pool.query(
      `INSERT INTO branch_staff (staff_id, branch_id, staff_name, username, password_hash, role) 
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING staff_id, branch_id, staff_name, username, role, created_at`,
      [customStaffId, branchId, staffName, username, passwordHash, role]
    );

    const staff = result.rows[0];

    const newCart = new StaffCart({
      branchId: staff.branch_id,
      staffId: staff.staff_id.toString(),
      items: [],
      totalQty: 0,
      totalPrice: 0,
      status: "active",
    });

    const savedCart = await newCart.save();

    await redis.publish(
      "STAFF_EVENT",
      JSON.stringify({
        event: "staff:added",
        branchId: branchId,
        staff: staff,
      })
    );

    log.staff.created(staff.staff_id, branchId, role, { reqId, staffName });

    res.status(201).json({
      message: "Staff created successfully",
      staff,
      cart: savedCart,
    });
  } catch (err) {
    log.error("CreateStaff: Failed", {
      reqId,
      branchId,
      error: err.message,
      stack: err.stack,
    });
    res.status(500).json({ error: "Server error", details: err.message });
  }
};

export const getStaffByBranch = async (req, res) => {
  const { branchId } = req.params;

  try {
    const result = await pool.query(
      `SELECT staff_id, branch_id, staff_name, username, role, created_at
       FROM branch_staff
       WHERE branch_id = $1`,
      [branchId]
    );

    log.debug("GetStaffByBranch: Success", { branchId, count: result.rows.length });

    res.json({ staff: result.rows });
  } catch (err) {
    log.error("GetStaffByBranch: Failed", {
      branchId,
      error: err.message,
      stack: err.stack,
    });
    res.status(500).json({ error: "Server error" });
  }
};

export const deleteStaff = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const { staffId } = req.params;

  if (!staffId) {
    log.debug("DeleteStaff: Missing staffId", { reqId });
    return res.status(400).json({ error: "Staff ID is required" });
  }

  try {
    const result = await pool.query(
      `DELETE FROM branch_staff WHERE staff_id = $1 RETURNING staff_id, staff_name, branch_id`,
      [staffId]
    );

    if (result.rowCount === 0) {
      log.warn("DeleteStaff: Not found", { reqId, staffId });
      return res.status(404).json({ error: "Staff not found" });
    }

    const deletedStaff = result.rows[0];

    const cartDeleteResult = await StaffCart.deleteOne({ staffId: staffId });

    log.staff.deleted(staffId, { 
      reqId, 
      branchId: deletedStaff.branch_id,
      staffName: deletedStaff.staff_name 
    });

    res.status(200).json({
      message: "Staff and associated cart deleted successfully",
      staff: deletedStaff,
      cartDeleted: cartDeleteResult.deletedCount > 0,
    });
  } catch (err) {
    log.error("DeleteStaff: Failed", {
      reqId,
      staffId,
      error: err.message,
      stack: err.stack,
    });
    res.status(500).json({ error: "Server error" });
  }
};




// import pool from "../data-source.js";
// import StaffCart from "../models/mod-staffCart.js"; 
// import bcrypt from "bcrypt";
// import Redis from "ioredis";
// import crypto from "crypto";
// import logger from "../utility/winston-log-bussiness.js";

// const redisPub = new Redis({
//   host: process.env.REDIS_HOST || "127.0.0.1",
//   port: process.env.REDIS_PORT || 6379,
//   password: process.env.REDIS_PASSWORD || null,
// });

// function generateStaffId(staffName) {
//   if (!staffName || staffName.length < 1) return null;

//   const cleanName = staffName.toLowerCase().replace(/\s+/g, "");
//   const firstThree = cleanName.substring(0, 3);
//   const lastChar = cleanName.charAt(cleanName.length - 1);
//   const nameLength = cleanName.length;

//   const now = new Date();
//   const msPart = now.getMilliseconds();
//   const fullTimestamp = now.getTime();

//   const multiplied = nameLength * msPart;

//   return `${firstThree}${lastChar}_${multiplied}-${fullTimestamp}`;
// }

// export const createStaff = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { branchId, staffName, username, password, role } = req.body;

//   if (!branchId || !staffName || !username || !password || !role) {
//     logger.warn({
//       message: "CreateStaff: Validation failed",
//       reqId,
//     });
//     return res.status(400).json({ error: "All fields are required" });
//   }

//   try {
//     if (role === "manager") {
//       const checkManager = await pool.query(
//         `SELECT staff_id FROM branch_staff 
//          WHERE branch_id = $1 AND role = 'manager'
//          LIMIT 1`,
//         [branchId]
//       );

//       if (checkManager.rows.length > 0) {
//         logger.warn({
//           message: "CreateStaff: Conflict",
//           reqId,
//         });
//         return res.status(400).json({
//           error: "A manager already exists for this branch.",
//         });
//       }
//     }

//     const customStaffId = generateStaffId(staffName);
//     const salt = await bcrypt.genSalt(10);
//     const passwordHash = await bcrypt.hash(password, salt);

//     const result = await pool.query(
//       `INSERT INTO branch_staff (staff_id, branch_id, staff_name, username, password_hash, role) 
//        VALUES ($1, $2, $3, $4, $5, $6)
//        RETURNING staff_id, branch_id, staff_name, username, role, created_at`,
//       [customStaffId, branchId, staffName, username, passwordHash, role]
//     );

//     const staff = result.rows[0];

//     const newCart = new StaffCart({
//       branchId: staff.branch_id,
//       staffId: staff.staff_id.toString(),
//       items: [],
//       totalQty: 0,
//       totalPrice: 0,
//       status: "active",
//     });

//     const savedCart = await newCart.save();

//     await redisPub.publish(
//       "STAFF_EVENT",
//       JSON.stringify({
//         event: "staff:added",
//         branchId: branchId,
//         staff: staff,
//       })
//     );

//     logger.info({
//       message: "CreateStaff: Success",
//       reqId,
//       userId: staff.staff_id,
//       branchId: staff.branch_id,
//       role: staff.role,
//     });

//     res.status(201).json({
//       message: "Staff created successfully",
//       staff,
//       cart: savedCart,
//     });
//   } catch (err) {
//     logger.error({
//       message: "CreateStaff: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });
//     res.status(500).json({ error: "Server error", details: err.message });
//   }
// };

// export const getStaffByBranch = async (req, res) => {
//   const { branchId } = req.params;

//   try {
//     const result = await pool.query(
//       `SELECT staff_id, branch_id, staff_name, username, role, created_at
//        FROM branch_staff
//        WHERE branch_id = $1`,
//       [branchId]
//     );

//     logger.info({
//       message: "GetStaffByBranch: Success",
//       branchId,
//     });

//     res.json({ staff: result.rows });
//   } catch (err) {
//     logger.error({
//       message: "GetStaffByBranch: Failed",
//       error: err.message,
//       stack: err.stack,
//     });
//     res.status(500).json({ error: "Server error" });
//   }
// };

// export const deleteStaff = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { staffId } = req.params;

//   if (!staffId) {
//     logger.warn({
//       message: "DeleteStaff: Validation failed",
//       reqId,
//     });
//     return res.status(400).json({ error: "Staff ID is required" });
//   }

//   try {
//     const result = await pool.query(
//       `DELETE FROM branch_staff WHERE staff_id = $1 RETURNING staff_id, staff_name, branch_id`,
//       [staffId]
//     );

//     if (result.rowCount === 0) {
//       logger.warn({
//         message: "DeleteStaff: Not found",
//         reqId,
//       });
//       return res.status(404).json({ error: "Staff not found" });
//     }

//     const deletedStaff = result.rows[0];

//     const cartDeleteResult = await StaffCart.deleteOne({ staffId: staffId });

//     logger.info({
//       message: "DeleteStaff: Success",
//       reqId,
//       userId: deletedStaff.staff_id,
//       branchId: deletedStaff.branch_id,
//     });

//     res.status(200).json({
//       message: "Staff and associated cart deleted successfully",
//       staff: deletedStaff,
//       cartDeleted: cartDeleteResult.deletedCount > 0,
//     });
//   } catch (err) {
//     logger.error({
//       message: "DeleteStaff: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack,
//     });
//     res.status(500).json({ error: "Server error" });
//   }
// } ;
