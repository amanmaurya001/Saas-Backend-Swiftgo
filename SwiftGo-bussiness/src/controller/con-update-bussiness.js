import pool from "../data-source.js";
import { createImageUploader } from "../utilities/createImageUploader.js";
import { log } from "../utility/winston-log-bussiness.js";
import crypto from "crypto";
import validator from 'validator';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const window = new JSDOM('').window;
const DOMPurify = createDOMPurify(window);

const uploadBusiness = createImageUploader("business");
const uploadBranch = createImageUploader("branches");

// Sanitize input
const sanitize = (input) => {
  if (typeof input !== 'string') return input;
  return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
};

// Detect SQL injection
const hasSQLInjection = (input) => {
  if (typeof input !== 'string') return false;
  const patterns = [
    /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|UNION|DECLARE)\b)/gi,
    /(--|;|\/\*|\*\/|xp_|sp_)/gi,
    /(\bOR\b|\bAND\b).*?=.*?/gi
  ];
  return patterns.some(p => p.test(input));
};

// Detect NoSQL injection
const hasNoSQLInjection = (obj) => {
  const str = JSON.stringify(obj);
  const patterns = [/\$where/gi, /\$ne/gi, /\$gt/gi, /\$regex/gi, /\$or/gi];
  return patterns.some(p => p.test(str));
};

// Detect script tags
const hasScriptTags = (input) => {
  if (typeof input !== 'string') return false;
  const patterns = [
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
    /javascript:/gi,
    /on\w+\s*=/gi
  ];
  return patterns.some(p => p.test(input));
};

