import pool from "../data-source.js";
import { log } from "../utility/winston-log-order.js";
import crypto from "crypto";

export const getDataByQrCode = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { code } = req.body;

    log.request.started(reqId, req.method, req.path, { hasCode: !!code });
    
    if (!code) {
      log.validation.failed('getDataByQrCode', 'QR code missing', { reqId });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);

      return res.status(400).json({ message: "QR code required" });
    }

    const qrResult = await pool.query(
      "SELECT qr_code, qr_type, branch_id, business_id, table_no FROM qr_codes WHERE qr_code = $1",
      [code]
    );

    if (qrResult.rows.length === 0) {
      log.warn("QR code not found", {
        event: 'qr_not_found',
        reqId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);

      return res.status(404).json({ message: "Invalid QR code" });
    }

    const qr = qrResult.rows[0];

    log.info("QR code found", {
      event: 'qr_found',
      reqId,
      qrType: qr.qr_type,
      hasBranchId: !!qr.branch_id,
      hasBusinessId: !!qr.business_id
    });

    // ========================================
    // BRANCH-SPECIFIC QR
    // ========================================
    if (qr.branch_id) {
      const branchStatusResult = await pool.query(
        "SELECT branch_status, branch_name  FROM branches WHERE branch_id = $1",
        [qr.branch_id]
      );

      if (branchStatusResult.rows.length === 0) {
        log.warn("Branch not found for QR", {
          event: 'branch_not_found',
          reqId,
          branchId: qr.branch_id
        });
        
        const duration = Date.now() - startTime;
        log.request.completed(reqId, req.method, req.path, 404, duration);

        return res.status(404).json({ message: "Branch not found" });
      }

      const branchStatus = branchStatusResult.rows[0].branch_status;

      if (branchStatus === 'close') {
        log.info("Branch is closed", {
          event: 'branch_closed',
          reqId,
          branchId: qr.branch_id,
          branchStatus
        });
        
        const duration = Date.now() - startTime;
        log.performance('getDataByQrCode', duration, { reqId, result: 'branch_closed' });
        log.request.completed(reqId, req.method, req.path, 200, duration, { 
          branchStatus: 'close' 
        });

        return res.status(200).json({
          type: "menu",
          branchStatus: "close",
          message: "Branch is closed today. Please visit us later!",
          branchId: qr.branch_id,
          tableNo: qr.table_no,
          data: []
        });
      }

      if (branchStatus === 'break') {
        log.info("Branch is on break", {
          event: 'branch_on_break',
          reqId,
          branchId: qr.branch_id,
          branchStatus
        });
        
        const duration = Date.now() - startTime;
        log.performance('getDataByQrCode', duration, { reqId, result: 'branch_on_break' });
        log.request.completed(reqId, req.method, req.path, 200, duration, { 
          branchStatus: 'break' 
        });

        return res.status(200).json({
          type: "menu",
          branchStatus: "break",
          message: "Branch is on break. Please come back after some time!",
          branchId: qr.branch_id,
     
          tableNo: qr.table_no,
          data: []
        });
      }

      const catResult = await pool.query(
        "SELECT category_id, category_name AS name, image_path AS image FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
        [qr.branch_id]
      );

      const categoriesWithImages = catResult.rows.map(cat => ({
        ...cat,
        image: cat.image?.replace(/\\/g, '/') || null
      }));

      const duration = Date.now() - startTime;
      log.performance('getDataByQrCode', duration, { reqId, branchId: qr.branch_id });

      log.info("Menu categories fetched", {
        event: 'menu_categories_fetched',
        reqId,
        type: "menu",
        branchStatus: "live",
        branchId: qr.branch_id,
        categoryCount: categoriesWithImages.length
      });

      log.request.completed(reqId, req.method, req.path, 200, duration, { 
        type: 'menu', 
        categories: categoriesWithImages.length 
      });

      return res.json({
        type: "menu",
        branchStatus: "live",
          qrType: qr.qr_type, 
        data: categoriesWithImages || [],
        branchId: qr.branch_id,
        tableNo: qr.table_no,
         branchName: branchStatusResult.rows[0].branch_name,
      });
    } 
    // ========================================
    // BUSINESS-SPECIFIC QR (OUTLET SELECTION)
    // ========================================
    else if (qr.business_id) {
      const branchResult = await pool.query(
        `SELECT branch_id, branch_name, image_path
         FROM branches
         WHERE business_id = $1
         ORDER BY branch_name ASC`,
        [qr.business_id]
      );

      const branchesWithImages = branchResult.rows.map(branch => ({
        ...branch,
        image_path: branch.image_path?.replace(/\\/g, '/') || null
      }));

      const duration = Date.now() - startTime;
      log.performance('getDataByQrCode', duration, { reqId, businessId: qr.business_id });

      log.info("Outlet list fetched", {
        event: 'outlet_list_fetched',
        reqId,
        type: "outlet",
        businessId: qr.business_id,
        branchCount: branchesWithImages.length
      });

      log.request.completed(reqId, req.method, req.path, 200, duration, { 
        type: 'outlet', 
        branches: branchesWithImages.length 
      });

      return res.json({
        type: "outlet",
        data: branchesWithImages || [],
        businessId: qr.business_id,
      });
    } 
    // ========================================
    // INVALID QR CONFIGURATION
    // ========================================
    else {
      log.warn("QR not linked to branch or business", {
        event: 'invalid_qr_config',
        reqId
      });
      
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);

      return res.status(400).json({ 
        message: "QR not linked to branch or business" 
      });
    }
    
  } catch (error) {
    const duration = Date.now() - startTime;

    log.error("Failed to get data by QR code", {
      event: 'get_qr_data_failed',
      reqId,
      error: error.message,
      stack: error.stack
    });

    log.request.completed(reqId, req.method, req.path, 500, duration, { 
      error: error.message 
    });

    res.status(500).json({ 
      message: "Server error",
      error: error.message 
    });
  }
};

