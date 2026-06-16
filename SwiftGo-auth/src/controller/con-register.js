import { v4 as uuidv4 } from "uuid";
import bcrypt from "bcrypt";
import pool from "../data-source.js";
import redis from "../utility/redis.js";
import { log } from "../utility/winston-log-auth.js";
import dotenv from "dotenv";

dotenv.config();

export const registerNewuser = async (req, res) => {
  const requestId = uuidv4();
  
  try {
    const {
      name,
      dob,
      gender,
      username,
      password_hash,
      phone_no,
      email,
      adhar_no,
      business_type
    } = req.body;

    log.register.started( { 
      requestId, 
      username, 
      email 
    });

    if (!name || !dob || !gender || !username || !password_hash || !phone_no || !email || !adhar_no || !business_type) {
      log.register.failed('missing fields', { 
        requestId, 
        username 
      });
      return res.status(400).json({ 
        success: false, 
        message: "All fields are required" 
      });
    }

    const existingUser = await pool.query(
      `SELECT * FROM users WHERE username = $1 OR adhar_no = $2`,
      [username, adhar_no]
    );

    if (existingUser.rows.length > 0) {
      log.register.duplicate( { 
        requestId, 
        username 
      });
      return res.status(400).json({ 
        success: false, 
        message: "Username or Aadhar number already exists" 
      });
    }

    const existingPending = await pool.query(
      `SELECT * FROM registration_pending WHERE username = $1 OR adhar_no = $2`,
      [username, adhar_no]
    );

    if (existingPending.rows.length > 0) {
      log.register.failed('already pending', { 
        requestId, 
        username 
      });
      return res.status(400).json({ 
        success: false, 
        message: "Registration already pending for this username or Aadhar" 
      });
    }

    const hashedPassword = await bcrypt.hash(password_hash, 10);

    const registration_id = uuidv4();
    
    const otp = "000143";
    
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      `INSERT INTO registration_pending (
        registration_id,
        name,
        dob,
        gender,
        username,
        password_hash,
        phone_no,
        email,
        adhar_no,
        business_type,
        expires_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        registration_id,
        name,
        dob,
        gender,
        username,
        hashedPassword,
        phone_no,
        email,
        adhar_no,
        business_type,
        expiresAt
      ]
    );

    await redis.setex(`otp:${registration_id}`, 120, otp);

    log.register.pending( { 
      requestId, 
      registration_id, 
      username 
    });

    return res.status(201).json({
      success: true,
      registration_id,
      message: "User registered successfully. OTP sent to your phone."
    });

  } catch (err) {
    log.error('Registration failed - internal error', { 
      requestId, 
      error: err.message, 
      stack: err.stack 
    });
    return res.status(500).json({ 
      success: false, 
      message: "Internal server error" 
    });
  }
};

export const verifyOtp = async (req, res) => {
  const requestId = uuidv4();
  
  try {
    const { registration_id, otp } = req.body;

    log.otp.sent( { 
      requestId, 
      registration_id 
    });

    if (!registration_id || !otp) {
      log.otp.failed('missing fields', { 
        requestId, 
        registration_id 
      });
      return res.status(400).json({ 
        success: false, 
        message: "Registration ID and OTP are required" 
      });
    }

    const redisOtp = await redis.get(`otp:${registration_id}`);
    
    if (!redisOtp) {
      log.otp.expired( { 
        requestId, 
        registration_id 
      });
      return res.status(400).json({ 
        success: false, 
        message: "OTP expired or invalid registration ID" 
      });
    }

    if (redisOtp !== otp) {
      log.otp.failed('incorrect OTP', { 
        requestId, 
        registration_id 
      });
      return res.status(400).json({ 
        success: false, 
        message: "Invalid OTP" 
      });
    }

    await pool.query("BEGIN");

    try {
      const pending = await pool.query(
        `SELECT * FROM registration_pending WHERE registration_id = $1`,
        [registration_id]
      );

      if (pending.rowCount === 0) {
        await pool.query("ROLLBACK");
        log.otp.failed('registration not found', { 
          requestId, 
          registration_id 
        });
        return res.status(400).json({ 
          success: false, 
          message: "Registration not found" 
        });
      }

      const u = pending.rows[0];

      const customer_id = uuidv4();

      await pool.query(
        `INSERT INTO users (
          customer_id,
          name,
          dob,
          gender,
          username,
          password,
          phone_no,
          email,
          adhar_no,
          business_type,
          current_branch_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          customer_id,
          u.name,
          u.dob,
          u.gender,
          u.username,
          u.password_hash,
          u.phone_no,
          u.email,
          u.adhar_no,
          u.business_type,
          null
        ]
      );

      const trialEndDate = new Date();
      trialEndDate.setDate(trialEndDate.getDate() + 28);

      await pool.query(
        `INSERT INTO subscriptions (
          customer_id, plan_type, status, allowed_branches, 
          billing_cycle, price_amount, currency, 
          start_date, end_date, trial_ends_at, auto_renew
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8, $8, $9)`,
        [
          customer_id,
          'TRIAL',
          'ACTIVE',
          1,
           'MONTHLY',
          0,
          'INR',
          trialEndDate,
          false
        ]
      );

      await pool.query(
        `INSERT INTO user_defaults (customer_id, business_id, branch_id)
         VALUES ($1, $2, $3)`,
        [customer_id, null, null]
      );

      await pool.query(
        `DELETE FROM registration_pending WHERE registration_id = $1`,
        [registration_id]
      );

      await pool.query("COMMIT");

      await redis.del(`otp:${registration_id}`);

      log.register.activated( { 
        requestId, 
        registration_id, 
        customer_id, 
        username: u.username 
      });

      return res.status(200).json({ 
        success: true,
        message: "User registered successfully!" 
      });

    } catch (err) {
      await pool.query("ROLLBACK");
      log.error('Transaction rollback - user activation failed', { 
        requestId, 
        registration_id, 
        error: err.message, 
        stack: err.stack 
      });
      throw err;
    }

  } catch (err) {
    log.error('OTP verification failed - internal error', { 
      requestId, 
      error: err.message, 
      stack: err.stack 
    });
    return res.status(500).json({ 
      success: false, 
      message: "Internal server error" 
    });
  }
};
export const resendOtp = async (req, res) => {
  const requestId = uuidv4();
  
  try {
    const { registration_id } = req.body;

    log.otp.sent( { 
      requestId, 
      registration_id 
    });

    if (!registration_id) {
      log.otp.failed('missing registration_id', { 
        requestId 
      });
      return res.status(400).json({ 
        success: false, 
        message: "Registration ID is required" 
      });
    }

    const pending = await pool.query(
      `SELECT * FROM registration_pending WHERE registration_id = $1`,
      [registration_id]
    );

    if (pending.rowCount === 0) {
      log.register.failed('registration not found for resend', { 
        requestId, 
        registration_id 
      });
      return res.status(400).json({ 
        success: false, 
        message: "Registration not found or expired" 
      });
    }

    const otp = "000143";
    
    await redis.setex(`otp:${registration_id}`, 120, otp);

    log.otp.resent( { 
      requestId, 
      registration_id 
    });

    return res.status(200).json({ 
      success: true,
      message: "New OTP has been sent to your phone" 
    });

  } catch (err) {
    log.error('OTP resend failed - internal error', { 
      requestId, 
      error: err.message, 
      stack: err.stack 
    });
    return res.status(500).json({ 
      success: false, 
      message: "Failed to resend OTP" 
    });
  }
};
// import { v4 as uuidv4 } from "uuid";
// import bcrypt from "bcrypt";
// import pool from "../data-source.js";
// import redis from "../utility/redis.js";
// import logger from "../utility/winston-log-auth.js";
// import dotenv from "dotenv";

