import pool from "../data-source.js";
import dotenv from "dotenv";
dotenv.config();
import { generateBusinessId ,generateBranchId,generateCategoryId,generateProductId} from "../logic/create-ids.js";
import { log } from "../utilities/winston-log-product.js";
import crypto from "crypto";


export const createCategory = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  try {
    const { branch_id, category_name, description } = req.body;

    if (!branch_id || !category_name) {
      log.validation.failed("createCategory", "branch_id and category_name are required", { reqId });
      return res.status(400).json({ message: "branch_id and category_name are required" });
    }

    const seqResult = await pool.query(
      "SELECT COUNT(*) FROM categories WHERE branch_id = $1",
      [branch_id]
    );
    const sequence = parseInt(seqResult.rows[0].count) + 1;

    const category_id = generateCategoryId(category_name, branch_id, sequence);

    const insertQuery = `
      INSERT INTO categories (branch_id, category_id, category_name, description, image_path)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;
    const values = [branch_id, category_id, category_name, description || null, null];

    const result = await pool.query(insertQuery, values);

    log.category.created(category_id, branch_id, { reqId, categoryName: category_name });

    return res.status(201).json({
      message: "Category created successfully",
      category: result.rows[0],
    });

  } catch (err) {
    log.error("createCategory failed", { reqId, error: err.message, stack: err.stack });
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const createProduct = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  try {
    const { product_name, description, category_id } = req.body;

    const customerId = req.admin?.customer_id;
    if (!customerId) {
      log.validation.failed("createProduct", "No customer ID", { reqId });
      return res.status(401).json({ message: "Unauthorized: No customer ID" });
    }

    if (!category_id || !product_name) {
      log.validation.failed("createProduct", "Category ID and Product Name are required", { reqId });
      return res.status(400).json({ message: "Category ID and Product Name are required" });
    }

    const checkQuery = `
      SELECT cat.category_id
      FROM categories cat
      JOIN branches b ON b.branch_id = cat.branch_id
      JOIN businesses br ON br.business_id = b.business_id
      WHERE cat.category_id = $1 AND br.customer_id = $2
    `;
    const result = await pool.query(checkQuery, [category_id, customerId]);
    if (result.rows.length === 0) {
      log.ownership.denied("category", category_id, customerId, { reqId });
      return res.status(403).json({ message: "Category does not belong to this customer" });
    }

    const seqResult = await pool.query(
      "SELECT COUNT(*) FROM products WHERE category_id = $1",
      [category_id]
    );
    const sequence = parseInt(seqResult.rows[0].count) + 1;
    const product_id = generateProductId(product_name, category_id, sequence);

    const insertQuery = `
      INSERT INTO products (category_id, product_id, product_name, description, image, created_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      RETURNING *
    `;
    const insertResult = await pool.query(insertQuery, [
      category_id,
      product_id,
      product_name,
      description || null,
      null,
    ]);

    log.product.created(product_id, category_id, { reqId, customerId, productName: product_name });

    return res.status(201).json({
      message: "Product created successfully",
      product: insertResult.rows[0],
    });
  } catch (err) {
    log.error("createProduct failed", { reqId, error: err.message, stack: err.stack });
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const createProductVariant = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const { product_id, variant_name, price } = req.body;

  const VALID_VARIANTS = ["half", "full", "small", "medium", "large", "only"];
  if (!product_id || !variant_name || price == null) {
    log.validation.failed("createProductVariant", "All fields are required", { reqId });
    return res.status(400).json({ message: "All fields are required" });
  }
  if (!VALID_VARIANTS.includes(variant_name)) {
    log.validation.failed("createProductVariant", "Invalid variant name", { reqId, variantName: variant_name });
    return res.status(400).json({ message: "Invalid variant name" });
  }
  if (parseFloat(price) <= 0) {
    log.validation.failed("createProductVariant", "Price must be greater than 0", { reqId, price });
    return res.status(400).json({ message: "Price must be greater than 0" });
  }

  try {
    const variant_id = `${product_id}-${variant_name}`;

    const query = `
      INSERT INTO product_variants (product_id, variant_id, variant_name, price)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (product_id, variant_name) DO NOTHING
      RETURNING *
    `;
    const { rows } = await pool.query(query, [
      product_id,
      variant_id,
      variant_name,
      parseFloat(price),
    ]);

    if (rows.length === 0) {
      log.variant.conflict(product_id, variant_name, { reqId });
      return res
        .status(409)
        .json({ message: "This variant already exists for the product" });
    }

    log.variant.created(variant_id, product_id, variant_name, price, { reqId });

    res.status(201).json({ message: "Variant created successfully", variant: rows[0] });
  } catch (err) {
    log.error("createProductVariant failed", { reqId, error: err.message, stack: err.stack });
    res.status(500).json({ message: "Failed to create variant" });
  }
};


// import pool from "../data-source.js";
// import dotenv from "dotenv";
// dotenv.config();
// import { generateBusinessId ,generateBranchId,generateCategoryId,generateProductId} from "../logic/create-ids.js";
// import logger from "../utilities/winston-log-product.js";
// import crypto from "crypto";


// export const createCategory = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { branch_id, category_name, description } = req.body;

//     if (!branch_id || !category_name) {
//       logger.warn({
//         message: "Create-category: Validation failed",
//         reqId
//       });
//       return res.status(400).json({ message: "branch_id and category_name are required" });
//     }

//     const seqResult = await pool.query(
//       "SELECT COUNT(*) FROM categories WHERE branch_id = $1",
//       [branch_id]
//     );
//     const sequence = parseInt(seqResult.rows[0].count) + 1;

//     const category_id = generateCategoryId(category_name, branch_id, sequence);

//     const insertQuery = `
//       INSERT INTO categories (branch_id, category_id, category_name, description, image_path)
//       VALUES ($1, $2, $3, $4, $5)
//       RETURNING *
//     `;
//     const values = [branch_id, category_id, category_name, description || null, null];

//     const result = await pool.query(insertQuery, values);

//     logger.info({
//       message: "Create-category: Success",
//       reqId,
//       branchId: branch_id,
//       categoryId: category_id
//     });

//     return res.status(201).json({
//       message: "Category created successfully",
//       category: result.rows[0],
//     });

//   } catch (err) {
//     logger.error({
//       message: "Create-category: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ message: "Internal server error" });
//   }
// };

// export const createProduct = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   try {
//     const { product_name, description, category_id } = req.body;

//     const customerId = req.admin?.customer_id;
//     if (!customerId) {
//       logger.warn({
//         message: "Create-product: Validation failed",
//         reqId
//       });
//       return res.status(401).json({ message: "Unauthorized: No customer ID" });
//     }

//     if (!category_id || !product_name) {
//       logger.warn({
//         message: "Create-product: Validation failed",
//         reqId
//       });
//       return res.status(400).json({ message: "Category ID and Product Name are required" });
//     }

//     const checkQuery = `
//       SELECT cat.category_id
//       FROM categories cat
//       JOIN branches b ON b.branch_id = cat.branch_id
//       JOIN businesses br ON br.business_id = b.business_id
//       WHERE cat.category_id = $1 AND br.customer_id = $2
//     `;
//     const result = await pool.query(checkQuery, [category_id, customerId]);
//     if (result.rows.length === 0) {
//       logger.warn({
//         message: "Create-product: Validation failed",
//         reqId
//       });
//       return res.status(403).json({ message: "Category does not belong to this customer" });
//     }

//     const seqResult = await pool.query(
//       "SELECT COUNT(*) FROM products WHERE category_id = $1",
//       [category_id]
//     );
//     const sequence = parseInt(seqResult.rows[0].count) + 1;
//     const product_id = generateProductId(product_name, category_id, sequence);

//     const insertQuery = `
//       INSERT INTO products (category_id, product_id, product_name, description, image, created_at)
//       VALUES ($1, $2, $3, $4, $5, NOW())
//       RETURNING *
//     `;
//     const insertResult = await pool.query(insertQuery, [
//       category_id,
//       product_id,
//       product_name,
//       description || null,
//       null,
//     ]);

//     logger.info({
//       message: "Create-product: Success",
//       reqId,
//       customerId: customerId,
//       productId: product_id
//     });

//     return res.status(201).json({
//       message: "Product created successfully",
//       product: insertResult.rows[0],
//     });
//   } catch (err) {
//     logger.error({
//       message: "Create-product: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ message: "Internal server error" });
//   }
// };

// export const createProductVariant = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { product_id, variant_name, price } = req.body;

//   const VALID_VARIANTS = ["half", "full", "small", "medium", "large", "only"];
//   if (!product_id || !variant_name || price == null) {
//     logger.warn({
//       message: "Create-variant: Validation failed",
//       reqId
//     });
//     return res.status(400).json({ message: "All fields are required" });
//   }
//   if (!VALID_VARIANTS.includes(variant_name)) {
//     logger.warn({
//       message: "Create-variant: Validation failed",
//       reqId
//     });
//     return res.status(400).json({ message: "Invalid variant name" });
//   }
//   if (parseFloat(price) <= 0) {
//     logger.warn({
//       message: "Create-variant: Validation failed",
//       reqId
//     });
//     return res.status(400).json({ message: "Price must be greater than 0" });
//   }

//   try {
//     const variant_id = `${product_id}-${variant_name}`;

//     const query = `
//       INSERT INTO product_variants (product_id, variant_id, variant_name, price)
//       VALUES ($1, $2, $3, $4)
//       ON CONFLICT (product_id, variant_name) DO NOTHING
//       RETURNING *
//     `;
//     const { rows } = await pool.query(query, [
//       product_id,
//       variant_id,
//       variant_name,
//       parseFloat(price),
//     ]);

//     if (rows.length === 0) {
//       logger.warn({
//         message: "Create-variant: Conflict",
//         reqId
//       });
//       return res
//         .status(409)
//         .json({ message: "This variant already exists for the product" });
//     }

//     logger.info({
//       message: "Create-variant: Success",
//       reqId,
//       productId: product_id,
//       variantName: variant_name
//     });

//     res.status(201).json({ message: "Variant created successfully", variant: rows[0] });
//   } catch (err) {
//     logger.error({
//       message: "Create-variant: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ message: "Failed to create variant" });
//   }
// };