import pool from "../data-source.js";
import dotenv from "dotenv";
dotenv.config();
import { log } from "../utilities/winston-log-product.js";
import crypto from "crypto";

export const deleteCategory = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const { categoryId } = req.body;

  if (!categoryId) {
    log.validation.failed("deleteCategory", "Category ID is required", { reqId });
    return res.status(400).json({ message: "Category ID is required" });
  }

  const customerId = req.admin?.customer_id;

  try {
    const result = await pool.query(
      `
      DELETE FROM categories
      WHERE category_id = $1
        AND branch_id IN (
          SELECT branch_id FROM branches
          WHERE business_id IN (
            SELECT business_id FROM businesses
            WHERE customer_id = $2
          )
        )
      RETURNING *;
      `,
      [categoryId, customerId]
    );

    if (result.rowCount === 0) {
      log.warn("deleteCategory: Category not found", { reqId, customerId, categoryId });
      return res.status(404).json({
        message: "Category not found under this customer",
      });
    }

    log.category.deleted(categoryId, { reqId, customerId });

    res.json({
      message: "Category deleted successfully",
      category: result.rows[0],
    });
  } catch (err) {
    log.error("deleteCategory failed", { reqId, error: err.message, stack: err.stack });
    res.status(500).json({ message: "Server error" });
  }
};

export const deleteProduct = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const { productId } = req.body;

  if (!productId) {
    log.validation.failed("deleteProduct", "Product ID is required", { reqId });
    return res.status(400).json({ message: "Product ID is required" });
  }

  const customerId = req.admin?.customer_id;

  try {
    const result = await pool.query(
      `
      DELETE FROM products
      WHERE product_id = $1
        AND category_id IN (
          SELECT category_id FROM categories
          WHERE branch_id IN (
            SELECT branch_id FROM branches
            WHERE business_id IN (
              SELECT business_id FROM businesses
              WHERE customer_id = $2
            )
          )
        )
      RETURNING *;
      `,
      [productId, customerId]
    );

    if (result.rowCount === 0) {
      log.warn("deleteProduct: Product not found", { reqId, customerId, productId });
      return res.status(404).json({
        message: "Product not found under this customer",
      });
    }

    log.product.deleted(productId, { reqId, customerId });

    res.json({
      message: "Product deleted successfully",
      product: result.rows[0],
    });
  } catch (err) {
    log.error("deleteProduct failed", { reqId, error: err.message, stack: err.stack });
    res.status(500).json({ message: "Server error" });
  }
};

export const deleteProductVariant = async (req, res) => {
  const reqId = crypto.randomBytes(6).toString("hex");
  const { variantId } = req.body;

  if (!variantId) {
    log.validation.failed("deleteProductVariant", "Variant ID is required", { reqId });
    return res.status(400).json({ message: "Variant ID is required" });
  }

  const customerId = req.admin?.customer_id;

  try {
    const result = await pool.query(
      `
      DELETE FROM product_variants
      WHERE variant_id = $1
        AND product_id IN (
          SELECT product_id FROM products
          WHERE category_id IN (
            SELECT category_id FROM categories
            WHERE branch_id IN (
              SELECT branch_id FROM branches
              WHERE business_id IN (
                SELECT business_id FROM businesses
                WHERE customer_id = $2
              )
            )
          )
        )
      RETURNING *;
      `,
      [variantId, customerId]
    );

    if (result.rowCount === 0) {
      log.warn("deleteProductVariant: Variant not found", { reqId, customerId, variantId });
      return res.status(404).json({
        message: "Product variant not found under this customer",
      });
    }

    log.variant.deleted(variantId, { reqId, customerId });

    res.json({
      message: "Product variant deleted successfully",
      variant: result.rows[0],
    });
  } catch (err) {
    log.error("deleteProductVariant failed", { reqId, error: err.message, stack: err.stack });
    res.status(500).json({ message: "Server error" });
  }
};

// import pool from "../data-source.js";
// import dotenv from "dotenv";
// dotenv.config();
// import logger from "../utilities/winston-log-product.js";
// import crypto from "crypto";

