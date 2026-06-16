import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import pool from "../data-source.js";
import { log } from "../utility/winston-log-bussiness.js";

/* ***************************************************************************************
 *                             C R E A T E   P I C K U P   Q R                         *
 *************************************************************************************** */

export const createPickupQr = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("CreatePickupQr: Missing branchId", { reqId });
      return res.status(400).json({ success: false, message: "branchId required" });
    }

    const branchCheck = await pool.query(
      `SELECT b.branch_id 
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("CreatePickupQr: Branch not found or forbidden", { reqId, customerId, branchId });
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    const pickupCheck = await pool.query(
      "SELECT * FROM qr_codes WHERE branch_id = $1 AND qr_type = 'pickup'",
      [branchId]
    );

    if (pickupCheck.rows.length > 0) {
      log.warn("CreatePickupQr: Already exists", { reqId, branchId });
      return res.status(400).json({ success: false, message: "Pickup QR already exists for this branch" });
    }

    const qrCode = uuidv4();

    const insertResult = await pool.query(
      `INSERT INTO qr_codes (qr_code, qr_type, branch_id, table_no)
       VALUES ($1, 'pickup', $2, NULL)
       RETURNING *`,
      [qrCode, branchId]
    );

    const fullUrl = `https://www.swiftgo/online-Order?qrCode=${qrCode}`;

    log.qr.created('pickup', branchId, { reqId, customerId, qrCode });

    res.status(201).json({ 
      success: true, 
      qr: insertResult.rows[0],
      url: fullUrl
    });

  } catch (err) {
    log.error("CreatePickupQr: Failed", { 
      reqId, 
      customerId,
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ***************************************************************************************
 *                             F E T C H   P I C K U P   Q R                           *
 *************************************************************************************** */

export const fetchPickupQr = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("FetchPickupQr: Missing branchId");
      return res.status(400).json({ success: false, message: "branchId required" });
    }

    const branchCheck = await pool.query(
      `SELECT b.branch_id 
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("FetchPickupQr: Branch not found or forbidden", { customerId, branchId });
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    const qrCheck = await pool.query(
      "SELECT qr_code FROM qr_codes WHERE branch_id = $1 AND qr_type = 'pickup'",
      [branchId]
    );

    if (qrCheck.rows.length === 0) {
      log.debug("FetchPickupQr: QR not found", { branchId });
      return res.status(404).json({ success: false, message: "Pickup QR not found for this branch" });
    }

    const qrCode = qrCheck.rows[0].qr_code;
    const fullUrl = `https://www.swiftgo/online-Order?qrCode=${qrCode}`;

    log.debug("FetchPickupQr: Success", { customerId, branchId });

    res.status(200).json({ 
      success: true, 
      qrUrl: fullUrl 
    });

  } catch (err) {
    log.error("FetchPickupQr: Failed", { 
      customerId,
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};


/* ***************************************************************************************
 *                             D E L E T E   P I C K U P   Q R                         *
 *************************************************************************************** */

export const deletePickupQr = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("DeletePickupQr: Missing branchId", { reqId });
      return res.status(400).json({ success: false, message: "branchId required" });
    }

    const branchCheck = await pool.query(
      `SELECT b.branch_id 
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("DeletePickupQr: Branch not found or forbidden", { reqId, customerId, branchId });
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    const deleteResult = await pool.query(
      "DELETE FROM qr_codes WHERE branch_id = $1 AND qr_type = 'pickup' RETURNING *",
      [branchId]
    );

    if (deleteResult.rows.length === 0) {
      log.warn("DeletePickupQr: QR not found", { reqId, branchId });
      return res.status(404).json({ success: false, message: "Pickup QR not found for this branch" });
    }

    log.qr.deleted('pickup', deleteResult.rows[0].qr_code, { reqId, customerId, branchId });

    res.json({ success: true, message: "Pickup QR deleted successfully" });

  } catch (err) {
    log.error("DeletePickupQr: Failed", { 
      reqId, 
      customerId,
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};


/* ***************************************************************************************
 *                             C R E A T E   T A B L E   Q R                         *
 *************************************************************************************** */

export const createTableQr = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId, tableNo } = req.body;

    if (!branchId || !tableNo) {
      log.debug("CreateTableQr: Missing required fields", { reqId });
      return res.status(400).json({ success: false, message: "branchId and tableNo are required" });
    }

    const branchCheck = await pool.query(
      `SELECT b.branch_id
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("CreateTableQr: Branch not found or forbidden", { reqId, customerId, branchId });
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    const tableCheck = await pool.query(
      `SELECT * FROM qr_codes 
       WHERE branch_id = $1 AND table_no = $2 AND qr_type = 'table'`,
      [branchId, tableNo]
    );

    if (tableCheck.rows.length > 0) {
      log.warn("CreateTableQr: Table already exists", { reqId, branchId, tableNo });
      return res.status(400).json({
        success: false,
        message: `Table ${tableNo} already exists for this branch`,
      });
    }

    const qrCode = uuidv4();

    const insertResult = await pool.query(
      `INSERT INTO qr_codes (qr_code, qr_type, branch_id, table_no)
       VALUES ($1, 'table', $2, $3)
       RETURNING *`,
      [qrCode, branchId, tableNo]
    );

    const fullUrl = `https://www.swiftgo/online-Order?qrCode=${qrCode}`;

    log.qr.created('table', branchId, { reqId, customerId, tableNo, qrCode });

    res.status(201).json({
      success: true,
      table: insertResult.rows[0],
      url: fullUrl,
      message: "Table QR created successfully",
    });

  } catch (err) {
    log.error("CreateTableQr: Failed", { 
      reqId, 
      customerId,
      branchId: req.body?.branchId,
      tableNo: req.body?.tableNo,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ***************************************************************************************
 *                             F E T C H   T A B L E   Q R                           *
 *************************************************************************************** */

export const fetchTableQr = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.debug("FetchTableQr: Missing branchId");
      return res.status(400).json({ success: false, message: "branchId required" });
    }

    const branchCheck = await pool.query(
      `SELECT b.branch_id 
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("FetchTableQr: Branch not found or forbidden", { customerId, branchId });
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    const qrCheck = await pool.query(
      "SELECT qr_code, table_no FROM qr_codes WHERE branch_id = $1 AND qr_type = 'table' ORDER BY table_no ASC",
      [branchId]
    );

    if (qrCheck.rows.length === 0) {
      log.debug("FetchTableQr: No tables found", { branchId });
      return res.status(200).json({ 
        success: true, 
        tables: [],
        message: "No tables found"
      });
    }

    const tables = qrCheck.rows.map((row) => {
      const fullUrl = `https://www.swiftgo/online-Order?qrCode=${row.qr_code}`;
      return {
        tableNo: row.table_no,
        qrUrl: fullUrl,
        qrCode: row.qr_code
      };
    });

    log.debug("FetchTableQr: Success", { customerId, branchId, count: tables.length });

    res.status(200).json({ 
      success: true, 
      tables: tables,
      totalTables: tables.length
    });

  } catch (err) {
    log.error("FetchTableQr: Failed", { 
      customerId,
      branchId: req.body?.branchId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error", error: err.message });
  }
};

/* ***************************************************************************************
 *                             D E L E T E   T A B L E   Q R                         *
 *************************************************************************************** */

export const deleteTableQr = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { branchId, tableNo } = req.body;

    if (!branchId || !tableNo) {
      log.debug("DeleteTableQr: Missing required fields", { reqId });
      return res.status(400).json({ success: false, message: "branchId and tableNo required" });
    }

    const branchCheck = await pool.query(
      `SELECT b.branch_id 
       FROM branches b
       JOIN businesses bs ON b.business_id = bs.business_id
       WHERE b.branch_id = $1 AND bs.customer_id = $2`,
      [branchId, customerId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("DeleteTableQr: Branch not found or forbidden", { reqId, customerId, branchId });
      return res.status(403).json({ success: false, message: "Branch not found for this customer" });
    }

    const deleteResult = await pool.query(
      `DELETE FROM qr_codes
       WHERE branch_id = $1 AND table_no = $2 AND qr_type = 'table'
       RETURNING *`,
      [branchId, tableNo]
    );

    if (deleteResult.rows.length === 0) {
      log.warn("DeleteTableQr: Table not found", { reqId, branchId, tableNo });
      return res.status(404).json({ success: false, message: "Table QR not found" });
    }

    log.qr.deleted('table', deleteResult.rows[0].qr_code, { 
      reqId, 
      customerId, 
      branchId, 
      tableNo 
    });

    res.status(200).json({ success: true, message: "Table QR deleted successfully" });

  } catch (err) {
    log.error("DeleteTableQr: Failed", { 
      reqId, 
      customerId,
      branchId: req.body?.branchId,
      tableNo: req.body?.tableNo,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};


/* ***************************************************************************************
 *                       F O O D   C O U R T   T A B L E   Q R                         *
 *************************************************************************************** */

export const createFoodCourtTableQr = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { businessId, tableNo } = req.body;

    if (!businessId || !tableNo) {
      log.debug("CreateFoodCourtTableQr: Missing required fields", { reqId });
      return res.status(400).json({
        success: false,
        message: "businessId and tableNo are required",
      });
    }

    const businessCheck = await pool.query(
      `SELECT business_id 
       FROM businesses 
       WHERE business_id = $1 AND customer_id = $2`,
      [businessId, customerId]
    );

    if (businessCheck.rows.length === 0) {
      log.warn("CreateFoodCourtTableQr: Business not found or forbidden", { 
        reqId, 
        customerId, 
        businessId 
      });
      return res.status(403).json({
        success: false,
        message: "Business not found for this customer",
      });
    }

    const qrCode = uuidv4();

    const insertResult = await pool.query(
      `INSERT INTO qr_codes (qr_code, qr_type, business_id, branch_id, table_no)
       VALUES ($1, 'table', $2, NULL, $3)
       RETURNING *`,
      [qrCode, businessId, tableNo]
    );

    log.qr.created('foodcourt_table', businessId, { 
      reqId, 
      customerId, 
      businessId, 
      tableNo, 
      qrCode 
    });

    res.status(201).json({
      success: true,
      table: insertResult.rows[0],
      message: "Food Court Table QR created successfully",
    });
  } catch (err) {
    log.error("CreateFoodCourtTableQr: Failed", { 
      reqId, 
      customerId,
      businessId: req.body?.businessId,
      tableNo: req.body?.tableNo,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ***************************************************************************************
 *                       F O O D   C O U R T   F E T C H    T A B L E   Q R            *
 *************************************************************************************** */

export const fetchBusinessQr = async (req, res) => {
  const customerId = req.admin?.customer_id;
  
  try {
    const { businessId } = req.body;

    if (!businessId) {
      log.debug("FetchBusinessQr: Missing businessId");
      return res.status(400).json({ success: false, message: "businessId required" });
    }

    const businessCheck = await pool.query(
      `SELECT business_id 
       FROM businesses 
       WHERE business_id = $1 AND customer_id = $2`,
      [businessId, customerId]
    );

    if (businessCheck.rows.length === 0) {
      log.warn("FetchBusinessQr: Business not found or forbidden", { customerId, businessId });
      return res.status(403).json({ success: false, message: "Business not found for this customer" });
    }

    const qrCheck = await pool.query(
      "SELECT qr_code, table_no FROM qr_codes WHERE business_id = $1 AND qr_type = 'table' ORDER BY table_no ASC",
      [businessId]
    );

    if (qrCheck.rows.length === 0) {
      log.debug("FetchBusinessQr: No tables found", { businessId });
      return res.status(200).json({ 
        success: true, 
        tables: [],
        message: "No tables found"
      });
    }

    const tables = qrCheck.rows.map((row) => {
      const fullUrl = `https://www.swiftgo/online-Order?qrCode=${row.qr_code}`;
      return {
        tableNo: row.table_no,
        qrUrl: fullUrl,
        qrCode: row.qr_code
      };
    });

    log.debug("FetchBusinessQr: Success", { customerId, businessId, count: tables.length });

    res.status(200).json({ 
      success: true, 
      tables: tables,
      totalTables: tables.length
    });

  } catch (err) {
    log.error("FetchBusinessQr: Failed", { 
      customerId,
      businessId: req.body?.businessId,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ success: false, message: "Server error", error: err.message });
  }
};

/* ***************************************************************************************
 *                       F O O D   C O U R T   D E L E T E    T A B L E   Q R          *
 *************************************************************************************** */

export const deleteFoodCourtTableQr = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const { businessId, tableNo } = req.body;

    if (!businessId || !tableNo) {
      log.debug("DeleteFoodCourtTableQr: Missing required fields", { reqId });
      return res.status(400).json({ 
        success: false, 
        message: "businessId and tableNo are required" 
      });
    }

    const businessCheck = await pool.query(
      `SELECT business_id 
       FROM businesses 
       WHERE business_id = $1 AND customer_id = $2`,
      [businessId, customerId]
    );

    if (businessCheck.rows.length === 0) {
      log.warn("DeleteFoodCourtTableQr: Business not found or forbidden", { 
        reqId, 
        customerId, 
        businessId 
      });
      return res.status(403).json({ 
        success: false, 
        message: "Business not found for this customer" 
      });
    }

    const deleteResult = await pool.query(
      "DELETE FROM qr_codes WHERE business_id = $1 AND table_no = $2 AND qr_type = 'table' RETURNING *",
      [businessId, tableNo]
    );

    if (deleteResult.rows.length === 0) {
      log.warn("DeleteFoodCourtTableQr: Table not found", { reqId, businessId, tableNo });
      return res.status(404).json({ 
        success: false, 
        message: `Table ${tableNo} not found for this business` 
      });
    }

    log.qr.deleted('foodcourt_table', deleteResult.rows[0].qr_code, { 
      reqId, 
      customerId, 
      businessId, 
      tableNo 
    });

    res.status(200).json({ 
      success: true, 
      message: `Table ${tableNo} deleted successfully`,
      deletedTable: deleteResult.rows[0]
    });

  } catch (err) {
    log.error("DeleteFoodCourtTableQr: Failed", { 
      reqId, 
      customerId,
      businessId: req.body?.businessId,
      tableNo: req.body?.tableNo,
      error: err.message, 
      stack: err.stack 
    });
    res.status(500).json({ 
      success: false, 
      message: "Server error", 
      error: err.message 
    });
  }
};

// import { v4 as uuidv4 } from "uuid";
// import crypto from "crypto";
// import pool from "../data-source.js";
// import logger from "../utility/winston-log-bussiness.js";

// /* ***************************************************************************************
//  *                             C R E A T E   P I C K U P   Q R                         *
//  *************************************************************************************** */

// export const createPickupQr = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId } = req.body;

//     if (!branchId) {
//       logger.warn("CreatePickupQr: Validation failed");
//       return res.status(400).json({ success: false, message: "branchId required" });
//     }

//     const branchCheck = await pool.query(
//       `SELECT b.branch_id 
//        FROM branches b
//        JOIN businesses bs ON b.business_id = bs.business_id
//        WHERE b.branch_id = $1 AND bs.customer_id = $2`,
//       [branchId, customerId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("CreatePickupQr: Resource not found");
//       return res.status(403).json({ success: false, message: "Branch not found for this customer" });
//     }

//     const pickupCheck = await pool.query(
//       "SELECT * FROM qr_codes WHERE branch_id = $1 AND qr_type = 'pickup'",
//       [branchId]
//     );

//     if (pickupCheck.rows.length > 0) {
//       logger.warn("CreatePickupQr: Conflict");
//       return res.status(400).json({ success: false, message: "Pickup QR already exists for this branch" });
//     }

//     const qrCode = uuidv4();

//     const insertResult = await pool.query(
//       `INSERT INTO qr_codes (qr_code, qr_type, branch_id, table_no)
//        VALUES ($1, 'pickup', $2, NULL)
//        RETURNING *`,
//       [qrCode, branchId]
//     );

//     const fullUrl = `https://www.swiftgo/online-Order?qrCode=${qrCode}`;

//     logger.info("CreatePickupQr: Success", {
//       reqId,
//       userId: customerId,
//       branchId,
//       qrId: insertResult.rows[0]?.qr_code
//     });

//     res.status(201).json({ 
//       success: true, 
//       qr: insertResult.rows[0],
//       url: fullUrl
//     });

//   } catch (err) {
//     logger.error("CreatePickupQr: Failed", { reqId, error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };

// /* ***************************************************************************************
//  *                             F E T C H   P I C K U P   Q R                           *
//  *************************************************************************************** */

// export const fetchPickupQr = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId } = req.body;

//     if (!branchId) {
//       logger.warn("FetchPickupQr: Validation failed");
//       return res.status(400).json({ success: false, message: "branchId required" });
//     }

//     const branchCheck = await pool.query(
//       `SELECT b.branch_id 
//        FROM branches b
//        JOIN businesses bs ON b.business_id = bs.business_id
//        WHERE b.branch_id = $1 AND bs.customer_id = $2`,
//       [branchId, customerId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("FetchPickupQr: Resource not found");
//       return res.status(403).json({ success: false, message: "Branch not found for this customer" });
//     }

//     const qrCheck = await pool.query(
//       "SELECT qr_code FROM qr_codes WHERE branch_id = $1 AND qr_type = 'pickup'",
//       [branchId]
//     );

//     if (qrCheck.rows.length === 0) {
//       logger.warn("FetchPickupQr: Resource not found");
//       return res.status(404).json({ success: false, message: "Pickup QR not found for this branch" });
//     }

//     const qrCode = qrCheck.rows[0].qr_code;
//     const fullUrl = `https://www.swiftgo/online-Order?qrCode=${qrCode}`;

//     logger.info("FetchPickupQr: Success", {
//       userId: customerId,
//       branchId
//     });

//     res.status(200).json({ 
//       success: true, 
//       qrUrl: fullUrl 
//     });

//   } catch (err) {
//     logger.error("FetchPickupQr: Failed", { error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };


// /* ***************************************************************************************
//  *                             D E L E T E   P I C K U P   Q R                         *
//  *************************************************************************************** */

// export const deletePickupQr = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId } = req.body;

//     if (!branchId) {
//       logger.warn("DeletePickupQr: Validation failed");
//       return res.status(400).json({ success: false, message: "branchId required" });
//     }

//     const branchCheck = await pool.query(
//       `SELECT b.branch_id 
//        FROM branches b
//        JOIN businesses bs ON b.business_id = bs.business_id
//        WHERE b.branch_id = $1 AND bs.customer_id = $2`,
//       [branchId, customerId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("DeletePickupQr: Resource not found");
//       return res.status(403).json({ success: false, message: "Branch not found for this customer" });
//     }

//     const deleteResult = await pool.query(
//       "DELETE FROM qr_codes WHERE branch_id = $1 AND qr_type = 'pickup' RETURNING *",
//       [branchId]
//     );

//     if (deleteResult.rows.length === 0) {
//       logger.warn("DeletePickupQr: Resource not found");
//       return res.status(404).json({ success: false, message: "Pickup QR not found for this branch" });
//     }

//     logger.info("DeletePickupQr: Success", {
//       reqId,
//       userId: customerId,
//       branchId
//     });

//     res.json({ success: true, message: "Pickup QR deleted successfully" });

//   } catch (err) {
//     logger.error("DeletePickupQr: Failed", { reqId, error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };


// /* ***************************************************************************************
//  *                             C R E A T E   T A B L E   Q R                         *
//  *************************************************************************************** */

// export const createTableQr = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId, tableNo } = req.body;

//     if (!branchId || !tableNo) {
//       logger.warn("CreateTableQr: Validation failed");
//       return res.status(400).json({ success: false, message: "branchId and tableNo are required" });
//     }

//     const branchCheck = await pool.query(
//       `SELECT b.branch_id
//        FROM branches b
//        JOIN businesses bs ON b.business_id = bs.business_id
//        WHERE b.branch_id = $1 AND bs.customer_id = $2`,
//       [branchId, customerId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("CreateTableQr: Resource not found");
//       return res.status(403).json({ success: false, message: "Branch not found for this customer" });
//     }

//     const tableCheck = await pool.query(
//       `SELECT * FROM qr_codes 
//        WHERE branch_id = $1 AND table_no = $2 AND qr_type = 'table'`,
//       [branchId, tableNo]
//     );

//     if (tableCheck.rows.length > 0) {
//       logger.warn("CreateTableQr: Conflict");
//       return res.status(400).json({
//         success: false,
//         message: `Table ${tableNo} already exists for this branch`,
//       });
//     }

//     const qrCode = uuidv4();

//     const insertResult = await pool.query(
//       `INSERT INTO qr_codes (qr_code, qr_type, branch_id, table_no)
//        VALUES ($1, 'table', $2, $3)
//        RETURNING *`,
//       [qrCode, branchId, tableNo]
//     );

//     const fullUrl = `https://www.swiftgo/online-Order?qrCode=${qrCode}`;

//     logger.info("CreateTableQr: Success", {
//       reqId,
//       userId: customerId,
//       branchId,
//       tableNo
//     });

//     return res.status(201).json({
//       success: true,
//       table: insertResult.rows[0],
//       url: fullUrl
//     });

//   } catch (err) {
//     logger.error("CreateTableQr: Failed", { reqId, error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };


// /* ***************************************************************************************
//  *                             F E T C H   T A B L E   Q R s                         *
//  *************************************************************************************** */

// export const fetchDiningTableQRs = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId } = req.body;

//     if (!branchId) {
//       logger.warn("FetchDiningTableQRs: Validation failed");
//       return res.status(400).json({ success: false, message: "branchId required" });
//     }

//     const branchCheck = await pool.query(
//       `SELECT b.branch_id
//        FROM branches b
//        JOIN businesses bs ON b.business_id = bs.business_id
//        WHERE b.branch_id = $1 AND bs.customer_id = $2`,
//       [branchId, customerId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("FetchDiningTableQRs: Resource not found");
//       return res.status(403).json({ success: false, message: "Branch not found for this customer" });
//     }

//     const tableQRRes = await pool.query(
//       `SELECT qr_code, table_no 
//        FROM qr_codes 
//        WHERE branch_id = $1 AND qr_type = 'table' 
//        ORDER BY table_no`,
//       [branchId]
//     );

//     const tables = tableQRRes.rows.map(row => ({
//       tableNo: row.table_no,
//       qrUrl: `https://www.swiftgo/online-Order?qrCode=${row.qr_code}`
//     }));

//     logger.info("FetchDiningTableQRs: Success", {
//       userId: customerId,
//       branchId,
//       count: tables.length
//     });

//     res.status(200).json({ success: true, tables });

//   } catch (err) {
//     logger.error("FetchDiningTableQRs: Failed", { error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };


// /* ***************************************************************************************
//  *                             D E L E T E   T A B L E   Q R                         *
//  *************************************************************************************** */

// export const deleteTableQr = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId, tableNo } = req.body;

//     if (!branchId || !tableNo) {
//       logger.warn("DeleteTableQr: Validation failed");
//       return res.status(400).json({ success: false, message: "branchId and tableNo required" });
//     }

//     const branchCheck = await pool.query(
//       `SELECT b.branch_id 
//        FROM branches b
//        JOIN businesses bs ON b.business_id = bs.business_id
//        WHERE b.branch_id = $1 AND bs.customer_id = $2`,
//       [branchId, customerId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("DeleteTableQr: Resource not found");
//       return res.status(403).json({ success: false, message: "Branch not found for this customer" });
//     }

//     const deleteResult = await pool.query(
//       `DELETE FROM qr_codes
//        WHERE branch_id = $1 AND table_no = $2 AND qr_type = 'table'
//        RETURNING *`,
//       [branchId, tableNo]
//     );

//     if (deleteResult.rows.length === 0) {
//       logger.warn("DeleteTableQr: Resource not found");
//       return res.status(404).json({ success: false, message: "Table QR not found" });
//     }

//     logger.info("DeleteTableQr: Success", {
//       reqId,
//       userId: customerId,
//       branchId,
//       tableNo
//     });

//     res.status(200).json({ success: true, message: "Table QR deleted successfully" });

//   } catch (err) {
//     logger.error("DeleteTableQr: Failed", { reqId, error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };


// /* ***************************************************************************************
//  *                       F O O D   C O U R T   T A B L E   Q R                         *
//  *************************************************************************************** */

// export const createFoodCourtTableQr = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const customerId = req.admin.customer_id;
//     const { businessId, tableNo } = req.body;

//     if (!businessId || !tableNo) {
//       logger.warn("CreateFoodCourtTableQr: Validation failed");
//       return res.status(400).json({
//         success: false,
//         message: "businessId and tableNo are required",
//       });
//     }

//     const businessCheck = await pool.query(
//       `SELECT business_id 
//        FROM businesses 
//        WHERE business_id = $1 AND customer_id = $2`,
//       [businessId, customerId]
//     );

//     if (businessCheck.rows.length === 0) {
//       logger.warn("CreateFoodCourtTableQr: Resource not found");
//       return res.status(403).json({
//         success: false,
//         message: "Business not found for this customer",
//       });
//     }

//     const qrCode = uuidv4();

//     const insertResult = await pool.query(
//       `INSERT INTO qr_codes (qr_code, qr_type, business_id, branch_id, table_no)
//        VALUES ($1, 'table', $2, NULL, $3)
//        RETURNING *`,
//       [qrCode, businessId, tableNo]
//     );

//     logger.info("CreateFoodCourtTableQr: Success", {
//       reqId,
//       userId: customerId,
//       businessId,
//       tableNo
//     });

//     res.status(201).json({
//       success: true,
//       table: insertResult.rows[0],
//       message: "Food Court Table QR created successfully",
//     });
//   } catch (err) {
//     logger.error("CreateFoodCourtTableQr: Failed", { reqId, error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };

// /* ***************************************************************************************
//  *                       F O O D   C O U R T   F E T C H    T A B L E   Q R            *
//  *************************************************************************************** */

// export const fetchBusinessQr = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;
//     const { businessId } = req.body;

//     if (!businessId) {
//       logger.warn("FetchBusinessQr: Validation failed");
//       return res.status(400).json({ success: false, message: "businessId required" });
//     }

//     const businessCheck = await pool.query(
//       `SELECT business_id 
//        FROM businesses 
//        WHERE business_id = $1 AND customer_id = $2`,
//       [businessId, customerId]
//     );

//     if (businessCheck.rows.length === 0) {
//       logger.warn("FetchBusinessQr: Resource not found");
//       return res.status(403).json({ success: false, message: "Business not found for this customer" });
//     }

//     const qrCheck = await pool.query(
//       "SELECT qr_code, table_no FROM qr_codes WHERE business_id = $1 AND qr_type = 'table' ORDER BY table_no ASC",
//       [businessId]
//     );

//     if (qrCheck.rows.length === 0) {
//       logger.info("FetchBusinessQr: Success", {
//         userId: customerId,
//         businessId,
//         count: 0
//       });
//       return res.status(200).json({ 
//         success: true, 
//         tables: [],
//         message: "No tables found"
//       });
//     }

//     const tables = qrCheck.rows.map((row) => {
//       const fullUrl = `https://www.swiftgo/online-Order?qrCode=${row.qr_code}`;
//       return {
//         tableNo: row.table_no,
//         qrUrl: fullUrl,
//         qrCode: row.qr_code
//       };
//     });

//     logger.info("FetchBusinessQr: Success", {
//       userId: customerId,
//       businessId,
//       count: tables.length
//     });

//     res.status(200).json({ 
//       success: true, 
//       tables: tables,
//       totalTables: tables.length
//     });

//   } catch (err) {
//     logger.error("FetchBusinessQr: Failed", { error: err.message, stack: err.stack });
//     res.status(500).json({ success: false, message: "Server error", error: err.message });
//   }
// };

// /* ***************************************************************************************
//  *                       F O O D   C O U R T   D E L E T E    T A B L E   Q R          *
//  *************************************************************************************** */

// export const deleteFoodCourtTableQr = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const customerId = req.admin.customer_id;
//     const { businessId, tableNo } = req.body;

//     if (!businessId || !tableNo) {
//       logger.warn("DeleteFoodCourtTableQr: Validation failed");
//       return res.status(400).json({ 
//         success: false, 
//         message: "businessId and tableNo are required" 
//       });
//     }

//     const businessCheck = await pool.query(
//       `SELECT business_id 
//        FROM businesses 
//        WHERE business_id = $1 AND customer_id = $2`,
//       [businessId, customerId]
//     );

//     if (businessCheck.rows.length === 0) {
//       logger.warn("DeleteFoodCourtTableQr: Resource not found");
//       return res.status(403).json({ 
//         success: false, 
//         message: "Business not found for this customer" 
//       });
//     }

//     const deleteResult = await pool.query(
//       "DELETE FROM qr_codes WHERE business_id = $1 AND table_no = $2 AND qr_type = 'table' RETURNING *",
//       [businessId, tableNo]
//     );

//     if (deleteResult.rows.length === 0) {
//       logger.warn("DeleteFoodCourtTableQr: Resource not found");
//       return res.status(404).json({ 
//         success: false, 
//         message: `Table ${tableNo} not found for this business` 
//       });
//     }

//     logger.info("DeleteFoodCourtTableQr: Success", {
//       reqId,
//       userId: customerId,
//       businessId,
//       tableNo
//     });

//     res.status(200).json({ 
//       success: true, 
//       message: `Table ${tableNo} deleted successfully`,
//       deletedTable: deleteResult.rows[0]
//     });

//   } catch (err) {
//     logger.error("DeleteFoodCourtTableQr: Failed", { reqId, error: err.message, stack: err.stack });
//     res.status(500).json({ 
//       success: false, 
//       message: "Server error", 
//       error: err.message 
//     });
//   }
// };
