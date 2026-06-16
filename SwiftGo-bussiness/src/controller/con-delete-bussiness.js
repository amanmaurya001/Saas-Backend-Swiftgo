import pool from "../data-source.js";
import dotenv from "dotenv";
import { log } from "../utility/winston-log-bussiness.js";
import crypto from "crypto";
dotenv.config();

/********************************************************************
 *                                                             
 *                 DELETE BUSINESS                              
 *                                                             
 ********************************************************************/
export const deleteBusiness = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { businessId } = req.body;

    if (!businessId) {
      log.debug("DeleteBusiness: Missing businessId", { reqId });
      return res.status(400).json({
        message: "Business identifier is required"
      });
    }

    const result = await pool.query(
      `DELETE FROM businesses
       WHERE business_id = $1
         AND customer_id = $2
       RETURNING *`,
      [businessId, customerId]
    );

    if (result.rowCount === 0) {
      log.warn("DeleteBusiness: Not found or forbidden", { reqId, customerId, businessId });
      return res.status(404).json({
        message: "Business not found for this account"
      });
    }

    log.business.deleted(businessId, { reqId, customerId });
    
    res.status(200).json({
      message: "Business deleted successfully",
      business: result.rows[0],
    });
  } catch (err) {
    log.error("DeleteBusiness: Failed", { 
      reqId, 
      customerId,
      businessId: req.body?.businessId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({
      message: "Unable to delete business at this time"
    });
  }
};

/********************************************************************
 *                                                             
 *                 DELETE BRANCH                                
 *                                                             
 ********************************************************************/
export const deleteBranch = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("DeleteBranch: Missing branchId", { reqId });
      return res.status(400).json({
        message: "Branch identifier is required"
      });
    }

    const result = await pool.query(
      `
      DELETE FROM branches
      WHERE branch_id = $1
        AND business_id IN (
          SELECT business_id
          FROM businesses
          WHERE customer_id = $2
        )
      RETURNING *;
      `,
      [branchId, customerId]
    );

    if (result.rowCount === 0) {
      log.warn("DeleteBranch: Not found or forbidden", { reqId, customerId, branchId });
      return res.status(404).json({
        message: "Branch not found for this account"
      });
    }

    log.branch.deleted(branchId, { reqId, customerId });
    
    res.status(200).json({
      message: "Branch deleted successfully",
      branch: result.rows[0],
    });
  } catch (err) {
    log.error("DeleteBranch: Failed", { 
      reqId, 
      customerId,
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({
      message: "Unable to delete branch at this time"
    });
  }
};



// import pool from "../data-source.js";
// import dotenv from "dotenv";
// import logger from "../utility/winston-log-bussiness.js";
// import crypto from "crypto";
// dotenv.config();

// /********************************************************************
//  *                                                             
//  *                 DELETE BUSINESS                              
//  *                                                             
//  ********************************************************************/
// export const deleteBusiness = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { businessId } = req.body;

//     if (!businessId) {
//       logger.warn({ message: "DeleteBusiness: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Business identifier is required"
//       });
//     }

//     const customer_id = req.admin.customer_id;

//     const result = await pool.query(
//       `DELETE FROM businesses
//        WHERE business_id = $1
//          AND customer_id = $2
//        RETURNING *`,
//       [businessId, customer_id]
//     );

//     if (result.rowCount === 0) {
//       logger.warn({ message: "DeleteBusiness: Not found", reqId, userId: customer_id, businessId });
//       return res.status(404).json({
//         message: "Business not found for this account"
//       });
//     }

//     logger.info({ message: "DeleteBusiness: Success", reqId, userId: customer_id, businessId });
//     res.status(200).json({
//       message: "Business deleted successfully",
//       business: result.rows[0],
//     });
//   } catch (err) {
//     logger.error({ message: "DeleteBusiness: Failed", reqId, error: err.message, stack: err.stack });
//     res.status(500).json({
//       message: "Unable to delete business at this time"
//     });
//   }
// };

// /********************************************************************
//  *                                                             
//  *                 DELETE BRANCH                                
//  *                                                             
//  ********************************************************************/
// export const deleteBranch = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { branchId } = req.body;
//     const customerId = req.admin?.customer_id;

//     if (!branchId) {
//       logger.warn({ message: "DeleteBranch: Validation failed", reqId });
//       return res.status(400).json({
//         message: "Branch identifier is required"
//       });
//     }

//     const result = await pool.query(
//       `
//       DELETE FROM branches
//       WHERE branch_id = $1
//         AND business_id IN (
//           SELECT business_id
//           FROM businesses
//           WHERE customer_id = $2
//         )
//       RETURNING *;
//       `,
//       [branchId, customerId]
//     );

//     if (result.rowCount === 0) {
//       logger.warn({ message: "DeleteBranch: Not found", reqId, userId: customerId, branchId });
//       return res.status(404).json({
//         message: "Branch not found for this account"
//       });
//     }

//     logger.info({ message: "DeleteBranch: Success", reqId, userId: customerId, branchId });
//     res.status(200).json({
//       message: "Branch deleted successfully",
//       branch: result.rows[0],
//     });
//   } catch (err) {
//     logger.error({ message: "DeleteBranch: Failed", reqId, error: err.message, stack: err.stack });
//     res.status(500).json({
//       message: "Unable to delete branch at this time"
//     });
//   }
// };