export const updateBusiness = (req, res) => {
  const requestId = crypto.randomBytes(6).toString("hex");
  const startTime = Date.now();

  uploadBusiness(req, res, async () => {
    try {
      const {
        businessId,
        business_name,
        business_username,
        business_description,
        email,
        phone_no,
        website,
      } = req.body;

      // NoSQL injection check
      if (hasNoSQLInjection(req.body)) {
        log.security('NoSQL injection detected', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Security violation detected' });
      }

      // Required field
      if (!businessId) {
        log.warn('Missing businessId', { requestId });
        return res.status(400).json({ message: "Business ID required" });
      }

      // Sanitize and validate businessId
      const cleanBusinessId = sanitize(businessId);
      if (hasSQLInjection(cleanBusinessId) || hasScriptTags(cleanBusinessId)) {
        log.security('Malicious businessId', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Invalid business ID' });
      }
      if (cleanBusinessId.length < 3 || cleanBusinessId.length > 100) {
        return res.status(400).json({ message: 'Business ID length invalid' });
      }

      // Verify ownership
      const customerId = req.admin.customer_id;
      const { rows: ownerCheck } = await pool.query(
        `SELECT business_id FROM businesses WHERE business_id=$1 AND customer_id=$2`,
        [cleanBusinessId, customerId]
      );

      if (!ownerCheck.length) {
        log.security('Unauthorized business access attempt', {
          customerId,
          businessId: cleanBusinessId,
          ip: req.ip,
          requestId
        });
        return res.status(403).json({ message: "Unauthorized: Business not owned by you" });
      }

      // Validate and sanitize fields
      const errors = [];

      // Business name
      let cleanName = business_name;
      if (business_name !== undefined) {
        cleanName = sanitize(business_name);
        if (hasSQLInjection(cleanName) || hasScriptTags(cleanName)) {
          errors.push('business_name contains malicious content');
        }
        if (cleanName.length < 2 || cleanName.length > 100) {
          errors.push('business_name must be 2-100 characters');
        }
      }

      // Business username
      let cleanUsername = business_username;
      if (business_username !== undefined) {
        cleanUsername = sanitize(business_username);
        if (!/^[a-zA-Z0-9_-]+$/.test(cleanUsername)) {
          errors.push('business_username can only contain letters, numbers, - and _');
        }
        if (cleanUsername.length < 3 || cleanUsername.length > 50) {
          errors.push('business_username must be 3-50 characters');
        }
      }

      // Email
      let cleanEmail = email;
      if (email !== undefined) {
        cleanEmail = sanitize(email);
        if (!validator.isEmail(cleanEmail)) {
          errors.push('Invalid email format');
        }
      }

      // Phone
      let cleanPhone = phone_no;
      if (phone_no !== undefined) {
        cleanPhone = sanitize(phone_no);
        if (!validator.isMobilePhone(cleanPhone, 'any')) {
          errors.push('Invalid phone number');
        }
      }

      // Description
      let cleanDesc = business_description;
      if (business_description !== undefined) {
        cleanDesc = sanitize(business_description);
        if (hasSQLInjection(cleanDesc) || hasScriptTags(cleanDesc)) {
          errors.push('business_description contains malicious content');
        }
        if (cleanDesc.length > 500) {
          errors.push('business_description max 500 characters');
        }
      }

      // Website
      let cleanWebsite = website;
      if (website !== undefined) {
        cleanWebsite = sanitize(website);
        if (!validator.isURL(cleanWebsite, { require_protocol: false })) {
          errors.push('Invalid website URL');
        }
      }

      if (errors.length > 0) {
        log.warn('Validation failed', { errors, requestId });
        return res.status(400).json({ message: 'Validation failed', errors });
      }

      const logoUrl = req.cloudinaryImage?.url || null;

      const query = `
        UPDATE businesses
        SET business_name = $1,
            business_username = $2,
            business_description = $3,
            email = $4,
            phone_no = $5,
            website = $6
            ${logoUrl ? ", logo_path = $8" : ""}
        WHERE business_id = $7
        RETURNING *;
      `;

      const values = logoUrl
        ? [cleanName, cleanUsername, cleanDesc, cleanEmail, cleanPhone, cleanWebsite, cleanBusinessId, logoUrl]
        : [cleanName, cleanUsername, cleanDesc, cleanEmail, cleanPhone, cleanWebsite, cleanBusinessId];

      const { rows } = await pool.query(query, values);

      const duration = Date.now() - startTime;
      
      log.business.updated(cleanBusinessId, {
        requestId,
        userId: customerId,
        logoUpdated: !!logoUrl,
        durationMs: duration
      });

      log.performance('updateBusiness', duration, { requestId, businessId: cleanBusinessId });

      return res.status(200).json({
        message: "Business updated successfully",
        data: rows[0],
      });
    } catch (error) {
      const duration = Date.now() - startTime;
      
      log.error('Update business failed', {
        requestId,
        userId: req.admin?.customer_id,
        error: error.message,
        stack: error.stack,
        durationMs: duration
      });

      return res.status(500).json({ 
        message: "Server error", 
        error: error.message 
      });
    }
  });
};

export const updateBranch = (req, res) => {
  const requestId = crypto.randomBytes(6).toString("hex");
  const startTime = Date.now();

  uploadBranch(req, res, async () => {
    try {
      const {
        branchId,
        branch_name,
        address,
        city,
        state,
        pincode,
        phone_no,
        email,
        opening_hours,
      } = req.body;

      // NoSQL injection check
      if (hasNoSQLInjection(req.body)) {
        log.security('NoSQL injection detected', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Security violation detected' });
      }

      // Required field
      if (!branchId) {
        log.warn('Missing branchId', { requestId });
        return res.status(400).json({ message: "Branch ID required" });
      }

      // Sanitize and validate branchId
      const cleanBranchId = sanitize(branchId);
      if (hasSQLInjection(cleanBranchId) || hasScriptTags(cleanBranchId)) {
        log.security('Malicious branchId', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Invalid branch ID' });
      }
      if (cleanBranchId.length < 3 || cleanBranchId.length > 100) {
        return res.status(400).json({ message: 'Branch ID length invalid' });
      }

      // Verify ownership
      const customerId = req.admin.customer_id;
      const { rows: ownerCheck } = await pool.query(
        `SELECT b.branch_id
         FROM branches b
         JOIN businesses bus ON b.business_id = bus.business_id
         WHERE b.branch_id=$1 AND bus.customer_id=$2`,
        [cleanBranchId, customerId]
      );

      if (!ownerCheck.length) {
        log.security('Unauthorized branch access attempt', {
          customerId,
          branchId: cleanBranchId,
          ip: req.ip,
          requestId
        });
        return res.status(403).json({ message: "Unauthorized: Branch not owned by you" });
      }

      // Validate and sanitize fields
      const errors = [];

      // Branch name
      let cleanName = branch_name;
      if (branch_name !== undefined) {
        cleanName = sanitize(branch_name);
        if (hasSQLInjection(cleanName) || hasScriptTags(cleanName)) {
          errors.push('branch_name contains malicious content');
        }
        if (cleanName.length < 2 || cleanName.length > 100) {
          errors.push('branch_name must be 2-100 characters');
        }
      }

      // Address
      let cleanAddress = address;
      if (address !== undefined) {
        cleanAddress = sanitize(address);
        if (hasSQLInjection(cleanAddress) || hasScriptTags(cleanAddress)) {
          errors.push('address contains malicious content');
        }
        if (cleanAddress.length < 5 || cleanAddress.length > 200) {
          errors.push('address must be 5-200 characters');
        }
      }

      // City
      let cleanCity = city;
      if (city !== undefined) {
        cleanCity = sanitize(city);
        if (hasSQLInjection(cleanCity) || hasScriptTags(cleanCity)) {
          errors.push('city contains malicious content');
        }
        if (cleanCity.length < 2 || cleanCity.length > 50) {
          errors.push('city must be 2-50 characters');
        }
      }

      // State
      let cleanState = state;
      if (state !== undefined) {
        cleanState = sanitize(state);
        if (hasSQLInjection(cleanState) || hasScriptTags(cleanState)) {
          errors.push('state contains malicious content');
        }
        if (cleanState.length < 2 || cleanState.length > 50) {
          errors.push('state must be 2-50 characters');
        }
      }

      // Pincode
      let cleanPincode = pincode;
      if (pincode !== undefined) {
        cleanPincode = sanitize(pincode);
        if (!/^[0-9]+$/.test(cleanPincode)) {
          errors.push('pincode must contain only numbers');
        }
        if (cleanPincode.length < 4 || cleanPincode.length > 10) {
          errors.push('pincode must be 4-10 digits');
        }
      }

      // Phone
      let cleanPhone = phone_no;
      if (phone_no !== undefined) {
        cleanPhone = sanitize(phone_no);
        if (!validator.isMobilePhone(cleanPhone, 'any')) {
          errors.push('Invalid phone number');
        }
      }

      // Email
      let cleanEmail = email;
      if (email !== undefined) {
        cleanEmail = sanitize(email);
        if (!validator.isEmail(cleanEmail)) {
          errors.push('Invalid email format');
        }
      }

      // Opening hours
      let cleanHours = opening_hours;
      if (opening_hours !== undefined) {
        cleanHours = sanitize(opening_hours);
        if (hasSQLInjection(cleanHours) || hasScriptTags(cleanHours)) {
          errors.push('opening_hours contains malicious content');
        }
        if (cleanHours.length > 100) {
          errors.push('opening_hours max 100 characters');
        }
      }

      if (errors.length > 0) {
        log.warn('Validation failed', { errors, requestId });
        return res.status(400).json({ message: 'Validation failed', errors });
      }

      const imageUrl = req.cloudinaryImage?.url || null;

      const fields = [];
      const values = [];
      let idx = 1;

      if (cleanName !== undefined) {
        fields.push(`branch_name = $${idx++}`);
        values.push(cleanName);
      }
      if (cleanAddress !== undefined) {
        fields.push(`address = $${idx++}`);
        values.push(cleanAddress);
      }
      if (cleanCity !== undefined) {
        fields.push(`city = $${idx++}`);
        values.push(cleanCity);
      }
      if (cleanState !== undefined) {
        fields.push(`state = $${idx++}`);
        values.push(cleanState);
      }
      if (cleanPincode !== undefined) {
        fields.push(`pincode = $${idx++}`);
        values.push(cleanPincode);
      }
      if (cleanPhone !== undefined) {
        fields.push(`phone_no = $${idx++}`);
        values.push(cleanPhone);
      }
      if (cleanEmail !== undefined) {
        fields.push(`email = $${idx++}`);
        values.push(cleanEmail);
      }
      if (cleanHours !== undefined) {
        fields.push(`opening_hours = $${idx++}`);
        values.push(cleanHours);
      }
      if (imageUrl) {
        fields.push(`image_path = $${idx++}`);
        values.push(imageUrl);
      }

      values.push(cleanBranchId);

      const query = `
        UPDATE branches
        SET ${fields.join(", ")}
        WHERE branch_id = $${idx}
        RETURNING *;
      `;

      const { rows } = await pool.query(query, values);

      const duration = Date.now() - startTime;

      log.branch.updated(cleanBranchId, {
        requestId,
        userId: customerId,
        imageUpdated: !!imageUrl,
        durationMs: duration
      });

      log.performance('updateBranch', duration, { requestId, branchId: cleanBranchId });

      return res.status(200).json({
        message: "Branch updated successfully",
        data: rows[0],
      });
    } catch (error) {
      const duration = Date.now() - startTime;

      log.error('Update branch failed', {
        requestId,
        userId: req.admin?.customer_id,
        error: error.message,
        stack: error.stack,
        durationMs: duration
      });

      return res.status(500).json({ 
        message: "Server error", 
        error: error.message 
      });
    }
  });
};

// import pool from "../data-source.js";
// import { createImageUploader } from "../utilities/createImageUploader.js";
// import logger from "../utility/winston-log-bussiness.js";
// import crypto from "crypto";

// const uploadBusiness = createImageUploader("business");
// const uploadBranch = createImageUploader("branches");

// export const updateBusiness = (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   uploadBusiness(req, res, async () => {
//     try {
//       const {
//         businessId,
//         business_name,
//         business_username,
//         business_description,
//         email,
//         phone_no,
//         website,
//       } = req.body;

//       if (!businessId) {
//         logger.warn({ message: "UpdateBusiness: Validation failed", reqId });
//         return res.status(400).json({ message: "Business ID required" });
//       }

//       const logoUrl = req.cloudinaryImage?.url || null;

//       const query = `
//         UPDATE businesses
//         SET business_name = $1,
//             business_username = $2,
//             business_description = $3,
//             email = $4,
//             phone_no = $5,
//             website = $6
//             ${logoUrl ? ", logo_path = $8" : ""}
//         WHERE business_id = $7
//         RETURNING *;
//       `;

//       const values = logoUrl
//         ? [business_name, business_username, business_description, email, phone_no, website, businessId, logoUrl]
//         : [business_name, business_username, business_description, email, phone_no, website, businessId];

//       const { rows } = await pool.query(query, values);

//       logger.info({
//         message: "UpdateBusiness: Success",
//         reqId,
//         userId: req.admin?.customer_id,
//         businessId: businessId,
//       });

//       return res.status(200).json({
//         message: "Business updated successfully",
//         data: rows[0],
//       });
//     } catch (error) {
//       logger.error({
//         message: "UpdateBusiness: Failed",
//         reqId,
//         error: error.message,
//         stack: error.stack,
//       });
//       return res.status(500).json({ message: "Server error", error: error.message });
//     }
//   });
// };

// export const updateBranch = (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");

//   uploadBranch(req, res, async () => {
//     try {
//       const {
//         branchId,
//         branch_name,
//         address,
//         city,
//         state,
//         pincode,
//         phone_no,
//         email,
//         opening_hours,
//       } = req.body;

//       if (!branchId) {
//         logger.warn({ message: "UpdateBranch: Validation failed", reqId });
//         return res.status(400).json({ message: "Branch ID required" });
//       }

//       const imageUrl = req.cloudinaryImage?.url || null;

//       const fields = [
//         "branch_name",
//         "address",
//         "city",
//         "state",
//         "pincode",
//         "phone_no",
//         "email",
//         "opening_hours"
//       ];

//       const values = [
//         branch_name,
//         address,
//         city,
//         state,
//         pincode,
//         phone_no,
//         email,
//         opening_hours
//       ];

//       if (imageUrl) {
//         fields.push("image_path");
//         values.push(imageUrl);
//       }

//       values.push(branchId);

//       const query = `
//         UPDATE branches
//         SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(", ")}
//         WHERE branch_id = $${values.length}
//         RETURNING *;
//       `;

//       const { rows } = await pool.query(query, values);

//       logger.info({
//         message: "UpdateBranch: Success",
//         reqId,
//         userId: req.admin?.customer_id,
//         branchId: branchId,
//       });

//       return res.status(200).json({
//         message: "Branch updated successfully",
//         data: rows[0],
//       });
//     } catch (error) {
//       logger.error({
//         message: "UpdateBranch: Failed",
//         reqId,
//         error: error.message,
//         stack: error.stack,
//       });
//       return res.status(500).json({ message: "Server error", error: error.message });
//     }
//   });
// };
