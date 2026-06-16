import pool from "../data-source.js";
import redis from '../utilities/redis.js';
import { log } from "../utility/winston-log-bussiness.js";
import crypto from "crypto";

/********************************************************************
 *                                                             
 *            DASHBOARD NAVBAR – FETCH ALL BRANCHES             
 *                                                             
 ********************************************************************/
export const dashboardNavbarAllBranches = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const businessResult = await pool.query(
      "SELECT business_id FROM businesses WHERE customer_id = $1",
      [customerId]
    );

    if (businessResult.rows.length === 0) {
      log.debug("DashboardNavbarAllBranches: No businesses found", { customerId });
      return res.status(200).json({ branches: [] });
    }

    const businessIds = businessResult.rows.map(row => row.business_id);

    const branchesResult = await pool.query(
      `SELECT branch_id, branch_name
       FROM branches
       WHERE business_id = ANY($1::text[])
       ORDER BY branch_name ASC`,
      [businessIds]
    );

    const branches = branchesResult.rows.map(row => ({
      branch_id: row.branch_id,
      branch_name: row.branch_name
    }));

    log.debug("DashboardNavbarAllBranches: Success", { customerId, count: branches.length });
    return res.status(200).json({ branches });
  } catch (err) {
    log.error("DashboardNavbarAllBranches: Failed", { 
      customerId,
      error: err.message, 
      stack: err.stack 
    });
    return res.status(500).json({
      message: "Unable to fetch branches at this time"
    });
  }
};

/********************************************************************
 *                                                             
 *          DASHBOARD NAVBAR – SET CURRENT BRANCH               
 *                                                             
 ********************************************************************/
export const dashboardNavbarSetCurrentBranch = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("DashboardNavbarSetCurrentBranch: Missing branchId", { reqId });
      return res.status(400).json({
        message: "Branch identifier is required"
      });
    }

    const branchResult = await pool.query(
      "SELECT branch_name FROM branches WHERE branch_id = $1",
      [branchId]
    );

    if (branchResult.rows.length === 0) {
      log.warn("DashboardNavbarSetCurrentBranch: Branch not found", { reqId, branchId });
      return res.status(404).json({
        message: "Branch not found"
      });
    }

    await pool.query(
      `UPDATE users
       SET current_branch_id = $1
       WHERE customer_id = $2`,
      [branchId, customerId]
    );

    log.info("DashboardNavbarSetCurrentBranch: Success", {
      reqId,
      customerId,
      branchId
    });

    return res.status(200).json({
      admin: {
        branch_id: branchId,
        branch_name: branchResult.rows[0].branch_name
      },
      message: "Current branch updated successfully"
    });
  } catch (err) {
    log.error("DashboardNavbarSetCurrentBranch: Failed", { 
      reqId, 
      customerId,
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    return res.status(500).json({
      message: "Unable to update current branch"
    });
  }
};

export const dashboardNavbarGetCurrentBranchStatus = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const userResult = await pool.query(
      "SELECT current_branch_id FROM users WHERE customer_id = $1",
      [customerId]
    );

    if (userResult.rows.length === 0 || !userResult.rows[0].current_branch_id) {
      log.debug("DashboardNavbarGetCurrentBranchStatus: No active branch", { customerId });
      return res.status(404).json({
        message: "No active branch found"
      });
    }

    const currentBranchId = userResult.rows[0].current_branch_id;

    const branchResult = await pool.query(
      "SELECT branch_status FROM branches WHERE branch_id = $1",
      [currentBranchId]
    );

    if (branchResult.rows.length === 0) {
      log.warn("DashboardNavbarGetCurrentBranchStatus: Branch not found", { customerId, currentBranchId });
      return res.status(404).json({
        message: "Branch not found"
      });
    }

    log.debug("DashboardNavbarGetCurrentBranchStatus: Success", { customerId, currentBranchId });
    return res.status(200).json({
      status: branchResult.rows[0].branch_status,
      message: "Branch status fetched successfully"
    });
  } catch (err) {
    log.error("DashboardNavbarGetCurrentBranchStatus: Failed", { 
      customerId,
      error: err.message, 
      stack: err.stack 
    });
    return res.status(500).json({
      message: "Unable to fetch branch status"
    });
  }
};

// ============================================================
//  DASHBOARD NAVBAR - UPDATE STATUS (Admin)
// ============================================================
export const dashboardNavbarUpdateStatus = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  
  try {
    const { status, branchId } = req.body;

    if (!status) {
      log.debug("DashboardNavbarUpdateStatus: Missing status", { reqId });
      return res.status(400).json({
        message: "Status is required"
      });
    }

    if (!branchId) {
      log.debug("DashboardNavbarUpdateStatus: Missing branchId", { reqId });
      return res.status(400).json({
        message: "Branch ID is required"
      });
    }

    if (!['live', 'break', 'close'].includes(status)) {
      log.debug("DashboardNavbarUpdateStatus: Invalid status", { reqId, status });
      return res.status(400).json({
        message: "Invalid status. Must be 'live', 'break', or 'close'"
      });
    }

    await pool.query(
      `UPDATE branches
       SET branch_status = $1
       WHERE branch_id = $2`,
      [status, branchId]
    );

    await redis.publish(
      'BRANCH_STATUS_EVENT',
      JSON.stringify({
        event: 'branch:status',
        branchId: branchId,
        status: status,
        timestamp: Date.now()
      })
    );

    log.branch.statusChanged(branchId, null, status, { reqId });
    
    return res.status(200).json({
      message: "Branch status updated successfully"
    });
  } catch (error) {
    log.error("DashboardNavbarUpdateStatus: Failed", { 
      reqId, 
      branchId: req.body?.branchId,
      status: req.body?.status,
      error: error.message, 
      stack: error.stack 
    });
    return res.status(500).json({
      message: "Unable to update branch status"
    });
  }
};

export const getBranchOrderStatus = async (req, res) => {
  const staffId = req.staff?.staffId;
  
  try {
    const branchStaffResult = await pool.query(
      "SELECT branch_id FROM branch_staff WHERE staff_id = $1",
      [staffId]
    );

    if (branchStaffResult.rows.length === 0) {
      log.debug("GetBranchOrderStatus: Staff not assigned", { staffId });
      return res.status(404).json({
        message: "Staff not assigned to any branch"
      });
    }

    const branchId = branchStaffResult.rows[0].branch_id;

    const branchResult = await pool.query(
      "SELECT branch_status FROM branches WHERE branch_id = $1",
      [branchId]
    );

    if (branchResult.rows.length === 0) {
      log.warn("GetBranchOrderStatus: Branch not found", { staffId, branchId });
      return res.status(404).json({
        message: "Branch not found"
      });
    }

    log.debug("GetBranchOrderStatus: Success", { staffId, branchId });
    return res.status(200).json({
      status: branchResult.rows[0].branch_status,
      message: "Branch status fetched successfully"
    });
  } catch (error) {
    log.error("GetBranchOrderStatus: Failed", { 
      staffId,
      error: error.message, 
      stack: error.stack 
    });
    return res.status(500).json({
      message: "Unable to fetch branch status"
    });
  }
};

// ============================================================
//  BRANCH ADMIN - UPDATE STATUS (Staff)
// ============================================================
export const updateBranchOrderStatus = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const staffId = req.staff?.staffId;
  
  try {
    const { status } = req.body;

    if (!status) {
      log.debug("UpdateBranchOrderStatus: Missing status", { reqId });
      return res.status(400).json({
        message: "Status is required"
      });
    }

    if (!['live', 'break', 'close'].includes(status)) {
      log.debug("UpdateBranchOrderStatus: Invalid status", { reqId, status });
      return res.status(400).json({
        message: "Invalid status. Must be 'live', 'break', or 'close'"
      });
    }

    const branchResult = await pool.query(
      `SELECT branch_id FROM branch_staff WHERE staff_id = $1`,
      [staffId]
    );

    if (branchResult.rows.length === 0) {
      log.warn("UpdateBranchOrderStatus: Staff not assigned", { reqId, staffId });
      return res.status(404).json({
        message: "Staff not assigned to any branch"
      });
    }

    const branchId = branchResult.rows[0].branch_id;

    await pool.query(
      `UPDATE branches
       SET branch_status = $1
       WHERE branch_id = $2`,
      [status, branchId]
    );

    await redis.publish(
      'BRANCH_STATUS_EVENT',
      JSON.stringify({
        event: 'branch:status',
        branchId: branchId,
        status: status,
        timestamp: Date.now()
      })
    );

    log.branch.statusChanged(branchId, null, status, { reqId, staffId });
    
    return res.status(200).json({
      message: "Branch status updated successfully"
    });
  } catch (error) {
    log.error("UpdateBranchOrderStatus: Failed", { 
      reqId, 
      staffId,
      status: req.body?.status,
      error: error.message, 
      stack: error.stack 
    });
    return res.status(500).json({
      message: "Unable to update branch status"
    });
  }
};



// import pool from "../data-source.js";
// import redis from '../utilities/redis.js';
// import logger from "../utility/winston-log-bussiness.js";
// import crypto from "crypto";

// /********************************************************************
//  *                                                             
//  *            DASHBOARD NAVBAR – FETCH ALL BRANCHES             
//  *                                                             
//  ********************************************************************/
// export const dashboardNavbarAllBranches = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;

//     const businessResult = await pool.query(
//       "SELECT business_id FROM businesses WHERE customer_id = $1",
//       [customerId]
//     );

//     if (businessResult.rows.length === 0) {
//       logger.warn({ message: "DashboardNavbarAllBranches: Not found" });
//       return res.status(200).json({ branches: [] });
//     }

//     const businessIds = businessResult.rows.map(row => row.business_id);

//     const branchesResult = await pool.query(
//       `SELECT branch_id, branch_name
//        FROM branches
//        WHERE business_id = ANY($1::text[])
//        ORDER BY branch_name ASC`,
//       [businessIds]
//     );

//     const branches = branchesResult.rows.map(row => ({
//       branch_id: row.branch_id,
//       branch_name: row.branch_name
//     }));

//     logger.info({ message: "DashboardNavbarAllBranches: Success", userId: customerId });
//     return res.status(200).json({ branches });
//   } catch (err) {
//     logger.error({ message: "DashboardNavbarAllBranches: Failed", error: err.message, stack: err.stack });
//     return res.status(500).json({
//       message: "Unable to fetch branches at this time"
//     });
//   }
// };

// /********************************************************************
//  *                                                             
//  *          DASHBOARD NAVBAR – SET CURRENT BRANCH               
//  *                                                             
//  ********************************************************************/
// export const dashboardNavbarSetCurrentBranch = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { branchId } = req.body;
//     const customerId = req.admin.customer_id;

//     if (!branchId) {
//       logger.warn({ message: "DashboardNavbarSetCurrentBranch: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Branch identifier is required"
//       });
//     }

//     const branchResult = await pool.query(
//       "SELECT branch_name FROM branches WHERE branch_id = $1",
//       [branchId]
//     );

//     if (branchResult.rows.length === 0) {
//       logger.warn({ message: "DashboardNavbarSetCurrentBranch: Not found", reqId });
//       return res.status(404).json({
//         message: "Branch not found"
//       });
//     }

//     await pool.query(
//       `UPDATE users
//        SET current_branch_id = $1
//        WHERE customer_id = $2`,
//       [branchId, customerId]
//     );

//     logger.info({
//       message: "DashboardNavbarSetCurrentBranch: Success",
//       reqId,
//       userId: customerId,
//       branch_id: branchId
//     });

//     return res.status(200).json({
//       admin: {
//         branch_id: branchId,
//         branch_name: branchResult.rows[0].branch_name
//       },
//       message: "Current branch updated successfully"
//     });
//   } catch (err) {
//     logger.error({ message: "DashboardNavbarSetCurrentBranch: Failed", reqId, error: err.message, stack: err.stack });
//     return res.status(500).json({
//       message: "Unable to update current branch"
//     });
//   }
// };

// export const dashboardNavbarGetCurrentBranchStatus = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;

//     // Get current branch id from users table
//     const userResult = await pool.query(
//       "SELECT current_branch_id FROM users WHERE customer_id = $1",
//       [customerId]
//     );

//     if (userResult.rows.length === 0 || !userResult.rows[0].current_branch_id) {
//       logger.warn({ message: "DashboardNavbarGetCurrentBranchStatus: Not found" });
//       return res.status(404).json({
//         message: "No active branch found"
//       });
//     }

//     const currentBranchId = userResult.rows[0].current_branch_id;

//     // Get branch status from branches table
//     const branchResult = await pool.query(
//       "SELECT branch_status FROM branches WHERE branch_id = $1",
//       [currentBranchId]
//     );

//     if (branchResult.rows.length === 0) {
//       logger.warn({ message: "DashboardNavbarGetCurrentBranchStatus: Not found" });
//       return res.status(404).json({
//         message: "Branch not found"
//       });
//     }

//     logger.info({ message: "DashboardNavbarGetCurrentBranchStatus: Success", userId: customerId, branch_id: currentBranchId });
//     return res.status(200).json({
//       status: branchResult.rows[0].branch_status,
//       message: "Branch status fetched successfully"
//     });
//   } catch (err) {
//     logger.error({ message: "DashboardNavbarGetCurrentBranchStatus: Failed", error: err.message, stack: err.stack });
//     return res.status(500).json({
//       message: "Unable to fetch branch status"
//     });
//   }
// };

// // ============================================================
// //  DASHBOARD NAVBAR - UPDATE STATUS (Admin)
// // ============================================================
// export const dashboardNavbarUpdateStatus = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { status, branchId } = req.body;

//     if (!status) {
//       logger.warn({ message: "DashboardNavbarUpdateStatus: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Status is required"
//       });
//     }

//     if (!branchId) {
//       logger.warn({ message: "DashboardNavbarUpdateStatus: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Branch ID is required"
//       });
//     }

//     // Validate status value
//     if (!['live', 'break', 'close'].includes(status)) {
//       logger.warn({ message: "DashboardNavbarUpdateStatus: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Invalid status. Must be 'live', 'break', or 'close'"
//       });
//     }

//     // Update database
//     await pool.query(
//       `UPDATE branches
//        SET branch_status = $1
//        WHERE branch_id = $2`,
//       [status, branchId]
//     );

//     // 🔥 Publish to Redis
//     await redis.publish(
//       'BRANCH_STATUS_EVENT',
//       JSON.stringify({
//         event: 'branch:status',
//         branchId: branchId,
//         status: status,
//         timestamp: Date.now()
//       })
//     );

//     logger.info({ message: "DashboardNavbarUpdateStatus: Success", reqId, branch_id: branchId, status: status });
//     return res.status(200).json({
//       message: "Branch status updated successfully"
//     });
//   } catch (error) {
//     logger.error({ message: "DashboardNavbarUpdateStatus: Failed", reqId, error: error.message, stack: error.stack });
//     return res.status(500).json({
//       message: "Unable to update branch status"
//     });
//   }
// };

// export const getBranchOrderStatus = async (req, res) => {
//   try {
//     const { staffId } = req.staff;

//     const branchStaffResult = await pool.query(
//       "SELECT branch_id FROM branch_staff WHERE staff_id = $1",
//       [staffId]
//     );

//     if (branchStaffResult.rows.length === 0) {
//       logger.warn({ message: "GetBranchOrderStatus: Not found" });
//       return res.status(404).json({
//         message: "Staff not assigned to any branch"
//       });
//     }

//     const branchId = branchStaffResult.rows[0].branch_id;

//     const branchResult = await pool.query(
//       "SELECT branch_status FROM branches WHERE branch_id = $1",
//       [branchId]
//     );

//     if (branchResult.rows.length === 0) {
//       logger.warn({ message: "GetBranchOrderStatus: Not found" });
//       return res.status(404).json({
//         message: "Branch not found"
//       });
//     }

//     logger.info({ message: "GetBranchOrderStatus: Success", userId: staffId, branch_id: branchId });
//     return res.status(200).json({
//       status: branchResult.rows[0].branch_status,
//       message: "Branch status fetched successfully"
//     });
//   } catch (error) {
//     logger.error({ message: "GetBranchOrderStatus: Failed", error: error.message, stack: error.stack });
//     return res.status(500).json({
//       message: "Unable to fetch branch status"
//     });
//   }
// };

// // ============================================================
// //  BRANCH ADMIN - UPDATE STATUS (Staff)
// // ============================================================
// export const updateBranchOrderStatus = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { status } = req.body;
//     const { staffId } = req.staff;

//     if (!status) {
//       logger.warn({ message: "UpdateBranchOrderStatus: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Status is required"
//       });
//     }

//     if (!['live', 'break', 'close'].includes(status)) {
//       logger.warn({ message: "UpdateBranchOrderStatus: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Invalid status. Must be 'live', 'break', or 'close'"
//       });
//     }

//     const branchResult = await pool.query(
//       `SELECT branch_id FROM branch_staff WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (branchResult.rows.length === 0) {
//       logger.warn({ message: "UpdateBranchOrderStatus: Not found", reqId });
//       return res.status(404).json({
//         message: "Staff not assigned to any branch"
//       });
//     }

//     const branchId = branchResult.rows[0].branch_id;

//     await pool.query(
//       `UPDATE branches
//        SET branch_status = $1
//        WHERE branch_id = $2`,
//       [status, branchId]
//     );

//     await redis.publish(
//       'BRANCH_STATUS_EVENT',
//       JSON.stringify({
//         event: 'branch:status',
//         branchId: branchId,
//         status: status,
//         timestamp: Date.now()
//       })
//     );

//     logger.info({ message: "UpdateBranchOrderStatus: Success", reqId, staff_id: staffId, branch_id: branchId, status: status });
//     return res.status(200).json({
//       message: "Branch status updated successfully"
//     });
//   } catch (error) {
//     logger.error({ message: "UpdateBranchOrderStatus: Failed", reqId, error: error.message, stack: error.stack });
//     return res.status(500).json({
//       message: "Unable to update branch status"
//     });
//   }
// };