// dotenv.config();

// // ========== SIGNUP (REGISTRATION) ==========
// export const registerNewuser = async (req, res) => {
//   const requestId = uuidv4();
  
//   try {
//     const {
//       name,
//       dob,
//       gender,
//       username,
//       password_hash,
//       phone_no,
//       email,
//       adhar_no,
//       business_type
//     } = req.body;

//     logger.info('Registration attempt started', { 
//       requestId, 
//       username, 
//       email 
//     });

//     // Validation
//     if (!name || !dob || !gender || !username || !password_hash || !phone_no || !email || !adhar_no || !business_type) {
//       logger.warn('Registration validation failed - missing fields', { 
//         requestId, 
//         username 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "All fields are required" 
//       });
//     }

//     // Check if username or adhar already exists in users table
//     const existingUser = await pool.query(
//       `SELECT * FROM users WHERE username = $1 OR adhar_no = $2`,
//       [username, adhar_no]
//     );

//     if (existingUser.rows.length > 0) {
//       logger.warn('Registration failed - duplicate username/adhar', { 
//         requestId, 
//         username 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Username or Aadhar number already exists" 
//       });
//     }

//     // Check if already in pending registration
//     const existingPending = await pool.query(
//       `SELECT * FROM registration_pending WHERE username = $1 OR adhar_no = $2`,
//       [username, adhar_no]
//     );

