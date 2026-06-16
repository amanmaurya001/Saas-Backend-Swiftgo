import pool from "../data-source.js";
import multer from "multer";
import path from "path";
import fs from "fs";
import { log } from "../utility/winston-log-bussiness.js";

const saveImage = async (file, folderType) => {
  const folderMap = {
    business: "images/business",
    branch: "images/branches",
    category: "images/category",
    product: "images/product",
  };
  const folder = folderMap[folderType] || "images/others";

  if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });

  const ext = path.extname(file.originalname);
  const fileName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  const filePath = path.join(folder, fileName);

  fs.renameSync(file.path, filePath);
  return filePath;
};

const upload = multer({ dest: "temp/" }).single("image");

/********************************************************************
 *                                                             
 *               FETCH BUSINESS FOR EDIT                        
 *                                                             
 ********************************************************************/
export const editFetchBussiness = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const { businessId } = req.body;

    if (!businessId) {
      log.debug("EditFetchBussiness: Missing businessId");
      return res.status(400).json({
        message: "Business identifier is required"
      });
    }

    const query = `
      SELECT 
        business_name,
        business_username,
        email,
        phone_no,
        website,
        business_description
      FROM businesses
      WHERE business_id = $1 AND customer_id = $2
    `;

    const result = await pool.query(query, [businessId, customerId]);

    if (result.rows.length === 0) {
      log.warn("EditFetchBussiness: Forbidden access", { customerId, businessId });
      return res.status(403).json({
        message: "Access denied for this business"
      });
    }

    log.debug("EditFetchBussiness: Success", { customerId, businessId });
    res.status(200).json(result.rows[0]);
  } catch (err) {
    log.error("EditFetchBussiness: Failed", { 
      customerId,
      businessId: req.body?.businessId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({
      message: "Unable to fetch business details at this time"
    });
  }
};

/********************************************************************
 *                                                             
 *               FETCH BRANCH FOR EDIT                          
 *                                                             
 ********************************************************************/
export const editFetchBranch = async (req, res) => {
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("EditFetchBranch: Missing branchId");
      return res.status(400).json({
        message: "Branch identifier is required"
      });
    }

    const query = `
      SELECT 
        branch_id, branch_name, address, city, state, pincode,
        phone_no, email, opening_hours, 
        created_at, updated_at
      FROM branches
      WHERE branch_id = $1
    `;

    const { rows } = await pool.query(query, [branchId]);

    if (rows.length === 0) {
      log.warn("EditFetchBranch: Not found", { branchId });
      return res.status(404).json({
        message: "Branch not found"
      });
    }

    log.debug("EditFetchBranch: Success", { branchId });
    res.status(200).json(rows[0]);
  } catch (err) {
    log.error("EditFetchBranch: Failed", { 
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({
      message: "Unable to fetch branch details at this time"
    });
  }
};


// import pool from "../data-source.js";
// import multer from "multer";
// import path from "path";
// import fs from "fs";
// import logger from "../utility/winston-log-bussiness.js";

// const saveImage = async (file, folderType) => {
//   const folderMap = {
//     business: "images/business",
//     branch: "images/branches",
//     category: "images/category",
//     product: "images/product",
//   };
//   const folder = folderMap[folderType] || "images/others";

//   if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });

//   const ext = path.extname(file.originalname);
//   const fileName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
//   const filePath = path.join(folder, fileName);

//   fs.renameSync(file.path, filePath);
//   return filePath;
// };

// const upload = multer({ dest: "temp/" }).single("image");

// /********************************************************************
//  *                                                             
//  *               FETCH BUSINESS FOR EDIT                        
//  *                                                             
//  ********************************************************************/
// export const editFetchBussiness = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;
//     const { businessId } = req.body;

//     if (!businessId) {
//       logger.warn({ message: "EditFetchBussiness: Validation failed" });
//       return res.status(400).json({
//         message: "Business identifier is required"
//       });
//     }

//     const query = `
//       SELECT 
//         business_name,
//         business_username,
//         email,
//         phone_no,
//         website,
//         business_description
//       FROM businesses
//       WHERE business_id = $1 AND customer_id = $2
//     `;

//     const result = await pool.query(query, [businessId, customerId]);

//     if (result.rows.length === 0) {
//       logger.warn({ message: "EditFetchBussiness: Forbidden" });
//       return res.status(403).json({
//         message: "Access denied for this business"
//       });
//     }

//     logger.info({ message: "EditFetchBussiness: Success", userId: customerId });
//     res.status(200).json(result.rows[0]);
//   } catch (err) {
//     logger.error({ message: "EditFetchBussiness: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({
//       message: "Unable to fetch business details at this time"
//     });
//   }
// };

// /********************************************************************
//  *                                                             
//  *               FETCH BRANCH FOR EDIT                          
//  *                                                             
//  ********************************************************************/
// export const editFetchBranch = async (req, res) => {
//   try {
//     const { branchId } = req.body;

//     if (!branchId) {
//       logger.warn({ message: "EditFetchBranch: Validation failed" });
//       return res.status(400).json({
//         message: "Branch identifier is required"
//       });
//     }

//     const query = `
//       SELECT 
//         branch_id, branch_name, address, city, state, pincode,
//         phone_no, email, opening_hours, 
//         created_at, updated_at
//       FROM branches
//       WHERE branch_id = $1
//     `;

//     const { rows } = await pool.query(query, [branchId]);

//     if (rows.length === 0) {
//       logger.warn({ message: "EditFetchBranch: Not found" });
//       return res.status(404).json({
//         message: "Branch not found"
//       });
//     }

//     logger.info({ message: "EditFetchBranch: Success", branchId });
//     res.status(200).json(rows[0]);
//   } catch (err) {
//     logger.error({ message: "EditFetchBranch: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({
//       message: "Unable to fetch branch details at this time"
//     });
//   }
// };