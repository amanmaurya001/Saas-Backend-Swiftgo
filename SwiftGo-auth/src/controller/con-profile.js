import pool from "../data-source.js";
import { v4 as uuidv4 } from "uuid";
import { log } from "../utility/winston-log-auth.js";
import bcrypt from 'bcrypt';

export const getAdminUserProfile = async (req, res) => {
  const customerId = req.admin.customer_id;

  log.info("User profile fetch initiated", {
    customerId,
    timestamp: new Date().toISOString(),
    ip: req.ip
  });

  try {
    const userResult = await pool.query(
      `SELECT customer_id, username, adhar_no AS aadhar, name, dob, gender,
              phone_no AS phone, email, joined_at
       FROM users
       WHERE customer_id = $1`,
      [customerId]
    );

    if (userResult.rows.length === 0) {
      log.warn("Profile fetch failed - user not found", {
        customerId,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ 
        success: false,
        message: "Unable to retrieve profile data" 
      });
    }

    const addressResult = await pool.query(
      `SELECT house_no, building_name, street_name, area, landmark,
              city, state, pincode, country
       FROM addresses
       WHERE customer_id = $1`,
      [customerId]
    );

    const businessResult = await pool.query(
      `SELECT business_name, logo_path
       FROM businesses
       WHERE customer_id = $1`,
      [customerId]
    );

    const branchResult = await pool.query(
      `SELECT br.branch_name, br.image_path
       FROM branches br
       INNER JOIN businesses b ON br.business_id = b.business_id
       WHERE b.customer_id = $1`,
      [customerId]
    );

    const fullCustomerId = userResult.rows[0].customer_id;
    const maskedCustomerId =
      fullCustomerId.substring(0, 4) +
      "*".repeat(fullCustomerId.length - 8) +
      fullCustomerId.substring(fullCustomerId.length - 4);

    log.profile.fetched( {
      customerId,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      ...userResult.rows[0],
      customer_id: maskedCustomerId,
      address: addressResult.rows[0] || null,
      brands: businessResult.rows.map(b => ({
        name: b.business_name,
        logo_url: b.logo_path,
      })),
      branches: branchResult.rows.map(br => ({
        name: br.branch_name,
        logo_url: br.image_path,
      })),
    });
  } catch (error) {
    log.error("Profile fetch internal error", {
      customerId,
      errorMessage: error.message,
      errorStack: error.stack,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to process your request at this time" 
    });
  }
};

export const getAdminPersonalInfo = async (req, res) => {
  const customerId = req.admin.customer_id;

  log.info("Personal info fetch initiated", {
    customerId,
    timestamp: new Date().toISOString()
  });

  try {
    const userResult = await pool.query(
      `SELECT customer_id, username, adhar_no AS aadhar, name, dob,
              gender, phone_no AS phone, email, joined_at
       FROM users
       WHERE customer_id = $1`,
      [customerId]
    );

    if (userResult.rows.length === 0) {
      log.warn("Personal info fetch failed", {
        customerId,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ 
        success: false,
        message: "Unable to retrieve personal information" 
      });
    }

    const fullCustomerId = userResult.rows[0].customer_id;
    const maskedCustomerId =
      fullCustomerId.substring(0, 4) +
      "*".repeat(fullCustomerId.length - 8) +
      fullCustomerId.substring(fullCustomerId.length - 4);

    log.profile.fetched( {
      customerId,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      ...userResult.rows[0],
      customer_id: maskedCustomerId,
    });
  } catch (error) {
    log.error("Personal info fetch internal error", {
      customerId,
      errorMessage: error.message,
      errorStack: error.stack,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to process your request at this time" 
    });
  }
};

export const updateAdminPersonalInfo = async (req, res) => {
  const customerId = req.admin.customer_id;

  log.info("Personal info update initiated", {
    customerId,
    timestamp: new Date().toISOString(),
    fieldsProvided: Object.keys(req.body)
  });

  try {
    const { name, dob, gender, phone, email } = req.body;

    const updates = [];
    const values = [];
    let paramCount = 1;

    if (name) { updates.push(`name = $${paramCount++}`); values.push(name); }
    if (dob) { updates.push(`dob = $${paramCount++}`); values.push(dob); }
    if (gender) { updates.push(`gender = $${paramCount++}`); values.push(gender); }
    if (phone) { updates.push(`phone_no = $${paramCount++}`); values.push(phone); }
    if (email) { updates.push(`email = $${paramCount++}`); values.push(email); }

    if (updates.length === 0) {
      log.warn("Personal info update - no fields provided", {
        customerId,
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ 
        success: false,
        message: "No valid fields provided for update" 
      });
    }

    values.push(customerId);

    const result = await pool.query(
      `UPDATE users SET ${updates.join(", ")}
       WHERE customer_id = $${paramCount}
       RETURNING customer_id, username, adhar_no AS aadhar,
                 name, dob, gender, phone_no AS phone,
                 email, joined_at`,
      values
    );

    log.profile.updated( {
      customerId,
      updatedFields: updates.length,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      message: "Personal information updated successfully",
      data: result.rows[0],
    });
  } catch (error) {
    log.error("Personal info update internal error", {
      customerId,
      errorMessage: error.message,
      errorStack: error.stack,
      errorCode: error.code,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to update information at this time" 
    });
  }
};