//     if (existingPending.rows.length > 0) {
//       logger.warn('Registration failed - already pending', { 
//         requestId, 
//         username 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Registration already pending for this username or Aadhar" 
//       });
//     }

//     // Hash password
//     const hashedPassword = await bcrypt.hash(password_hash, 10);

//     // Generate UUID for registration
//     const registration_id = uuidv4();
    
//     // Generate OTP (hardcoded for now, you can use a random generator)
//     const otp = "000143";
    
//     // OTP expires in 10 minutes
//     const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

//     // Insert into registration_pending table
//     await pool.query(
//       `INSERT INTO registration_pending (
//         registration_id,
//         name,
//         dob,
//         gender,
//         username,
//         password_hash,
//         phone_no,
//         email,
//         adhar_no,
//         business_type,
//         expires_at
//       )
//       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
//       [
//         registration_id,
//         name,
//         dob,
//         gender,
//         username,
//         hashedPassword,
//         phone_no,
//         email,
//         adhar_no,
//         business_type,
//         expiresAt
//       ]
//     );

//     // Store OTP in Redis with 2 minutes expiry (120 seconds)
//     await redis.setex(`otp:${registration_id}`, 120, otp);

//     logger.info('User registered successfully - pending OTP', { 
//       requestId, 
//       registration_id, 
//       username 
//     });

//     return res.status(201).json({
//       success: true,
//       registration_id,
//       message: "User registered successfully. OTP sent to your phone."
//     });

//   } catch (err) {
//     logger.error('Registration failed - internal error', { 
//       requestId, 
//       error: err.message, 
//       stack: err.stack 
//     });
//     return res.status(500).json({ 
//       success: false, 
//       message: "Internal server error" 
//     });
//   }
// };


// export const verifyOtp = async (req, res) => {
//   const requestId = uuidv4();
  
//   try {
//     const { registration_id, otp } = req.body;

//     logger.info('OTP verification attempt', { 
//       requestId, 
//       registration_id 
//     });

//     // Validation
//     if (!registration_id || !otp) {
//       logger.warn('OTP verification failed - missing fields', { 
//         requestId, 
//         registration_id 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Registration ID and OTP are required" 
//       });
//     }

//     // Get OTP from Redis
//     const redisOtp = await redis.get(`otp:${registration_id}`);
    
//     if (!redisOtp) {
//       logger.warn('OTP verification failed - expired or invalid', { 
//         requestId, 
//         registration_id 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "OTP expired or invalid registration ID" 
//       });
//     }

//     if (redisOtp !== otp) {
//       logger.warn('OTP verification failed - incorrect OTP', { 
//         requestId, 
//         registration_id 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Invalid OTP" 
//       });
//     }

//     // Start transaction
//     await pool.query("BEGIN");

//     try {
//       // Get pending registration data
//       const pending = await pool.query(
//         `SELECT * FROM registration_pending WHERE registration_id = $1`,
//         [registration_id]
//       );

//       if (pending.rowCount === 0) {
//         await pool.query("ROLLBACK");
//         logger.warn('OTP verification failed - registration not found', { 
//           requestId, 
//           registration_id 
//         });
//         return res.status(400).json({ 
//           success: false, 
//           message: "Registration not found" 
//         });
//       }

//       const u = pending.rows[0];

