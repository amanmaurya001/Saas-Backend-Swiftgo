import pool from "../data-source.js";
import { log } from "../utility/winston-log-bussiness.js";

/********************************************************************
 *                                                             
 *               GET CUSTOMER BUSINESSES                        
 *                                                             
 ********************************************************************/
export const getCustomerBusinesses = async (req, res) => {
  try {
    const customerId = req.admin.customer_id;

    const result = await pool.query(
      `SELECT business_id, business_name, logo_path, created_at
       FROM businesses
       WHERE customer_id = $1
       ORDER BY created_at DESC`,
      [customerId]
    );

    if (result.rows.length === 0) {
      log.debug("GetCustomerBusinesses: No businesses found", { customerId });
      return res
        .status(404)
        .json({ message: "No businesses found for this account" });
    }

    log.debug("GetCustomerBusinesses: Success", { customerId, count: result.rows.length });
    res.status(200).json(result.rows);
  } catch (err) {
    log.error("GetCustomerBusinesses: Failed", { 
      customerId: req.admin?.customer_id,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({
      message: "Unable to fetch businesses at this time"
    });
  }
};

/********************************************************************
 *                                                             
 *               GET BRANCHES BY BUSINESS                       
 *                                                             
 ********************************************************************/
export const getBranchesByBusiness = async (req, res) => {
  try {
    const { businessId } = req.body;

    if (!businessId) {
      log.debug("GetBranchesByBusiness: Missing businessId");
      return res.status(400).json({
        message: "Business identifier is required"
      });
    }

    const result = await pool.query(
      `SELECT branch_id, branch_name, address, city, state,
              pincode, image_path AS branch_img
       FROM branches
       WHERE business_id = $1
       ORDER BY created_at DESC`,
      [businessId]
    );

    if (result.rows.length === 0) {
      log.debug("GetBranchesByBusiness: No branches found", { businessId });
      return res
        .status(404)
        .json({ message: "No branches found for this business" });
    }

    log.debug("GetBranchesByBusiness: Success", { businessId, count: result.rows.length });
    res.status(200).json(result.rows);
  } catch (err) {
    log.error("GetBranchesByBusiness: Failed", { 
      businessId: req.body?.businessId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({
      message: "Unable to fetch branches at this time"
    });
  }
};

// import pool from "../data-source.js";
// import logger from "../utility/winston-log-bussiness.js";

// /********************************************************************
//  *                                                             
//  *               GET CUSTOMER BUSINESSES                        
//  *                                                             
//  ********************************************************************/
// export const getCustomerBusinesses = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;

//     const result = await pool.query(
//       `SELECT business_id, business_name, logo_path, created_at
//        FROM businesses
//        WHERE customer_id = $1
//        ORDER BY created_at DESC`,
//       [customerId]
//     );

//     if (result.rows.length === 0) {
//       logger.warn({ message: "GetCustomerBusinesses: Not found" });
//       return res
//         .status(404)
//         .json({ message: "No businesses found for this account" });
//     }

//     logger.info({ message: "GetCustomerBusinesses: Success", userId: customerId });
//     res.status(200).json(result.rows);
//   } catch (err) {
//     logger.error({ message: "GetCustomerBusinesses: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({
//       message: "Unable to fetch businesses at this time"
//     });
//   }
// };

// /********************************************************************
//  *                                                             
//  *               GET BRANCHES BY BUSINESS                       
//  *                                                             
//  ********************************************************************/
// export const getBranchesByBusiness = async (req, res) => {
//   try {
//     const { businessId } = req.body;

//     if (!businessId) {
//       logger.warn({ message: "GetBranchesByBusiness: Validation failed" });
//       return res.status(400).json({
//         message: "Business identifier is required"
//       });
//     }

//     const result = await pool.query(
//       `SELECT branch_id, branch_name, address, city, state,
//               pincode, image_path AS branch_img
//        FROM branches
//        WHERE business_id = $1
//        ORDER BY created_at DESC`,
//       [businessId]
//     );

//     if (result.rows.length === 0) {
//       logger.warn({ message: "GetBranchesByBusiness: Not found" });
//       return res
//         .status(404)
//         .json({ message: "No branches found for this business" });
//     }

//     logger.info({ message: "GetBranchesByBusiness: Success", businessId: businessId });
//     res.status(200).json(result.rows);
//   } catch (err) {
//     logger.error({ message: "GetBranchesByBusiness: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({
//       message: "Unable to fetch branches at this time"
//     });
//   }
// };