// import pool from "../data-source.js";
// import logger from "../utility/winston-log-order.js";

// export const getDataByQrCode = async (req, res) => {
//   try {
//        const { code } = req.body;
    
//     if (!code) {
//       logger.warn("GetDataByQrCode: Validation failed");
//       return res.status(400).json({ message: "QR code required" });
//     }

//     const qrResult = await pool.query(
//       "SELECT qr_code, qr_type, branch_id, business_id, table_no FROM qr_codes WHERE qr_code = $1",
//       [code]
//     );

//     if (qrResult.rows.length === 0) {
//       logger.warn("GetDataByQrCode: Not found");
//       return res.status(404).json({ message: "Invalid QR code" });
//     }

//     const qr = qrResult.rows[0];

//     if (qr.branch_id) {
//       const branchStatusResult = await pool.query(
//         "SELECT branch_status FROM branches WHERE branch_id = $1",
//         [qr.branch_id]
//       );

//       if (branchStatusResult.rows.length === 0) {
//         logger.warn("GetDataByQrCode: Not found");
//         return res.status(404).json({ message: "Branch not found" });
//       }

//       const branchStatus = branchStatusResult.rows[0].branch_status;

//       if (branchStatus === 'close') {
//         logger.info("GetDataByQrCode: Success", {
//           type: "menu",
//           branchStatus: "close",
//           branchId: qr.branch_id,
//         });
//         return res.status(200).json({
//           type: "menu",
//           branchStatus: "close",
//           message: "Branch is closed today. Please visit us later!",
//           branchId: qr.branch_id,
//           tableNo: qr.table_no,
//           data: []
//         });
//       }

//       if (branchStatus === 'break') {
//         logger.info("GetDataByQrCode: Success", {
//           type: "menu",
//           branchStatus: "break",
//           branchId: qr.branch_id,
//         });
//         return res.status(200).json({
//           type: "menu",
//           branchStatus: "break",
//           message: "Branch is on break. Please come back after some time!",
//           branchId: qr.branch_id,
//           tableNo: qr.table_no,
//           data: []
//         });
//       }

//       const catResult = await pool.query(
//         "SELECT category_id, category_name AS name, image_path AS image FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//         [qr.branch_id]
//       );

//       const categoriesWithImages = catResult.rows.map(cat => ({
//         ...cat,
//         image: cat.image?.replace(/\\/g, '/') || null
//       }));

//       logger.info("GetDataByQrCode: Success", {
//         type: "menu",
//         branchStatus: "live",
//         branchId: qr.branch_id,
//         categoryCount: categoriesWithImages.length,
//       });

//       return res.json({
//         type: "menu",
//         branchStatus: "live",
//         data: categoriesWithImages || [],
//         branchId: qr.branch_id,
//         tableNo: qr.table_no,
//       });
//     } 
//     else if (qr.business_id) {
//       const branchResult = await pool.query(
//         `SELECT branch_id, branch_name, image_path
//          FROM branches
//          WHERE business_id = $1
//          ORDER BY branch_name ASC`,
//         [qr.business_id]
//       );

//       const branchesWithImages = branchResult.rows.map(branch => ({
//         ...branch,
//         image_path: branch.image_path?.replace(/\\/g, '/') || null
//       }));

//       logger.info("GetDataByQrCode: Success", {
//         type: "outlet",
//         businessId: qr.business_id,
//         branchCount: branchesWithImages.length
//       });

//       return res.json({
//         type: "outlet",
//         data: branchesWithImages || [],
//         businessId: qr.business_id,
//       });
//     } 
//     else {
//       logger.warn("GetDataByQrCode: Validation failed");
//       return res.status(400).json({ 
//         message: "QR not linked to branch or business" 
//       });
//     }
    
//   } catch (error) {
//     logger.error("GetDataByQrCode: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ 
//       message: "Server error",
//       error: error.message 
//     });
//   }
// };