//       // Generate new customer_id for users table
//       const customer_id = uuidv4();

//       // Insert into users table (final registration)
//       await pool.query(
//         `INSERT INTO users (
//           customer_id,
//           name,
//           dob,
//           gender,
//           username,
//           password,
//           phone_no,
//           email,
//           adhar_no,
//           business_type,
//           current_branch_id
//         )
//         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
//         [
//           customer_id,
//           u.name,
//           u.dob,
//           u.gender,
//           u.username,
//           u.password_hash,
//           u.phone_no,
//           u.email,
//           u.adhar_no,
//           u.business_type,
//           null
//         ]
//       );

//       // Create trial subscription
//       const trialEndDate = new Date();
//       trialEndDate.setDate(trialEndDate.getDate() + 28);

//       await pool.query(
//         `INSERT INTO subscriptions (
//           customer_id, plan_type, status, allowed_branches, 
//           billing_cycle, price_amount, currency, 
//           start_date, end_date, trial_ends_at, auto_renew
//         )
//         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8, $8, $9)`,
//         [
//           customer_id,
//           'TRIAL',
//           'ACTIVE',
//           5,
//            'MONTHLY',
//           0,
//           'INR',
//           trialEndDate,
//           false
//         ]
//       );

//       // Create user_defaults entry
//       await pool.query(
//         `INSERT INTO user_defaults (customer_id, business_id, branch_id)
//          VALUES ($1, $2, $3)`,
//         [customer_id, null, null]
//       );

//       // Delete from registration_pending
//       await pool.query(
//         `DELETE FROM registration_pending WHERE registration_id = $1`,
//         [registration_id]
//       );

//       // Commit transaction
//       await pool.query("COMMIT");

//       // Delete OTP from Redis
//       await redis.del(`otp:${registration_id}`);

//       logger.info('User activated successfully', { 
//         requestId, 
//         registration_id, 
//         customer_id, 
//         username: u.username 
//       });

//       return res.status(200).json({ 
//         success: true,
//         message: "User registered successfully!" 
//       });

//     } catch (err) {
//       await pool.query("ROLLBACK");
//       logger.error('Transaction rollback - user activation failed', { 
//         requestId, 
//         registration_id, 
//         error: err.message, 
//         stack: err.stack 
//       });
//       throw err;
//     }

//   } catch (err) {
//     logger.error('OTP verification failed - internal error', { 
//       requestId, 
//       error: err.message, 
//       stack: err.stack 
//     });
//     return res.status(500).json({ 
//       success: false, 
//       message: "Internal server error" 
//     });
//   }
// };
// // ========== RESEND OTP ==========
// export const resendOtp = async (req, res) => {
//   const requestId = uuidv4();
  
//   try {
//     const { registration_id } = req.body;

//     logger.info('OTP resend attempt', { 
//       requestId, 
//       registration_id 
//     });

//     if (!registration_id) {
//       logger.warn('OTP resend failed - missing registration_id', { 
//         requestId 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Registration ID is required" 
//       });
//     }

//     // Check if registration exists
//     const pending = await pool.query(
//       `SELECT * FROM registration_pending WHERE registration_id = $1`,
//       [registration_id]
//     );

//     if (pending.rowCount === 0) {
//       logger.warn('OTP resend failed - registration not found', { 
//         requestId, 
//         registration_id 
//       });
//       return res.status(400).json({ 
//         success: false, 
//         message: "Registration not found or expired" 
//       });
//     }

//     // Generate new OTP
//     const otp = "000143";
    
//     // Store new OTP in Redis with 2 minutes expiry
//     await redis.setex(`otp:${registration_id}`, 120, otp);

//     logger.info('OTP resent successfully', { 
//       requestId, 
//       registration_id 
//     });

//     return res.status(200).json({ 
//       success: true,
//       message: "New OTP has been sent to your phone" 
//     });

//   } catch (err) {
//     logger.error('OTP resend failed - internal error', { 
//       requestId, 
//       error: err.message, 
//       stack: err.stack 
//     });
//     return res.status(500).json({ 
//       success: false, 
//       message: "Failed to resend OTP" 
//     });
//   }
// };