// export const deleteCategory = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { categoryId } = req.body;

//   if (!categoryId) {
//     logger.warn({
//       message: "Delete-category: Validation failed",
//       reqId
//     });
//     return res.status(400).json({ message: "Category ID is required" });
//   }

//   const customerId = req.admin?.customer_id;

//   try {
//     const result = await pool.query(
//       `
//       DELETE FROM categories
//       WHERE category_id = $1
//         AND branch_id IN (
//           SELECT branch_id FROM branches
//           WHERE business_id IN (
//             SELECT business_id FROM businesses
//             WHERE customer_id = $2
//           )
//         )
//       RETURNING *;
//       `,
//       [categoryId, customerId]
//     );

//     if (result.rowCount === 0) {
//       logger.warn({
//         message: "Delete-category: Not found",
//         reqId
//       });
//       return res.status(404).json({
//         message: "Category not found under this customer",
//       });
//     }

//     logger.info({
//       message: "Delete-category: Success",
//       reqId,
//       userId: customerId,
//       categoryId
//     });

//     res.json({
//       message: "Category deleted successfully",
//       category: result.rows[0],
//     });
//   } catch (err) {
//     logger.error({
//       message: "Delete-category: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const deleteProduct = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { productId } = req.body;

//   if (!productId) {
//     logger.warn({
//       message: "Delete-product: Validation failed",
//       reqId
//     });
//     return res.status(400).json({ message: "Product ID is required" });
//   }

//   const customerId = req.admin?.customer_id;

//   try {
//     const result = await pool.query(
//       `
//       DELETE FROM products
//       WHERE product_id = $1
//         AND category_id IN (
//           SELECT category_id FROM categories
//           WHERE branch_id IN (
//             SELECT branch_id FROM branches
//             WHERE business_id IN (
//               SELECT business_id FROM businesses
//               WHERE customer_id = $2
//             )
//           )
//         )
//       RETURNING *;
//       `,
//       [productId, customerId]
//     );

//     if (result.rowCount === 0) {
//       logger.warn({
//         message: "Delete-product: Not found",
//         reqId
//       });
//       return res.status(404).json({
//         message: "Product not found under this customer",
//       });
//     }

//     logger.info({
//       message: "Delete-product: Success",
//       reqId,
//       userId: customerId,
//       productId
//     });

//     res.json({
//       message: "Product deleted successfully",
//       product: result.rows[0],
//     });
//   } catch (err) {
//     logger.error({
//       message: "Delete-product: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const deleteProductVariant = async (req, res) => {
//   const reqId = crypto.randomBytes(6).toString("hex");
//   const { variantId } = req.body;

//   if (!variantId) {
//     logger.warn({
//       message: "Delete-variant: Validation failed",
//       reqId
//     });
//     return res.status(400).json({ message: "Variant ID is required" });
//   }

//   const customerId = req.admin?.customer_id;

//   try {
//     const result = await pool.query(
//       `
//       DELETE FROM product_variants
//       WHERE variant_id = $1
//         AND product_id IN (
//           SELECT product_id FROM products
//           WHERE category_id IN (
//             SELECT category_id FROM categories
//             WHERE branch_id IN (
//               SELECT branch_id FROM branches
//               WHERE business_id IN (
//                 SELECT business_id FROM businesses
//                 WHERE customer_id = $2
//               )
//             )
//           )
//         )
//       RETURNING *;
//       `,
//       [variantId, customerId]
//     );

//     if (result.rowCount === 0) {
//       logger.warn({
//         message: "Delete-variant: Not found",
//         reqId
//       });
//       return res.status(404).json({
//         message: "Product variant not found under this customer",
//       });
//     }

//     logger.info({
//       message: "Delete-variant: Success",
//       reqId,
//       userId: customerId,
//       variantId
//     });

//     res.json({
//       message: "Product variant deleted successfully",
//       variant: result.rows[0],
//     });
//   } catch (err) {
//     logger.error({
//       message: "Delete-variant: Failed",
//       reqId,
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };
