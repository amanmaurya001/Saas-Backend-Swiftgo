import pool from "../data-source.js";
import { log } from "../utility/winston-log-bussiness.js";

/**
 * ------------------------------------------------------------
 * CHECK BRANCH LIMIT CONTROLLER
 * ------------------------------------------------------------
 * Purpose:
 * - Check if logged-in customer can create more branches
 * - Decision based on Active/Trial subscription
 *
 * Rules:
 * - allowed_branches = -1  → unlimited
 * - otherwise currentBranches < allowed_branches
 *
 * Source of truth:
 * - subscriptions table
 * - branches -> businesses -> customer_id
 * ------------------------------------------------------------
 */

export const checkBranchLimit = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const subscriptionQuery = `
      SELECT allowed_branches, plan_type, status
      FROM subscriptions
      WHERE customer_id = $1
        AND status IN ('ACTIVE', 'TRIAL')
      ORDER BY created_at DESC
      LIMIT 1
    `;

    const subscriptionResult = await pool.query(subscriptionQuery, [customerId]);

    if (subscriptionResult.rowCount === 0) {
      log.warn("CheckBranchLimit: No active subscription", { customerId });
      
      return res.status(403).json({
        success: false,
        canCreate: false,
        message: 'No active subscription found. Please subscribe to create branches.',
        currentBranches: 0,
        allowedBranches: 0,
        planType: 'None'
      });
    }

    const { allowed_branches, plan_type, status } = subscriptionResult.rows[0];

    const branchCountQuery = `
      SELECT COUNT(br.branch_id)::int AS count
      FROM branches br
      INNER JOIN businesses bus
        ON br.business_id = bus.business_id
      WHERE bus.customer_id = $1
    `;

    const branchCountResult = await pool.query(branchCountQuery, [customerId]);
    const currentBranches = branchCountResult.rows[0].count;

    const canCreate = allowed_branches === -1 || currentBranches < allowed_branches;

    log.debug("CheckBranchLimit: Success", {
      customerId,
      allowedBranches: allowed_branches,
      currentBranches,
      canCreate
    });

    return res.status(200).json({
      success: true,
      canCreate,
      message: canCreate
        ? 'You can create more branches.'
        : 'You have reached your plan limit. Upgrade to add more branches.',
      currentBranches,
      allowedBranches: allowed_branches === -1 ? 'Unlimited' : allowed_branches,
      planType: plan_type.charAt(0).toUpperCase() + plan_type.slice(1).toLowerCase()
    });

  } catch (error) {
    log.error("CheckBranchLimit: Failed", {
      customerId,
      error: error.message,
      stack: error.stack
    });
    
    return res.status(500).json({
      success: false,
      canCreate: false,
      message: 'Error checking branch limit. Please try again.',
      currentBranches: 0,
      allowedBranches: 0,
      planType: 'Unknown',
      error: error.message
    });
  }
};


// import pool from "../data-source.js";
// import logger from "../utility/winston-log-bussiness.js";
// /**
//  * ------------------------------------------------------------
//  * CHECK BRANCH LIMIT CONTROLLER
//  * ------------------------------------------------------------
//  * Purpose:
//  * - Logged-in customer ke liye branch creation allowed hai ya nahi
//  * - Active / Trial subscription ke basis par decide karta hai
//  *
//  * Rules:
//  * - allowed_branches = -1  → unlimited
//  * - warna currentBranches < allowed_branches hona chahiye
//  *
//  * Source of truth:
//  * - subscriptions table
//  * - branches -> businesses -> customer_id
//  * ------------------------------------------------------------
//  */

// export const checkBranchLimit = async (req, res) => {
//   const customerId = req.admin.customer_id;
//   try {
//     const subscriptionQuery = `
//       SELECT allowed_branches, plan_type, status
//       FROM subscriptions
//       WHERE customer_id = $1
//         AND status IN ('ACTIVE', 'TRIAL')
//       ORDER BY created_at DESC
//       LIMIT 1
//     `;

//     const subscriptionResult = await pool.query(subscriptionQuery, [customerId]);

//     if (subscriptionResult.rowCount === 0) {
//       logger.warn("CheckBranchLimit: Resource not found");
//       const anySubQuery = `
//         SELECT subscription_id, plan_type, status
//         FROM subscriptions
//         WHERE customer_id = $1
//       `;
//       await pool.query(anySubQuery, [customerId]);
//       return res.status(403).json({
//         success: false,
//         canCreate: false,
//         message: 'No active subscription found. Please subscribe to create branches.',
//         currentBranches: 0,
//         allowedBranches: 0,
//         planType: 'None'
//       });
//     }

//     const { allowed_branches, plan_type, status } = subscriptionResult.rows[0];

//     const branchCountQuery = `
//       SELECT COUNT(br.branch_id)::int AS count
//       FROM branches br
//       INNER JOIN businesses bus
//         ON br.business_id = bus.business_id
//       WHERE bus.customer_id = $1
//     `;

//     const branchCountResult = await pool.query(branchCountQuery, [customerId]);
//     const currentBranches = branchCountResult.rows[0].count;

//     const canCreate =
//       allowed_branches === -1 || currentBranches < allowed_branches;

//     logger.info("CheckBranchLimit: Success", {
//       userId: customerId,
//       allowedBranches: allowed_branches,
//       currentBranches,
//       canCreate
//     });

//     return res.status(200).json({
//       success: true,
//       canCreate,
//       message: canCreate
//         ? 'You can create more branches.'
//         : 'You’ve reached your plan limit. Upgrade to add more branches.',
//       currentBranches,
//       allowedBranches: allowed_branches === -1 ? 'Unlimited' : allowed_branches,
//       planType:
//         plan_type.charAt(0).toUpperCase() +
//         plan_type.slice(1).toLowerCase()
//     });

//   } catch (error) {
//     logger.error("CheckBranchLimit: Failed", {
//       userId: customerId,
//       error: error.message,
//       stack: error.stack
//     });
//     return res.status(500).json({
//       success: false,
//       canCreate: false,
//       message: 'Error checking branch limit. Please try again.',
//       currentBranches: 0,
//       allowedBranches: 0,
//       planType: 'Unknown',
//       error: error.message
//     });
//   }
// };
