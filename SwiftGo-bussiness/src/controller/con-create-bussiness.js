import pool from "../data-source.js";
import dotenv from "dotenv";
import AdminCart from "../models/mod-admincart.js";
dotenv.config();
import { generateBusinessId, generateBranchId } from "../logic/create-ids.js";
import { log } from "../utility/winston-log-bussiness.js";
import crypto from "crypto";

/********************************************************************
 *                                                             
 *                 CREATE BUSINESS                              
 *                                                             
 ********************************************************************/
export const createBusiness = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;
  
  try {
    const {
      businessName,
      businessUsername,
      businessDescription,
      email,
      phoneNo,
      website,
    } = req.body;

    if (!customerId) {
      log.warn("CreateBusiness: Unauthorized", { reqId });
      return res.status(401).json({ error: "Unauthorized: Missing customer info" });
    }

    if (!businessName || !businessUsername || !email || !phoneNo) {
      log.debug("CreateBusiness: Missing required fields", { reqId, customerId });
      return res.status(400).json({
        message: "Required business details are missing",
      });
    }

    const userResult = await pool.query(
      `SELECT name, username, business_type FROM users WHERE customer_id = $1`,
      [customerId]
    );
    
    if (userResult.rows.length === 0) {
      log.warn("CreateBusiness: Customer not found", { reqId, customerId });
      return res.status(404).json({ error: "Customer not found" });
    }

    const { name: customerName, username, business_type } = userResult.rows[0];

    const result = await pool.query(
      `SELECT business_id FROM businesses WHERE customer_id = $1`,
      [customerId]
    );
    const existingIds = result.rows.map(r => r.business_id);

    let business_id;
    let inserted = false;
    let attempts = 0;

    while (!inserted && attempts < 5) {
      business_id = generateBusinessId(
        business_type,
        businessName,
        customerName,
        username,
        existingIds
      );

      try {
        const created_at = new Date();
        const updated_at = created_at;

        const insertResult = await pool.query(
          `INSERT INTO businesses
            (customer_id, business_id, business_name, business_username, business_description,
             logo_path, email, phone_no, website, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [
            customerId,
            business_id,
            businessName,
            businessUsername,
            businessDescription || null,
            null,
            email,
            phoneNo,
            website || null,
            created_at,
            updated_at
          ]
        );

        inserted = true;
        
        log.business.created(insertResult.rows[0].business_id, {
          reqId,
          customerId,
          businessName
        });
        
        return res.status(201).json({
          message: "Business created successfully",
          business: insertResult.rows[0]
        });

      } catch (err) {
        if (err.code === "23505") {
          attempts++;
          log.debug("CreateBusiness: ID collision, retrying", { reqId, attempt: attempts });
        } else {
          throw err;
        }
      }
    }

    if (!inserted) {
      log.error("CreateBusiness: Failed to generate unique ID", { reqId, customerId });
      return res.status(500).json({
        error: "Failed to generate unique business_id after multiple attempts"
      });
    }

  } catch (err) {
    log.error("CreateBusiness: Server error", {
      reqId,
      customerId,
      error: err.message,
      stack: err.stack
    });
    res.status(500).json({ error: err.message });
  }
};

/********************************************************************
 *                                                             
 *                 CREATE BRANCH                                
 *                                                             
 ********************************************************************/
export const createBranch = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const customerId = req.admin?.customer_id;

  try {
    const {
      business_id,
      branch_name,
      address,
      city,
      state,
      pincode,
      phone_no,
      email,
      opening_time,
      closing_time,
    } = req.body;

    if (!business_id || !branch_name || !address) {
      log.debug("CreateBranch: Missing required fields", { reqId, customerId });
      return res.status(400).json({
        message: "Required branch details are missing",
      });
    }

    const businessCheck = await pool.query(
      `SELECT business_name FROM businesses 
       WHERE business_id = $1 AND customer_id = $2`,
      [business_id, customerId]
    );

    if (businessCheck.rowCount === 0) {
      log.warn("CreateBranch: Forbidden access", { reqId, customerId, business_id });
      return res.status(403).json({
        message: "This business does not belong to this customer",
      });
    }

    const subscriptionQuery = `
      SELECT allowed_branches, plan_type
      FROM subscriptions
      WHERE customer_id = $1
        AND status IN ('ACTIVE', 'TRIAL')
      ORDER BY created_at DESC
      LIMIT 1
    `;

    const subscriptionResult = await pool.query(subscriptionQuery, [customerId]);

    if (subscriptionResult.rowCount === 0) {
      log.warn("CreateBranch: No active subscription", { reqId, customerId });
      return res.status(403).json({
        message: "No active subscription found. Please subscribe to create branches.",
        code: "NO_SUBSCRIPTION"
      });
    }

    const { allowed_branches, plan_type } = subscriptionResult.rows[0];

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

    if (!canCreate) {
      log.warn("CreateBranch: Branch limit reached", {
        reqId,
        customerId,
        plan_type,
        allowed_branches,
        currentBranches
      });
      return res.status(403).json({
        message: `Branch limit reached. Your ${plan_type} plan allows only ${allowed_branches} branch(es). Upgrade to create more.`,
        code: "BRANCH_LIMIT_REACHED",
        currentBranches,
        allowedBranches: allowed_branches,
        planType: plan_type
      });
    }

    const seqResult = await pool.query(
      "SELECT COUNT(*) AS branch_count FROM branches WHERE business_id = $1",
      [business_id]
    );
    const sequenceNo = String(seqResult.rows[0].branch_count + 1).padStart(3, "0");

    const branch_id = generateBranchId(
      branch_name,
      city,
      state,
      sequenceNo,
      pincode
    );

    const opening_hours = `${opening_time} - ${closing_time}`;

    const insertResult = await pool.query(
      `INSERT INTO branches
        (branch_id, business_id, branch_name, address, city, state, pincode, 
         phone_no, email, opening_hours, image_path, branch_status, 
         is_gst_registered, gst_number, gst_rate, is_fssai_registered, 
         fssai_license_no, fssai_expiry_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        branch_id,
        business_id,
        branch_name,
        address,
        city,
        state,
        pincode,
        phone_no,
        email,
        opening_hours,
        null,
        'close',
        false,
        null,
        null,
        false,
        null,
        null,
      ]
    );

    const newBranch = insertResult.rows[0];

    await pool.query(
      `INSERT INTO branch_counter (branch_id, counter_date, token_no, walkin_no)
       VALUES ($1, CURRENT_DATE, '0', '0')
       ON CONFLICT (branch_id) DO NOTHING`,
      [branch_id]
    );

    const currentYear = new Date().getFullYear();

await pool.query(
  `INSERT INTO branch_bill_inv_docs (
    id, branch_id, doc_type, prefix, start_no, end_no, chunk_size, gst
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [crypto.randomUUID(), branch_id, 'INVOICE', `INV-${currentYear}`, 0, 500, 501, false]
);
    await AdminCart.create({
      branchId: branch_id,
      adminId: customerId,
      items: [],
      lastModifiedBy: customerId
    });

    const businessResult = await pool.query(
      `SELECT business_id FROM businesses WHERE customer_id = $1`,
      [customerId]
    );
    const userBusinessIds = businessResult.rows.map(r => r.business_id);

    const totalBranchesResult = await pool.query(
      `SELECT COUNT(*) AS total_branches FROM branches WHERE business_id = ANY($1)`,
      [userBusinessIds]
    );
    const totalBranches = Number(totalBranchesResult.rows[0].total_branches);

    if (totalBranches === 1) {
      const defaultResult = await pool.query(
        `SELECT * FROM user_defaults WHERE customer_id = $1`,
        [customerId]
      );

      if (defaultResult.rows.length === 0) {
        await pool.query(
          `INSERT INTO user_defaults (customer_id, business_id, branch_id)
           VALUES ($1, $2, $3)`,
          [customerId, business_id, branch_id]
        );
      } else if (!defaultResult.rows[0].branch_id) {
        await pool.query(
          `UPDATE user_defaults
           SET business_id = $1, branch_id = $2
           WHERE customer_id = $3`,
          [business_id, branch_id, customerId]
        );
      }
    }

    log.branch.created(branch_id, business_id, {
      reqId,
      customerId,
      branch_name
    });

    return res.status(201).json({
      message: "Branch created successfully",
      branch: newBranch,
      subscriptionInfo: {
        currentBranches: currentBranches + 1,
        allowedBranches: allowed_branches === -1 ? "Unlimited" : allowed_branches,
        planType: plan_type
      }
    });

  } catch (err) {
    log.error("CreateBranch: Server error", {
      reqId,
      customerId,
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({
      message: "Unable to create branch at this time",
      error: err.message
    });
  }
};
// import pool from "../data-source.js";
// import dotenv from "dotenv";
// import AdminCart from "../models/mod-admincart.js";
// dotenv.config();
// import { generateBusinessId, generateBranchId } from "../logic/create-ids.js";
// import logger from "../utility/winston-log-bussiness.js";
// import crypto from "crypto";

// /********************************************************************
//  *                                                             
//  *                 CREATE BUSINESS                              
//  *                                                             
//  ********************************************************************/
// export const createBusiness = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const {
//       businessName,
//       businessUsername,
//       businessDescription,
//       email,
//       phoneNo,
//       website,
//     } = req.body;

//     const customer_id = req.admin.customer_id;
//     if (!customer_id) {
//       logger.warn("CreateBusiness: Unauthorized", {
//         reqId
//       });
//       return res.status(401).json({ error: "Unauthorized: Missing customer info" });
//     }

//     if (!businessName || !businessUsername || !email || !phoneNo) {
//       logger.warn("CreateBusiness: Validation failed", {
//         reqId,
//         userId: customer_id
//       });
//       return res.status(400).json({
//         message: "Required business details are missing",
//       });
//     }

//     const userResult = await pool.query(
//       `SELECT name, username, business_type FROM users WHERE customer_id = $1`,
//       [customer_id]
//     );
//     if (userResult.rows.length === 0) {
//       logger.warn("CreateBusiness: Not found", {
//         reqId,
//         userId: customer_id
//       });
//       return res.status(404).json({ error: "Customer not found" });
//     }

//     const { name: customerName, username, business_type } = userResult.rows[0];

//     const result = await pool.query(
//       `SELECT business_id FROM businesses WHERE customer_id = $1`,
//       [customer_id]
//     );
//     const existingIds = result.rows.map(r => r.business_id);

//     let business_id;
//     let inserted = false;
//     let attempts = 0;

//     while (!inserted && attempts < 5) {
//       business_id = generateBusinessId(
//         business_type,
//         businessName,
//         customerName,
//         username,
//         existingIds
//       );

//       try {
//         const created_at = new Date();
//         const updated_at = created_at;

//         const insertResult = await pool.query(
//           `INSERT INTO businesses
//             (customer_id, business_id, business_name, business_username, business_description,
//              logo_path, email, phone_no, website, created_at, updated_at)
//            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
//            RETURNING *`,
//           [
//             customer_id,
//             business_id,
//             businessName,
//             businessUsername,
//             businessDescription || null,
//             null, // logo_path
//             email,
//             phoneNo,
//             website || null,
//             created_at,
//             updated_at
//           ]
//         );

//         inserted = true;
//         logger.info("CreateBusiness: Success", {
//           reqId,
//           userId: customer_id,
//           business_id: insertResult.rows[0]?.business_id,
//           businessName: insertResult.rows[0]?.business_name
//         });
//         return res.status(201).json({
//           message: "Business created successfully",
//           business: insertResult.rows[0]
//         });

//       } catch (err) {
//         if (err.code === "23505") { // duplicate id
//           attempts++;
//         } else {
//           logger.error("CreateBusiness: Failed", {
//             reqId,
//             userId: customer_id,
//             error: err.message,
//             stack: err.stack
//           });
//           throw err;
//         }
//       }
//     }

//     if (!inserted) {
//       logger.warn("CreateBusiness: Conflict", {
//         reqId,
//         userId: customer_id
//       });
//       return res.status(500).json({
//         error: "Failed to generate unique business_id after multiple attempts"
//       });
//     }

//   } catch (err) {
//     logger.error("CreateBusiness: Server error", {
//       error: err.message,
//       stack: err.stack,
//       reqId
//     });
//     res.status(500).json({ error: err.message });
//   }
// };

// /********************************************************************
//  *                                                             
//  *                 CREATE BRANCH                                
//  *                                                             
//  ********************************************************************/

// export const createBranch = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const customer_id = req.admin?.customer_id;

//   try {
//     const {
//       business_id,
//       branch_name,
//       address,
//       city,
//       state,
//       pincode,
//       phone_no,
//       email,
//       opening_time,
//       closing_time,
//     } = req.body;

//     if (!business_id || !branch_name || !address) {
//       logger.warn("CreateBranch: Validation failed", {
//         reqId,
//         userId: customer_id
//       });
//       return res.status(400).json({
//         message: "Required branch details are missing",
//       });
//     }

//     const businessCheck = await pool.query(
//       `SELECT business_name FROM businesses 
//        WHERE business_id = $1 AND customer_id = $2`,
//       [business_id, customer_id]
//     );

//     if (businessCheck.rowCount === 0) {
//       logger.warn("CreateBranch: Forbidden", {
//         reqId,
//         userId: customer_id,
//         business_id
//       });
//       return res.status(403).json({
//         message: "This business does not belong to this customer",
//       });
//     }

//     const subscriptionQuery = `
//       SELECT allowed_branches, plan_type
//       FROM subscriptions
//       WHERE customer_id = $1
//         AND status IN ('ACTIVE', 'TRIAL')
//       ORDER BY created_at DESC
//       LIMIT 1
//     `;

//     const subscriptionResult = await pool.query(subscriptionQuery, [customer_id]);

//     if (subscriptionResult.rowCount === 0) {
//       logger.warn("CreateBranch: No active subscription", {
//         reqId,
//         userId: customer_id
//       });
//       return res.status(403).json({
//         message: "No active subscription found. Please subscribe to create branches.",
//         code: "NO_SUBSCRIPTION"
//       });
//     }

//     const { allowed_branches, plan_type } = subscriptionResult.rows[0];

//     const branchCountQuery = `
//       SELECT COUNT(br.branch_id)::int AS count
//       FROM branches br
//       INNER JOIN businesses bus
//         ON br.business_id = bus.business_id
//       WHERE bus.customer_id = $1
//     `;

//     const branchCountResult = await pool.query(branchCountQuery, [customer_id]);
//     const currentBranches = branchCountResult.rows[0].count;

//     const canCreate =
//       allowed_branches === -1 || currentBranches < allowed_branches;

//     if (!canCreate) {
//       logger.warn("CreateBranch: Branch limit reached", {
//         reqId,
//         userId: customer_id,
//         plan_type,
//         allowed_branches,
//         currentBranches
//       });
//       return res.status(403).json({
//         message: `Branch limit reached. Your ${plan_type} plan allows only ${allowed_branches} branch(es). Upgrade to create more.`,
//         code: "BRANCH_LIMIT_REACHED",
//         currentBranches,
//         allowedBranches: allowed_branches,
//         planType: plan_type
//       });
//     }

//     const seqResult = await pool.query(
//       "SELECT COUNT(*) AS branch_count FROM branches WHERE business_id = $1",
//       [business_id]
//     );
//     const sequenceNo = String(seqResult.rows[0].branch_count + 1).padStart(3, "0");

//     const branch_id = generateBranchId(
//       branch_name,
//       city,
//       state,
//       sequenceNo,
//       pincode
//     );

//     const opening_hours = `${opening_time} - ${closing_time}`;

//     // const insertResult = await pool.query(
//     //   `INSERT INTO branches
//     //     (branch_id, business_id, branch_name, address, city, state, pincode, 
//     //      phone_no, email, opening_hours)
//     //    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
//     //    RETURNING *`,
//     //   [
//     //     branch_id,
//     //     business_id,
//     //     branch_name,
//     //     address,
//     //     city,
//     //     state,
//     //     pincode,
//     //     phone_no,
//     //     email,
//     //     opening_hours,
//     //   ]
//     // );

    
//     const insertResult = await pool.query(
//   `INSERT INTO branches
//     (branch_id, business_id, branch_name, address, city, state, pincode, 
//      phone_no, email, opening_hours, image_path, branch_status, 
//      is_gst_registered, gst_number, gst_rate, is_fssai_registered, 
//      fssai_license_no, fssai_expiry_date)
//    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
//    RETURNING *`,
//   [
//     branch_id,
//     business_id,
//     branch_name,
//     address,
//     city,
//     state,
//     pincode,
//     phone_no,
//     email,
//     opening_hours,
//     null, // image_path
//     'close', // branch_status (default)
//     false, // is_gst_registered
//     null, // gst_number
//     null, // gst_rate
//     false, // is_fssai_registered
//     null, // fssai_license_no
//     null, // fssai_expiry_date
//   ]
// );

//     const newBranch = insertResult.rows[0];

//     await pool.query(
//       `INSERT INTO branch_counter (branch_id, counter_date, token_no, walkin_no)
//        VALUES ($1, CURRENT_DATE, '0', '0')
//        ON CONFLICT (branch_id) DO NOTHING`,
//       [branch_id]
//     );

//     // =========================================================
//     // AUTO CREATE ADMIN CART FOR NEW BRANCH
//     // =========================================================
//     await AdminCart.create({
//       branchId: branch_id,
//       adminId: customer_id,
//       items: [],
//       lastModifiedBy: customer_id
//     });

//     const businessResult = await pool.query(
//       `SELECT business_id FROM businesses WHERE customer_id = $1`,
//       [customer_id]
//     );
//     const userBusinessIds = businessResult.rows.map(r => r.business_id);

//     const totalBranchesResult = await pool.query(
//       `SELECT COUNT(*) AS total_branches FROM branches WHERE business_id = ANY($1)`,
//       [userBusinessIds]
//     );
//     const totalBranches = Number(totalBranchesResult.rows[0].total_branches);

//     if (totalBranches === 1) {
//       const defaultResult = await pool.query(
//         `SELECT * FROM user_defaults WHERE customer_id = $1`,
//         [customer_id]
//       );

//       if (defaultResult.rows.length === 0) {
//         await pool.query(
//           `INSERT INTO user_defaults (customer_id, business_id, branch_id)
//            VALUES ($1, $2, $3)`,
//           [customer_id, business_id, branch_id]
//         );
//       } else if (!defaultResult.rows[0].branch_id) {
//         await pool.query(
//           `UPDATE user_defaults
//            SET business_id = $1, branch_id = $2
//            WHERE customer_id = $3`,
//           [business_id, branch_id, customer_id]
//         );
//       }
//     }

//     logger.info("CreateBranch: Success", {
//       reqId,
//       userId: customer_id,
//       branch_id: newBranch.branch_id,
//       business_id: business_id
//     });

//     return res.status(201).json({
//       message: "Branch created successfully",
//       branch: newBranch,
//       subscriptionInfo: {
//         currentBranches: currentBranches + 1,
//         allowedBranches: allowed_branches === -1 ? "Unlimited" : allowed_branches,
//         planType: plan_type
//       }
//     });

//   } catch (err) {
//     logger.error("CreateBranch: Server error", {
//       error: err.message,
//       stack: err.stack,
//       reqId,
//       userId: customer_id
//     });
//     return res.status(500).json({
//       message: "Unable to create branch at this time",
//       error: err.message
//     });
//   }
// };

