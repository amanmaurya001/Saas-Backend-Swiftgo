import pool from "../data-source.js";
import multer from "multer";
import path from "path";
import fs from "fs";
import { log } from "../utilities/winston-log-product.js";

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

  // move file from temp to final folder
  fs.renameSync(file.path, filePath);

  return filePath;
};

const upload = multer({ dest: "temp/" }).single("image");

export const editFetchCategory = async (req, res) => {
  try {
    const { categoryId } = req.body;

    if (!categoryId) {
      log.validation.failed("editFetchCategory", "Category ID is required");
      return res.status(400).json({ message: "Category ID is required" });
    }

    const query = `
      SELECT category_name, description
      FROM categories
      WHERE category_id = $1
    `;

    const { rows } = await pool.query(query, [categoryId]);

    if (rows.length === 0) {
      log.warn("editFetchCategory: Category not found", { categoryId });
      return res.status(404).json({ message: "Category not found" });
    }

    log.category.fetched(categoryId);
    res.status(200).json(rows[0]);
  } catch (err) {
    log.error("editFetchCategory failed", { error: err.message, stack: err.stack });
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

export const editFetchProduct = async (req, res) => {
  try {
    const { productId } = req.body;

    if (!productId) {
      log.validation.failed("editFetchProduct", "Product ID is required");
      return res.status(400).json({ message: "Product ID is required" });
    }

    const query = `
      SELECT product_name, description
      FROM products
      WHERE product_id = $1
    `;

    const { rows } = await pool.query(query, [productId]);

    if (rows.length === 0) {
      log.warn("editFetchProduct: Product not found", { productId });
      return res.status(404).json({ message: "Product not found" });
    }

    log.product.fetched(productId);
    res.status(200).json(rows[0]);
  } catch (err) {
    log.error("editFetchProduct failed", { error: err.message, stack: err.stack });
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// import pool from "../data-source.js";
// import multer from "multer";
// import path from "path";
// import fs from "fs";
// import logger from "../utilities/winston-log-product.js";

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

//   // move file from temp to final folder
//   fs.renameSync(file.path, filePath);

//   return filePath;
// };

// const upload = multer({ dest: "temp/" }).single("image");

// export const editFetchCategory = async (req, res) => {
//   try {
//     const { categoryId } = req.body;

//     if (!categoryId) {
//       logger.warn({ message: "EditFetchCategory: Validation failed" });
//       return res.status(400).json({ message: "Category ID is required" });
//     }

//     const query = `
//       SELECT category_name, description
//       FROM categories
//       WHERE category_id = $1
//     `;

//     const { rows } = await pool.query(query, [categoryId]);

//     if (rows.length === 0) {
//       logger.warn({ message: "EditFetchCategory: Not found" });
//       return res.status(404).json({ message: "Category not found" });
//     }

//     logger.info({ message: "EditFetchCategory: Success", categoryId });
//     res.status(200).json(rows[0]);
//   } catch (err) {
//     logger.error({ message: "EditFetchCategory: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({ message: "Server error", error: err.message });
//   }
// };

// export const editFetchProduct = async (req, res) => {
//   try {
//     const { productId } = req.body;

//     if (!productId) {
//       logger.warn({ message: "EditFetchProduct: Validation failed" });
//       return res.status(400).json({ message: "Product ID is required" });
//     }

//     const query = `
//       SELECT product_name, description
//       FROM products
//       WHERE product_id = $1
//     `;

//     const { rows } = await pool.query(query, [productId]);

//     if (rows.length === 0) {
//       logger.warn({ message: "EditFetchProduct: Not found" });
//       return res.status(404).json({ message: "Product not found" });
//     }

//     logger.info({ message: "EditFetchProduct: Success", productId });
//     res.status(200).json(rows[0]);
//   } catch (err) {
//     logger.error({ message: "EditFetchProduct: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({ message: "Server error", error: err.message });
//   }
// };