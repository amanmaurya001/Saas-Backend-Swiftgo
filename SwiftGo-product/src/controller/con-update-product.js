import pool from "../data-source.js";
import { createImageUploader } from "../utilities/createImageUploader.js";
import { log } from "../utilities/winston-log-product.js";
import crypto from "crypto";
import validator from 'validator';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

const window = new JSDOM('').window;
const DOMPurify = createDOMPurify(window);

const uploadCategory = createImageUploader("categories");
const uploadProduct = createImageUploader("products");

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

export const updateCategory = (req, res) => {
  const requestId = crypto.randomBytes(6).toString("hex");
  const startTime = Date.now();

  uploadCategory(req, res, async () => {
    try {
      const { categoryId, category_name, description } = req.body;

      // NoSQL injection check
      if (hasNoSQLInjection(req.body)) {
        log.security('NoSQL injection detected', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Security violation detected' });
      }

      // Required field
      if (!categoryId) {
        log.warn('Missing categoryId', { requestId });
        return res.status(400).json({ message: "Category ID required" });
      }

      // Sanitize and validate categoryId
      const cleanCategoryId = sanitize(categoryId);
      if (hasSQLInjection(cleanCategoryId) || hasScriptTags(cleanCategoryId)) {
        log.security('Malicious categoryId', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Invalid category ID' });
      }
      if (cleanCategoryId.length < 3 || cleanCategoryId.length > 100) {
        return res.status(400).json({ message: 'Category ID length invalid' });
      }

      // Verify ownership
      const customerId = req.admin.customer_id;
      const { rows: ownerCheck } = await pool.query(
        `SELECT c.category_id
         FROM categories c
         JOIN branches b ON c.branch_id = b.branch_id
         JOIN businesses bus ON b.business_id = bus.business_id
         WHERE c.category_id=$1 AND bus.customer_id=$2`,
        [cleanCategoryId, customerId]
      );

      if (!ownerCheck.length) {
        log.security('Unauthorized category access attempt', {
          customerId,
          categoryId: cleanCategoryId,
          ip: req.ip,
          requestId
        });
        return res.status(403).json({ message: "Unauthorized: Category not owned by you" });
      }

      // Validate and sanitize fields
      const errors = [];

      // Category name
      let cleanName = category_name;
      if (category_name !== undefined) {
        cleanName = sanitize(category_name);
        if (hasSQLInjection(cleanName) || hasScriptTags(cleanName)) {
          errors.push('category_name contains malicious content');
        }
        if (cleanName.length < 2 || cleanName.length > 100) {
          errors.push('category_name must be 2-100 characters');
        }
      }

      // Description
      let cleanDesc = description;
      if (description !== undefined) {
        cleanDesc = sanitize(description);
        if (hasSQLInjection(cleanDesc) || hasScriptTags(cleanDesc)) {
          errors.push('description contains malicious content');
        }
        if (cleanDesc.length > 500) {
          errors.push('description max 500 characters');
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
        fields.push(`category_name = $${idx++}`);
        values.push(cleanName);
      }
      if (cleanDesc !== undefined) {
        fields.push(`description = $${idx++}`);
        values.push(cleanDesc);
      }
      if (imageUrl) {
        fields.push(`image_path = $${idx++}`);
        values.push(imageUrl);
      }

      if (fields.length === 0) {
        return res.status(400).json({ message: 'No fields to update' });
      }

      values.push(cleanCategoryId);

      const query = `
        UPDATE categories
        SET ${fields.join(", ")}
        WHERE category_id = $${idx}
        RETURNING *;
      `;

      const { rows } = await pool.query(query, values);

      if (!rows.length) {
        log.warn('Category not found', { categoryId: cleanCategoryId, requestId });
        return res.status(404).json({ message: "Category not found" });
      }

      const duration = Date.now() - startTime;
      
      log.category.updated(cleanCategoryId, {
        requestId,
        userId: customerId,
        imageUpdated: !!imageUrl,
        durationMs: duration
      });

      log.performance('updateCategory', duration, { requestId, categoryId: cleanCategoryId });

      return res.status(200).json({
        message: "Category updated successfully",
        data: rows[0],
      });
    } catch (error) {
      const duration = Date.now() - startTime;
      
      log.error('Update category failed', {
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

export const updateProduct = (req, res) => {
  const requestId = crypto.randomBytes(6).toString("hex");
  const startTime = Date.now();

  uploadProduct(req, res, async () => {
    try {
      const { productId, product_name, description } = req.body;

      // NoSQL injection check
      if (hasNoSQLInjection(req.body)) {
        log.security('NoSQL injection detected', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Security violation detected' });
      }

      // Required field
      if (!productId) {
        log.warn('Missing productId', { requestId });
        return res.status(400).json({ message: "Product ID required" });
      }

      // Sanitize and validate productId
      const cleanProductId = sanitize(productId);
      if (hasSQLInjection(cleanProductId) || hasScriptTags(cleanProductId)) {
        log.security('Malicious productId', { requestId, ip: req.ip });
        return res.status(400).json({ message: 'Invalid product ID' });
      }
      if (cleanProductId.length < 3 || cleanProductId.length > 100) {
        return res.status(400).json({ message: 'Product ID length invalid' });
      }

      // Verify ownership
      const customerId = req.admin.customer_id;
      const { rows: ownerCheck } = await pool.query(
        `SELECT p.product_id
         FROM products p
         JOIN categories c ON p.category_id = c.category_id
         JOIN branches b ON c.branch_id = b.branch_id
         JOIN businesses bus ON b.business_id = bus.business_id
         WHERE p.product_id=$1 AND bus.customer_id=$2`,
        [cleanProductId, customerId]
      );

      if (!ownerCheck.length) {
        log.security('Unauthorized product access attempt', {
          customerId,
          productId: cleanProductId,
          ip: req.ip,
          requestId
        });
        return res.status(403).json({ message: "Unauthorized: Product not owned by you" });
      }

      // Validate and sanitize fields
      const errors = [];

      // Product name
      let cleanName = product_name;
      if (product_name !== undefined) {
        cleanName = sanitize(product_name);
        if (hasSQLInjection(cleanName) || hasScriptTags(cleanName)) {
          errors.push('product_name contains malicious content');
        }
        if (cleanName.length < 2 || cleanName.length > 150) {
          errors.push('product_name must be 2-150 characters');
        }
      }

      // Description
      let cleanDesc = description;
      if (description !== undefined) {
        cleanDesc = sanitize(description);
        if (hasSQLInjection(cleanDesc) || hasScriptTags(cleanDesc)) {
          errors.push('description contains malicious content');
        }
        if (cleanDesc.length > 1000) {
          errors.push('description max 1000 characters');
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
        fields.push(`product_name = $${idx++}`);
        values.push(cleanName);
      }
      if (cleanDesc !== undefined) {
        fields.push(`description = $${idx++}`);
        values.push(cleanDesc);
      }
      if (imageUrl) {
        fields.push(`image = $${idx++}`);
        values.push(imageUrl);
      }

      if (fields.length === 0) {
        return res.status(400).json({ message: 'No fields to update' });
      }

      values.push(cleanProductId);

      const query = `
        UPDATE products
        SET ${fields.join(", ")}
        WHERE product_id = $${idx}
        RETURNING *;
      `;

      const { rows } = await pool.query(query, values);

      if (!rows.length) {
        log.warn('Product not found', { productId: cleanProductId, requestId });
        return res.status(404).json({ message: "Product not found" });
      }

      const duration = Date.now() - startTime;
      
      log.product.updated(cleanProductId, {
        requestId,
        userId: customerId,
        imageUpdated: !!imageUrl,
        durationMs: duration
      });

      log.performance('updateProduct', duration, { requestId, productId: cleanProductId });

      return res.status(200).json({
        message: "Product updated successfully",
        data: rows[0],
      });
    } catch (error) {
      const duration = Date.now() - startTime;
      
      log.error('Update product failed', {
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
// import logger from "../utilities/winston-log-product.js";
// import crypto from "crypto";

// // ----------------------------------------------
// // CATEGORY IMAGE UPLOAD MIDDLEWARE
// // ----------------------------------------------
// const uploadCategory = createImageUploader("categories");

// // ----------------------------------------------
// // PRODUCT IMAGE UPLOAD MIDDLEWARE
// // ----------------------------------------------
// const uploadProduct = createImageUploader("products");

// // ==============================================
// // 🚀 UPDATE CATEGORY (PRODUCTION LOGGING)
// // ==============================================
// export const updateCategory = (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   uploadCategory(req, res, async () => {
//     try {
//       const { categoryId, category_name, description } = req.body;

//       if (!categoryId) {
//         logger.warn({
//           message: "UpdateCategory: Validation failed",
//           reqId
//         });
//         return res.status(400).json({ message: "Category ID required" });
//       }

//       const imageUrl = req.cloudinaryImage?.url || null;

//       const fields = ["category_name", "description"];
//       const values = [category_name, description];

//       if (imageUrl) {
//         fields.push("image_path");
//         values.push(imageUrl);
//       }

//       values.push(categoryId);

//       const query = `
//         UPDATE categories
//         SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(", ")}
//         WHERE category_id = $${values.length}
//         RETURNING *;
//       `;

//       const { rows } = await pool.query(query, values);

//       if (!rows.length) {
//         logger.warn({
//           message: "UpdateCategory: Not found",
//           reqId
//         });
//         return res.status(404).json({ message: "Category not found" });
//       }

//       logger.info({
//         message: "UpdateCategory: Success",
//         reqId,
//         categoryId
//       });

//       return res.status(200).json({
//         message: "Category updated successfully",
//         data: rows[0],
//       });
//     } catch (error) {
//       logger.error({
//         message: "UpdateCategory: Failed",
//         reqId,
//         error: error.message,
//         stack: error.stack
//       });
//       return res.status(500).json({ message: "Server error", error: error.message });
//     }
//   });
// };

// // ==============================================
// // 🚀 UPDATE PRODUCT (PRODUCTION LOGGING)
// // ==============================================
// export const updateProduct = (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   uploadProduct(req, res, async () => {
//     try {
//       const { productId, product_name, description } = req.body;

//       if (!productId) {
//         logger.warn({
//           message: "UpdateProduct: Validation failed",
//           reqId
//         });
//         return res.status(400).json({ message: "Product ID required" });
//       }

//       const imageUrl = req.cloudinaryImage?.url || null;

//       const fields = ["product_name", "description"];
//       const values = [product_name, description];

//       if (imageUrl) {
//         fields.push("image");
//         values.push(imageUrl);
//       }

//       values.push(productId);

//       const query = `
//         UPDATE products
//         SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(", ")}
//         WHERE product_id = $${values.length}
//         RETURNING *;
//       `;

//       const { rows } = await pool.query(query, values);

//       if (!rows.length) {
//         logger.warn({
//           message: "UpdateProduct: Not found",
//           reqId
//         });
//         return res.status(404).json({ message: "Product not found" });
//       }

//       logger.info({
//         message: "UpdateProduct: Success",
//         reqId,
//         productId
//       });

//       return res.status(200).json({
//         message: "Product updated successfully",
//         data: rows[0],
//       });
//     } catch (error) {
//       logger.error({
//         message: "UpdateProduct: Failed",
//         reqId,
//         error: error.message,
//         stack: error.stack
//       });
//       return res.status(500).json({ message: "Server error", error: error.message });
//     }
//   });
// };