export const getAdminAddresses = async (req, res) => {
  const customerId = req.admin.customer_id;

  log.info("Addresses fetch initiated", {
    customerId,
    timestamp: new Date().toISOString()
  });

  try {
    const result = await pool.query(
      `SELECT address_id, address_type, house_no, building_name,
              street_name, area, landmark, city, state,
              pincode, country, is_default, created_at
       FROM addresses
       WHERE customer_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [customerId]
    );

    log.profile.fetched( {
      customerId,
      addressCount: result.rows.length,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      data: result.rows
    });
  } catch (error) {
    log.error("Addresses fetch internal error", {
      customerId,
      errorMessage: error.message,
      errorStack: error.stack,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to retrieve addresses at this time" 
    });
  }
};

export const createAdminAddress = async (req, res) => {
  const { customer_id } = req.admin;

  log.info("Address creation initiated", {
    customerId: customer_id,
    timestamp: new Date().toISOString()
  });

  try {
    const {
      address_type, house_no, building_name, street_name,
      area, landmark, city, state, pincode, country, is_default
    } = req.body;

    if (!area || !city || !state || !pincode) {
      log.warn("Address creation failed - missing fields", {
        customerId: customer_id,
        providedFields: Object.keys(req.body),
        timestamp: new Date().toISOString()
      });
      return res.status(400).json({ 
        success: false,
        message: "Required address fields are missing" 
      });
    }

    const address_id = `adrs-${uuidv4()}`;

    if (is_default === true) {
      await pool.query(
        `UPDATE addresses SET is_default = false WHERE customer_id = $1`,
        [customer_id]
      );
    }

    const { rows } = await pool.query(
      `INSERT INTO addresses (
        address_id, customer_id, address_type, house_no,
        building_name, street_name, area, landmark,
        city, state, pincode, country, is_default
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING *`,
      [
        address_id, customer_id, address_type || "home",
        house_no || null, building_name || null, street_name || null,
        area, landmark || null, city, state, pincode,
        country || "India", is_default || false
      ]
    );

    log.profile.addressCreated( {
      customerId: customer_id,
      addressId: address_id,
      timestamp: new Date().toISOString()
    });

    res.status(201).json({
      success: true,
      message: "Address created successfully",
      data: rows[0],
    });
  } catch (error) {
    log.error("Address creation internal error", {
      customerId: customer_id,
      errorMessage: error.message,
      errorStack: error.stack,
      errorCode: error.code,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to create address at this time" 
    });
  }
};

export const updateAdminAddress = async (req, res) => {
  const { customer_id } = req.admin;
  const { address_id } = req.params;

  log.info("Address update initiated", {
    customerId: customer_id,
    addressId: address_id,
    timestamp: new Date().toISOString()
  });

  try {
    const check = await pool.query(
      `SELECT address_id FROM addresses
       WHERE address_id = $1 AND customer_id = $2`,
      [address_id, customer_id]
    );

    if (check.rows.length === 0) {
      log.warn("Address update failed - not found", {
        customerId: customer_id,
        addressId: address_id,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ 
        success: false,
        message: "Address not found" 
      });
    }

    if (req.body.is_default === true) {
      await pool.query(
        `UPDATE addresses
         SET is_default = false
         WHERE customer_id = $1 AND address_id != $2`,
        [customer_id, address_id]
      );
    }

    const { rows } = await pool.query(
      `UPDATE addresses SET
        address_type = COALESCE($1, address_type),
        house_no = COALESCE($2, house_no),
        building_name = COALESCE($3, building_name),
        street_name = COALESCE($4, street_name),
        area = COALESCE($5, area),
        landmark = COALESCE($6, landmark),
        city = COALESCE($7, city),
        state = COALESCE($8, state),
        pincode = COALESCE($9, pincode),
        country = COALESCE($10, country),
        is_default = COALESCE($11, is_default)
       WHERE address_id = $12 AND customer_id = $13
       RETURNING *`,
      [
        req.body.address_type, req.body.house_no, req.body.building_name,
        req.body.street_name, req.body.area, req.body.landmark,
        req.body.city, req.body.state, req.body.pincode,
        req.body.country, req.body.is_default,
        address_id, customer_id
      ]
    );

    log.profile.addressUpdated( {
      customerId: customer_id,
      addressId: address_id,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      message: "Address updated successfully",
      data: rows[0],
    });
  } catch (error) {
    log.error("Address update internal error", {
      customerId: customer_id,
      addressId: address_id,
      errorMessage: error.message,
      errorStack: error.stack,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to update address at this time" 
    });
  }
};

export const deleteAdminAddress = async (req, res) => {
  const { customer_id } = req.admin;
  const { address_id } = req.params;

  log.info("Address deletion initiated", {
    customerId: customer_id,
    addressId: address_id,
    timestamp: new Date().toISOString()
  });

  try {
    const result = await pool.query(
      `DELETE FROM addresses
       WHERE address_id = $1 AND customer_id = $2
       RETURNING *`,
      [address_id, customer_id]
    );

    if (result.rows.length === 0) {
      log.warn("Address deletion failed - not found", {
        customerId: customer_id,
        addressId: address_id,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ 
        success: false,
        message: "Address not found" 
      });
    }

    log.profile.addressDeleted( {
      customerId: customer_id,
      addressId: address_id,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      message: "Address deleted successfully",
      data: result.rows[0],
    });
  } catch (error) {
    log.error("Address deletion internal error", {
      customerId: customer_id,
      addressId: address_id,
      errorMessage: error.message,
      errorStack: error.stack,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to delete address at this time" 
    });
  }
};

export const setDefaultAddress = async (req, res) => {
  const { customer_id } = req.admin;
  const { address_id } = req.params;

  log.info("Default address update initiated", {
    customerId: customer_id,
    addressId: address_id,
    timestamp: new Date().toISOString()
  });

  try {
    const check = await pool.query(
      `SELECT address_id FROM addresses
       WHERE address_id = $1 AND customer_id = $2`,
      [address_id, customer_id]
    );

    if (check.rows.length === 0) {
      log.warn("Default address update failed - not found", {
        customerId: customer_id,
        addressId: address_id,
        timestamp: new Date().toISOString()
      });
      return res.status(404).json({ 
        success: false,
        message: "Address not found" 
      });
    }

    await pool.query(
      `UPDATE addresses SET is_default = false WHERE customer_id = $1`,
      [customer_id]
    );

    const { rows } = await pool.query(
      `UPDATE addresses
       SET is_default = true
       WHERE address_id = $1 AND customer_id = $2
       RETURNING *`,
      [address_id, customer_id]
    );

    log.profile.addressUpdated( {
      customerId: customer_id,
      addressId: address_id,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      message: "Default address updated successfully",
      data: rows[0],
    });
  } catch (error) {
    log.error("Default address update internal error", {
      customerId: customer_id,
      addressId: address_id,
      errorMessage: error.message,
      errorStack: error.stack,
      timestamp: new Date().toISOString()
    });

    res.status(500).json({ 
      success: false,
      message: "Unable to update default address at this time" 
    });
  }
};

export const getStaffPersonalInfo = async (req, res) => {
  try {
    const { staffId } = req.staff;

    if (!staffId) {
      return res.status(400).json({
        success: false,
        message: "Staff ID not found in request"
      });
    }

    const query = `
      SELECT 
        staff_id,
        branch_id,
        username,
        password_hash,
        staff_name,
        role,
        created_at
      FROM branch_staff
      WHERE staff_id = $1
    `;

    const result = await pool.query(query, [staffId]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Staff not found"
      });
    }

    const staffData = result.rows[0];
    delete staffData.password_hash;

    return res.status(200).json({
      success: true,
      staff_id: staffData.staff_id,
      branch_id: staffData.branch_id,
      username: staffData.username,
      staff_name: staffData.staff_name,
      role: staffData.role,
      created_at: staffData.created_at
    });

  } catch (error) {
    console.error("Error fetching staff info:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

 export const updateStaffPersonalInfo = async (req, res) => {
  try {
    const { staffId } = req.staff;
    
    const { username } = req.body;

    if (!staffId) {
      return res.status(400).json({
        success: false,
        message: "Staff ID not found in request"
      });
    }

    if (!username || username.trim() === '') {
      return res.status(400).json({
        success: false,
        message: "Username is required"
      });
    }

    if (username.length < 3) {
      return res.status(400).json({
        success: false,
        message: "Username must be at least 3 characters long"
      });
    }

    const checkQuery = `
      SELECT staff_id 
      FROM branch_staff 
      WHERE username = $1 AND staff_id != $2
    `;
    
    const checkResult = await pool.query(checkQuery, [username, staffId]);

    if (checkResult.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Username already exists"
      });
    }

    const updateQuery = `
      UPDATE branch_staff
      SET username = $1
      WHERE staff_id = $2
      RETURNING staff_id, branch_id, username, staff_name, role, created_at
    `;

    const result = await pool.query(updateQuery, [username, staffId]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Staff not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Username updated successfully",
      staff_id: result.rows[0].staff_id,
      branch_id: result.rows[0].branch_id,
      username: result.rows[0].username,
      staff_name: result.rows[0].staff_name,
      role: result.rows[0].role,
      created_at: result.rows[0].created_at
    });

  } catch (error) {
    console.error("Error updating staff info:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

export const getStaffAddress = async (req, res) => {
  try {
    const { staffId } = req.staff;

    if (!staffId) {
      return res.status(400).json({
        success: false,
        message: "Staff ID not found in request"
      });
    }

    const query = `
      SELECT 
        address_id,
        staff_id,
        house_no,
        building_name,
        street_name,
        area,
        landmark,
        city,
        state,
        pincode,
        country,
        is_default,
        created_at,
        updated_at
      FROM staff_addresses
      WHERE staff_id = $1
    `;

    const result = await pool.query(query, [staffId]);

    if (result.rows.length === 0) {
      return res.status(200).json({
        success: true,
        address: null,
        message: "No address found"
      });
    }

    return res.status(200).json({
      success: true,
      address: result.rows[0]
    });

  } catch (error) {
    console.error("Error fetching staff address:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

export const createStaffAddress = async (req, res) => {
  try {
    const { staffId } = req.staff;
    const {
      house_no,
      building_name,
      street_name,
      area,
      landmark,
      city,
      state,
      pincode,
      country,
      is_default
    } = req.body;

    if (!staffId) {
      return res.status(400).json({
        success: false,
        message: "Staff ID not found in request"
      });
    }

    const checkQuery = `
      SELECT address_id 
      FROM staff_addresses 
      WHERE staff_id = $1
    `;
    
    const checkResult = await pool.query(checkQuery, [staffId]);

    if (checkResult.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Address already exists. Please update the existing address instead."
      });
    }

    if (!area || !city || !state || !pincode) {
      return res.status(400).json({
        success: false,
        message: "Area, city, state, and pincode are required"
      });
    }

    if (!/^\d{6}$/.test(pincode)) {
      return res.status(400).json({
        success: false,
        message: "Pincode must be exactly 6 digits"
      });
    }

    const address_id = uuidv4();

    const insertQuery = `
      INSERT INTO staff_addresses (
        address_id,
        staff_id,
        house_no,
        building_name,
        street_name,
        area,
        landmark,
        city,
        state,
        pincode,
        country,
        is_default,
        created_at,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now(), now())
      RETURNING *
    `;

    const values = [
      address_id,
      staffId,
      house_no || null,
      building_name || null,
      street_name || null,
      area,
      landmark || null,
      city,
      state,
      pincode,
      country || 'India',
      is_default || false
    ];

    const result = await pool.query(insertQuery, values);

    return res.status(201).json({
      success: true,
      message: "Address created successfully",
      address: result.rows[0]
    });

  } catch (error) {
    console.error("Error creating staff address:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

export const updateStaffAddress = async (req, res) => {
  try {
    const { staffId } = req.staff;
    const {
      house_no,
      building_name,
      street_name,
      area,
      landmark,
      city,
      state,
      pincode,
      country,
      is_default
    } = req.body;

    if (!staffId) {
      return res.status(400).json({
        success: false,
        message: "Staff ID not found in request"
      });
    }

    const checkQuery = `
      SELECT address_id 
      FROM staff_addresses 
      WHERE staff_id = $1
    `;
    
    const checkResult = await pool.query(checkQuery, [staffId]);

    if (checkResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No address found. Please create an address first."
      });
    }

    if (!area || !city || !state || !pincode) {
      return res.status(400).json({
        success: false,
        message: "Area, city, state, and pincode are required"
      });
    }

    if (!/^\d{6}$/.test(pincode)) {
      return res.status(400).json({
        success: false,
        message: "Pincode must be exactly 6 digits"
      });
    }

    const updateQuery = `
      UPDATE staff_addresses
      SET 
        house_no = $1,
        building_name = $2,
        street_name = $3,
        area = $4,
        landmark = $5,
        city = $6,
        state = $7,
        pincode = $8,
        country = $9,
        is_default = $10,
        updated_at = now()
      WHERE staff_id = $11
      RETURNING *
    `;

    const values = [
      house_no || null,
      building_name || null,
      street_name || null,
      area,
      landmark || null,
      city,
      state,
      pincode,
      country || 'India',
      is_default || false,
      staffId
    ];

    const result = await pool.query(updateQuery, values);

    return res.status(200).json({
      success: true,
      message: "Address updated successfully",
      address: result.rows[0]
    });

  } catch (error) {
    console.error("Error updating staff address:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

export const changeStaffPassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const { staffId } = req.staff;

  log.info("Staff password change initiated", {
    staffId,
    timestamp: new Date().toISOString(),
    ip: req.ip,
    userAgent: req.get("user-agent")
  });

  try {
    if (!currentPassword || !newPassword) {
      log.auth.passwordChangeFailed("missing fields", {
        staffId,
        missingCurrent: !currentPassword,
        missingNew: !newPassword
      });

      return res.status(400).json({
        success: false,
        message: "Invalid request. Please check all fields."
      });
    }

    if (newPassword.length < 6) {
      log.auth.passwordChangeFailed("weak password", {
        staffId,
        passwordLength: newPassword.length
      });

      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long."
      });
    }

    if (currentPassword === newPassword) {
      log.auth.passwordChangeFailed("same password", {
        staffId
      });

      return res.status(400).json({
        success: false,
        message: "Please choose a different password."
      });
    }

    const result = await pool.query(
      `SELECT staff_id, staff_name, password_hash, branch_id, role, username
       FROM branch_staff
       WHERE staff_id = $1`,
      [staffId]
    );

    if (result.rows.length === 0) {
      log.error("Password change failed - staff not found", {
        staffId,
        timestamp: new Date().toISOString()
      });

      return res.status(401).json({
        success: false,
        message: "Authentication failed. Please try again."
      });
    }

    const staff = result.rows[0];

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      staff.password_hash
    );

    if (!isPasswordValid) {
      log.auth.passwordChangeFailed("invalid current password", {
        staffId,
        username: staff.username,
        timestamp: new Date().toISOString()
      });

      return res.status(401).json({
        success: false,
        message: "Authentication failed. Please check your credentials."
      });
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 12);

    const updateResult = await pool.query(
      `UPDATE branch_staff
       SET password_hash = $1
         
       WHERE staff_id = $2
       RETURNING staff_id, staff_name, username, role, created_at`,
      [newPasswordHash, staffId]
    );

    log.auth.passwordChanged( {
      staffId,
      username: staff.username,
      role: staff.role,
      branchId: staff.branch_id,
      timestamp: new Date().toISOString()
    });

    return res.status(200).json({
      success: true,
      message: "Password updated successfully."
    });

  } catch (error) {
    log.error("Password change internal error", {
      staffId,
      errorMessage: error.message,
      errorStack: error.stack,
      errorCode: error.code,
      timestamp: new Date().toISOString()
    });

    return res.status(500).json({
      success: false,
      message: "Unable to process your request. Please try again later."
    });
  }
};




// import pool from "../data-source.js";
// import { v4 as uuidv4 } from "uuid";
// import logger from "../utility/winston-log-auth.js";
// import bcrypt from 'bcrypt';

// /***********************************************************************
// * 
// * 
//  A D M I N
// *
// *
// *********************************************************************/
// export const getAdminUserProfile = async (req, res) => {
//   const customerId = req.admin.customer_id;

//   logger.info("User profile fetch initiated", {
//     customerId,
//     timestamp: new Date().toISOString(),
//     ip: req.ip
//   });

//   try {
//     const userResult = await pool.query(
//       `SELECT customer_id, username, adhar_no AS aadhar, name, dob, gender,
//               phone_no AS phone, email, joined_at
//        FROM users
//        WHERE customer_id = $1`,
//       [customerId]
//     );

//     if (userResult.rows.length === 0) {
//       logger.warn("Profile fetch failed - user not found", {
//         customerId,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ 
//         success: false,
//         message: "Unable to retrieve profile data" 
//       });
//     }

//     const addressResult = await pool.query(
//       `SELECT house_no, building_name, street_name, area, landmark,
//               city, state, pincode, country
//        FROM addresses
//        WHERE customer_id = $1`,
//       [customerId]
//     );

//     const businessResult = await pool.query(
//       `SELECT business_name, logo_path
//        FROM businesses
//        WHERE customer_id = $1`,
//       [customerId]
//     );

//     const branchResult = await pool.query(
//       `SELECT br.branch_name, br.image_path
//        FROM branches br
//        INNER JOIN businesses b ON br.business_id = b.business_id
//        WHERE b.customer_id = $1`,
//       [customerId]
//     );

//     const fullCustomerId = userResult.rows[0].customer_id;
//     const maskedCustomerId =
//       fullCustomerId.substring(0, 4) +
//       "*".repeat(fullCustomerId.length - 8) +
//       fullCustomerId.substring(fullCustomerId.length - 4);

//     logger.info("Profile fetched successfully", {
//       customerId,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       ...userResult.rows[0],
//       customer_id: maskedCustomerId,
//       address: addressResult.rows[0] || null,
//       brands: businessResult.rows.map(b => ({
//         name: b.business_name,
//         logo_url: b.logo_path,
//       })),
//       branches: branchResult.rows.map(br => ({
//         name: br.branch_name,
//         logo_url: br.image_path,
//       })),
//     });
//   } catch (error) {
//     logger.error("Profile fetch internal error", {
//       customerId,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to process your request at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: GET PERSONAL INFO
//  ***********************************************************************/
// export const getAdminPersonalInfo = async (req, res) => {
//   const customerId = req.admin.customer_id;

//   logger.info("Personal info fetch initiated", {
//     customerId,
//     timestamp: new Date().toISOString()
//   });

//   try {
//     const userResult = await pool.query(
//       `SELECT customer_id, username, adhar_no AS aadhar, name, dob,
//               gender, phone_no AS phone, email, joined_at
//        FROM users
//        WHERE customer_id = $1`,
//       [customerId]
//     );

//     if (userResult.rows.length === 0) {
//       logger.warn("Personal info fetch failed - user not found", {
//         customerId,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ 
//         success: false,
//         message: "Unable to retrieve personal information" 
//       });
//     }

//     const fullCustomerId = userResult.rows[0].customer_id;
//     const maskedCustomerId =
//       fullCustomerId.substring(0, 4) +
//       "*".repeat(fullCustomerId.length - 8) +
//       fullCustomerId.substring(fullCustomerId.length - 4);

//     logger.info("Personal info fetched successfully", {
//       customerId,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       ...userResult.rows[0],
//       customer_id: maskedCustomerId,
//     });
//   } catch (error) {
//     logger.error("Personal info fetch internal error", {
//       customerId,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to process your request at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: UPDATE PERSONAL INFO
//  ***********************************************************************/
// export const updateAdminPersonalInfo = async (req, res) => {
//   const customerId = req.admin.customer_id;

//   logger.info("Personal info update initiated", {
//     customerId,
//     timestamp: new Date().toISOString(),
//     fieldsProvided: Object.keys(req.body)
//   });

//   try {
//     const { name, dob, gender, phone, email } = req.body;

//     const updates = [];
//     const values = [];
//     let paramCount = 1;

//     if (name) { updates.push(`name = $${paramCount++}`); values.push(name); }
//     if (dob) { updates.push(`dob = $${paramCount++}`); values.push(dob); }
//     if (gender) { updates.push(`gender = $${paramCount++}`); values.push(gender); }
//     if (phone) { updates.push(`phone_no = $${paramCount++}`); values.push(phone); }
//     if (email) { updates.push(`email = $${paramCount++}`); values.push(email); }

//     if (updates.length === 0) {
//       logger.warn("Personal info update failed - no fields provided", {
//         customerId,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ 
//         success: false,
//         message: "No valid fields provided for update" 
//       });
//     }

//     values.push(customerId);

//     const result = await pool.query(
//       `UPDATE users SET ${updates.join(", ")}
//        WHERE customer_id = $${paramCount}
//        RETURNING customer_id, username, adhar_no AS aadhar,
//                  name, dob, gender, phone_no AS phone,
//                  email, joined_at`,
//       values
//     );

//     logger.info("Personal info updated successfully", {
//       customerId,
//       updatedFields: updates.length,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       message: "Personal information updated successfully",
//       data: result.rows[0],
//     });
//   } catch (error) {
//     logger.error("Personal info update internal error", {
//       customerId,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       errorCode: error.code,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to update information at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: GET ADDRESSES
//  ***********************************************************************/
// export const getAdminAddresses = async (req, res) => {
//   const customerId = req.admin.customer_id;

//   logger.info("Addresses fetch initiated", {
//     customerId,
//     timestamp: new Date().toISOString()
//   });

//   try {
//     const result = await pool.query(
//       `SELECT address_id, address_type, house_no, building_name,
//               street_name, area, landmark, city, state,
//               pincode, country, is_default, created_at
//        FROM addresses
//        WHERE customer_id = $1
//        ORDER BY is_default DESC, created_at DESC`,
//       [customerId]
//     );

//     logger.info("Addresses fetched successfully", {
//       customerId,
//       addressCount: result.rows.length,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       data: result.rows
//     });
//   } catch (error) {
//     logger.error("Addresses fetch internal error", {
//       customerId,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to retrieve addresses at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: CREATE ADDRESS
//  ***********************************************************************/
// export const createAdminAddress = async (req, res) => {
//   const { customer_id } = req.admin;

//   logger.info("Address creation initiated", {
//     customerId: customer_id,
//     timestamp: new Date().toISOString()
//   });

//   try {
//     const {
//       address_type, house_no, building_name, street_name,
//       area, landmark, city, state, pincode, country, is_default
//     } = req.body;

//     if (!area || !city || !state || !pincode) {
//       logger.warn("Address creation failed - missing required fields", {
//         customerId: customer_id,
//         providedFields: Object.keys(req.body),
//         timestamp: new Date().toISOString()
//       });
//       return res.status(400).json({ 
//         success: false,
//         message: "Required address fields are missing" 
//       });
//     }

//     const address_id = `adrs-${uuidv4()}`;

//     if (is_default === true) {
//       await pool.query(
//         `UPDATE addresses SET is_default = false WHERE customer_id = $1`,
//         [customer_id]
//       );
//     }

//     const { rows } = await pool.query(
//       `INSERT INTO addresses (
//         address_id, customer_id, address_type, house_no,
//         building_name, street_name, area, landmark,
//         city, state, pincode, country, is_default
//       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
//       RETURNING *`,
//       [
//         address_id, customer_id, address_type || "home",
//         house_no || null, building_name || null, street_name || null,
//         area, landmark || null, city, state, pincode,
//         country || "India", is_default || false
//       ]
//     );

//     logger.info("Address created successfully", {
//       customerId: customer_id,
//       addressId: address_id,
//       timestamp: new Date().toISOString()
//     });

//     res.status(201).json({
//       success: true,
//       message: "Address created successfully",
//       data: rows[0],
//     });
//   } catch (error) {
//     logger.error("Address creation internal error", {
//       customerId: customer_id,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       errorCode: error.code,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to create address at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: UPDATE ADDRESS
//  ***********************************************************************/
// export const updateAdminAddress = async (req, res) => {
//   const { customer_id } = req.admin;
//   const { address_id } = req.params;

//   logger.info("Address update initiated", {
//     customerId: customer_id,
//     addressId: address_id,
//     timestamp: new Date().toISOString()
//   });

//   try {
//     const check = await pool.query(
//       `SELECT address_id FROM addresses
//        WHERE address_id = $1 AND customer_id = $2`,
//       [address_id, customer_id]
//     );

//     if (check.rows.length === 0) {
//       logger.warn("Address update failed - address not found", {
//         customerId: customer_id,
//         addressId: address_id,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ 
//         success: false,
//         message: "Address not found" 
//       });
//     }

//     if (req.body.is_default === true) {
//       await pool.query(
//         `UPDATE addresses
//          SET is_default = false
//          WHERE customer_id = $1 AND address_id != $2`,
//         [customer_id, address_id]
//       );
//     }

//     const { rows } = await pool.query(
//       `UPDATE addresses SET
//         address_type = COALESCE($1, address_type),
//         house_no = COALESCE($2, house_no),
//         building_name = COALESCE($3, building_name),
//         street_name = COALESCE($4, street_name),
//         area = COALESCE($5, area),
//         landmark = COALESCE($6, landmark),
//         city = COALESCE($7, city),
//         state = COALESCE($8, state),
//         pincode = COALESCE($9, pincode),
//         country = COALESCE($10, country),
//         is_default = COALESCE($11, is_default)
//        WHERE address_id = $12 AND customer_id = $13
//        RETURNING *`,
//       [
//         req.body.address_type, req.body.house_no, req.body.building_name,
//         req.body.street_name, req.body.area, req.body.landmark,
//         req.body.city, req.body.state, req.body.pincode,
//         req.body.country, req.body.is_default,
//         address_id, customer_id
//       ]
//     );

//     logger.info("Address updated successfully", {
//       customerId: customer_id,
//       addressId: address_id,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       message: "Address updated successfully",
//       data: rows[0],
//     });
//   } catch (error) {
//     logger.error("Address update internal error", {
//       customerId: customer_id,
//       addressId: address_id,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to update address at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: DELETE ADDRESS
//  ***********************************************************************/
// export const deleteAdminAddress = async (req, res) => {
//   const { customer_id } = req.admin;
//   const { address_id } = req.params;

//   logger.info("Address deletion initiated", {
//     customerId: customer_id,
//     addressId: address_id,
//     timestamp: new Date().toISOString()
//   });

//   try {
//     const result = await pool.query(
//       `DELETE FROM addresses
//        WHERE address_id = $1 AND customer_id = $2
//        RETURNING *`,
//       [address_id, customer_id]
//     );

//     if (result.rows.length === 0) {
//       logger.warn("Address deletion failed - address not found", {
//         customerId: customer_id,
//         addressId: address_id,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ 
//         success: false,
//         message: "Address not found" 
//       });
//     }

//     logger.info("Address deleted successfully", {
//       customerId: customer_id,
//       addressId: address_id,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       message: "Address deleted successfully",
//       data: result.rows[0],
//     });
//   } catch (error) {
//     logger.error("Address deletion internal error", {
//       customerId: customer_id,
//       addressId: address_id,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to delete address at this time" 
//     });
//   }
// };

// /***********************************************************************
//  * CONTROLLER: SET DEFAULT ADDRESS
//  ***********************************************************************/
// export const setDefaultAddress = async (req, res) => {
//   const { customer_id } = req.admin;
//   const { address_id } = req.params;

//   logger.info("Default address update initiated", {
//     customerId: customer_id,
//     addressId: address_id,
//     timestamp: new Date().toISOString()
//   });

//   try {
//     const check = await pool.query(
//       `SELECT address_id FROM addresses
//        WHERE address_id = $1 AND customer_id = $2`,
//       [address_id, customer_id]
//     );

//     if (check.rows.length === 0) {
//       logger.warn("Default address update failed - address not found", {
//         customerId: customer_id,
//         addressId: address_id,
//         timestamp: new Date().toISOString()
//       });
//       return res.status(404).json({ 
//         success: false,
//         message: "Address not found" 
//       });
//     }

//     await pool.query(
//       `UPDATE addresses SET is_default = false WHERE customer_id = $1`,
//       [customer_id]
//     );

//     const { rows } = await pool.query(
//       `UPDATE addresses
//        SET is_default = true
//        WHERE address_id = $1 AND customer_id = $2
//        RETURNING *`,
//       [address_id, customer_id]
//     );

//     logger.info("Default address updated successfully", {
//       customerId: customer_id,
//       addressId: address_id,
//       timestamp: new Date().toISOString()
//     });

//     res.status(200).json({
//       success: true,
//       message: "Default address updated successfully",
//       data: rows[0],
//     });
//   } catch (error) {
//     logger.error("Default address update internal error", {
//       customerId: customer_id,
//       addressId: address_id,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       timestamp: new Date().toISOString()
//     });

//     res.status(500).json({ 
//       success: false,
//       message: "Unable to update default address at this time" 
//     });
//   }
// };















// /***********************************************************************
// * 
// * 
//  Staff
// *
// *
// *********************************************************************/

// // Get Staff Personal Info
// export const getStaffPersonalInfo = async (req, res) => {
//   try {
//     // Middleware se staffId aa rahi hai
//     const { staffId } = req.staff;

//     if (!staffId) {
//       return res.status(400).json({
//         success: false,
//         message: "Staff ID not found in request"
//       });
//     }

//     // branch_staff table se staff ki details fetch karein
//     const query = `
//       SELECT 
//         staff_id,
//         branch_id,
//         username,
//         password_hash,
//         staff_name,
//         role,
//         created_at
//       FROM branch_staff
//       WHERE staff_id = $1
//     `;

//     const result = await pool.query(query, [staffId]);

//     if (result.rows.length === 0) {
//       return res.status(404).json({
//         success: false,
//         message: "Staff not found"
//       });
//     }

//     // Password hash ko response mein nahi bhejein
//     const staffData = result.rows[0];
//     delete staffData.password_hash;

//     // Staff ka data response mein bhejein
//     return res.status(200).json({
//       success: true,
//       staff_id: staffData.staff_id,
//       branch_id: staffData.branch_id,
//       username: staffData.username,
//       staff_name: staffData.staff_name,
//       role: staffData.role,
//       created_at: staffData.created_at
//     });

//   } catch (error) {
//     console.error("Error fetching staff info:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       error: error.message
//     });
//   }
// };

// // Update Staff Info (Only Username)
//  export const updateStaffPersonalInfo = async (req, res) => {
//   try {
//     // Middleware se staffId aa rahi hai
//     const { staffId } = req.staff;
    
//     // Request body se username lein
//     const { username } = req.body;

//     if (!staffId) {
//       return res.status(400).json({
//         success: false,
//         message: "Staff ID not found in request"
//       });
//     }

//     if (!username || username.trim() === '') {
//       return res.status(400).json({
//         success: false,
//         message: "Username is required"
//       });
//     }

//     // Username validation (optional: add more validation if needed)
//     if (username.length < 3) {
//       return res.status(400).json({
//         success: false,
//         message: "Username must be at least 3 characters long"
//       });
//     }

//     // Check if username already exists (excluding current staff)
//     const checkQuery = `
//       SELECT staff_id 
//       FROM branch_staff 
//       WHERE username = $1 AND staff_id != $2
//     `;
    
//     const checkResult = await pool.query(checkQuery, [username, staffId]);

//     if (checkResult.rows.length > 0) {
//       return res.status(409).json({
//         success: false,
//         message: "Username already exists"
//       });
//     }

//     // Update username in branch_staff table
//     const updateQuery = `
//       UPDATE branch_staff
//       SET username = $1
//       WHERE staff_id = $2
//       RETURNING staff_id, branch_id, username, staff_name, role, created_at
//     `;

//     const result = await pool.query(updateQuery, [username, staffId]);

//     if (result.rows.length === 0) {
//       return res.status(404).json({
//         success: false,
//         message: "Staff not found"
//       });
//     }

//     return res.status(200).json({
//       success: true,
//       message: "Username updated successfully",
//       staff_id: result.rows[0].staff_id,
//       branch_id: result.rows[0].branch_id,
//       username: result.rows[0].username,
//       staff_name: result.rows[0].staff_name,
//       role: result.rows[0].role,
//       created_at: result.rows[0].created_at
//     });

//   } catch (error) {
//     console.error("Error updating staff info:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       error: error.message
//     });
//   }
// };

// export const getStaffAddress = async (req, res) => {
//   try {
//     const { staffId } = req.staff;

//     if (!staffId) {
//       return res.status(400).json({
//         success: false,
//         message: "Staff ID not found in request"
//       });
//     }

//     const query = `
//       SELECT 
//         address_id,
//         staff_id,
//         house_no,
//         building_name,
//         street_name,
//         area,
//         landmark,
//         city,
//         state,
//         pincode,
//         country,
//         is_default,
//         created_at,
//         updated_at
//       FROM staff_addresses
//       WHERE staff_id = $1
//     `;

//     const result = await pool.query(query, [staffId]);

//     if (result.rows.length === 0) {
//       return res.status(200).json({
//         success: true,
//         address: null,
//         message: "No address found"
//       });
//     }

//     return res.status(200).json({
//       success: true,
//       address: result.rows[0]
//     });

//   } catch (error) {
//     console.error("Error fetching staff address:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       error: error.message
//     });
//   }
// };



// // staffAddressController.js - Create Address Function

// export const createStaffAddress = async (req, res) => {
//   try {
//     const { staffId } = req.staff;
//     const {
//       house_no,
//       building_name,
//       street_name,
//       area,
//       landmark,
//       city,
//       state,
//       pincode,
//       country,
//       is_default
//     } = req.body;

//     if (!staffId) {
//       return res.status(400).json({
//         success: false,
//         message: "Staff ID not found in request"
//       });
//     }

//     // Check if address already exists for this staff
//     const checkQuery = `
//       SELECT address_id 
//       FROM staff_addresses 
//       WHERE staff_id = $1
//     `;
    
//     const checkResult = await pool.query(checkQuery, [staffId]);

//     if (checkResult.rows.length > 0) {
//       return res.status(409).json({
//         success: false,
//         message: "Address already exists. Please update the existing address instead."
//       });
//     }

//     // Required fields validation
//     if (!area || !city || !state || !pincode) {
//       return res.status(400).json({
//         success: false,
//         message: "Area, city, state, and pincode are required"
//       });
//     }

//     // Pincode validation (6 digits)
//     if (!/^\d{6}$/.test(pincode)) {
//       return res.status(400).json({
//         success: false,
//         message: "Pincode must be exactly 6 digits"
//       });
//     }

//     // Generate unique address_id
//     const address_id = uuidv4();

//     const insertQuery = `
//       INSERT INTO staff_addresses (
//         address_id,
//         staff_id,
//         house_no,
//         building_name,
//         street_name,
//         area,
//         landmark,
//         city,
//         state,
//         pincode,
//         country,
//         is_default,
//         created_at,
//         updated_at
//       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now(), now())
//       RETURNING *
//     `;

//     const values = [
//       address_id,
//       staffId,
//       house_no || null,
//       building_name || null,
//       street_name || null,
//       area,
//       landmark || null,
//       city,
//       state,
//       pincode,
//       country || 'India',
//       is_default || false
//     ];

//     const result = await pool.query(insertQuery, values);

//     return res.status(201).json({
//       success: true,
//       message: "Address created successfully",
//       address: result.rows[0]
//     });

//   } catch (error) {
//     console.error("Error creating staff address:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       error: error.message
//     });
//   }
// };


// export const updateStaffAddress = async (req, res) => {
//   try {
//     const { staffId } = req.staff;
//     const {
//       house_no,
//       building_name,
//       street_name,
//       area,
//       landmark,
//       city,
//       state,
//       pincode,
//       country,
//       is_default
//     } = req.body;

//     if (!staffId) {
//       return res.status(400).json({
//         success: false,
//         message: "Staff ID not found in request"
//       });
//     }

//     // Check if address exists for this staff
//     const checkQuery = `
//       SELECT address_id 
//       FROM staff_addresses 
//       WHERE staff_id = $1
//     `;
    
//     const checkResult = await pool.query(checkQuery, [staffId]);

//     if (checkResult.rows.length === 0) {
//       return res.status(404).json({
//         success: false,
//         message: "No address found. Please create an address first."
//       });
//     }

//     // Required fields validation
//     if (!area || !city || !state || !pincode) {
//       return res.status(400).json({
//         success: false,
//         message: "Area, city, state, and pincode are required"
//       });
//     }

//     // Pincode validation (6 digits)
//     if (!/^\d{6}$/.test(pincode)) {
//       return res.status(400).json({
//         success: false,
//         message: "Pincode must be exactly 6 digits"
//       });
//     }

//     const updateQuery = `
//       UPDATE staff_addresses
//       SET 
//         house_no = $1,
//         building_name = $2,
//         street_name = $3,
//         area = $4,
//         landmark = $5,
//         city = $6,
//         state = $7,
//         pincode = $8,
//         country = $9,
//         is_default = $10,
//         updated_at = now()
//       WHERE staff_id = $11
//       RETURNING *
//     `;

//     const values = [
//       house_no || null,
//       building_name || null,
//       street_name || null,
//       area,
//       landmark || null,
//       city,
//       state,
//       pincode,
//       country || 'India',
//       is_default || false,
//       staffId
//     ];

//     const result = await pool.query(updateQuery, values);

//     return res.status(200).json({
//       success: true,
//       message: "Address updated successfully",
//       address: result.rows[0]
//     });

//   } catch (error) {
//     console.error("Error updating staff address:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//       error: error.message
//     });
//   }
// };




// export const changeStaffPassword = async (req, res) => {
//   const { currentPassword, newPassword } = req.body;
//   const { staffId } = req.staff;

//   // Log request (backend only)
//   logger.info("Password change attempt initiated", {
//     staffId,
//     timestamp: new Date().toISOString(),
//     ip: req.ip,
//     userAgent: req.get("user-agent")
//   });

//   try {
//     // Validation - Generic error message
//     if (!currentPassword || !newPassword) {
//       logger.warn("Password change validation failed - missing fields", {
//         staffId,
//         missingCurrent: !currentPassword,
//         missingNew: !newPassword
//       });

//       return res.status(400).json({
//         success: false,
//         message: "Invalid request. Please check all fields."
//       });
//     }

//     // Password strength validation - Generic message
//     if (newPassword.length < 6) {
//       logger.warn("Password change failed - weak password", {
//         staffId,
//         passwordLength: newPassword.length
//       });

//       return res.status(400).json({
//         success: false,
//         message: "Password must be at least 6 characters long."
//       });
//     }

//     // Prevent same password - Generic message
//     if (currentPassword === newPassword) {
//       logger.warn("Password change failed - same password attempted", {
//         staffId
//       });

//       return res.status(400).json({
//         success: false,
//         message: "Please choose a different password."
//       });
//     }

//     // Fetch staff record
//     const result = await pool.query(
//       `SELECT staff_id, staff_name, password_hash, branch_id, role, username
//        FROM branch_staff
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     // Generic error - don't reveal if user exists or not
//     if (result.rows.length === 0) {
//       logger.error("Password change failed - staff not found", {
//         staffId,
//         timestamp: new Date().toISOString()
//       });

//       return res.status(401).json({
//         success: false,
//         message: "Authentication failed. Please try again."
//       });
//     }

//     const staff = result.rows[0];

//     // Verify current password
//     const isPasswordValid = await bcrypt.compare(
//       currentPassword,
//       staff.password_hash
//     );

//     // Generic error - don't reveal which credential is wrong
//     if (!isPasswordValid) {
//       logger.warn("Password change failed - invalid current password", {
//         staffId,
//         username: staff.username,
//         timestamp: new Date().toISOString()
//       });

//       return res.status(401).json({
//         success: false,
//         message: "Authentication failed. Please check your credentials."
//       });
//     }

//     // Hash new password with increased rounds for production
//     const newPasswordHash = await bcrypt.hash(newPassword, 12);

//     // Update password in database
//     const updateResult = await pool.query(
//       `UPDATE branch_staff
//        SET password_hash = $1
         
//        WHERE staff_id = $2
//        RETURNING staff_id, staff_name, username, role, created_at`,
//       [newPasswordHash, staffId]
//     );

//     // Success log with details (backend only)
//     logger.info("Password changed successfully", {
//       staffId,
//       username: staff.username,
//       role: staff.role,
//       branchId: staff.branch_id,
//       timestamp: new Date().toISOString()
//     });

//     // Clean response - minimal info to frontend
//     return res.status(200).json({
//       success: true,
//       message: "Password updated successfully."
//     });

//   } catch (error) {
//     // Detailed error logging (backend only)
//     logger.error("Password change internal error", {
//       staffId,
//       errorMessage: error.message,
//       errorStack: error.stack,
//       errorCode: error.code,
//       timestamp: new Date().toISOString()
//     });

//     // Generic error to frontend - no stack traces or details
//     return res.status(500).json({
//       success: false,
//       message: "Unable to process your request. Please try again later."
//     });
//   }
// };






