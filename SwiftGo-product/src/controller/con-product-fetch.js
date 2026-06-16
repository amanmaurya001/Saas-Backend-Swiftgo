import pool from "../data-source.js";
import { log } from "../utilities/winston-log-product.js";

export const getCategoriesByBranch = async (req, res) => {
  try {
    const { branchId } = req.body;

    const result = await pool.query(
      `SELECT category_id, category_name, description, image_path, created_at, updated_at
       FROM categories
       WHERE branch_id = $1
       ORDER BY created_at ASC`,
      [branchId]
    );

    if (result.rows.length === 0) {
      log.warn("getCategoriesByBranch: No categories found", { branchId });
      return res.status(404).json({ message: "No categories found for this branch" });
    }

    log.category.fetchedByBranch(branchId, result.rows.length);
    res.status(200).json(result.rows);
  } catch (error) {
    log.error("getCategoriesByBranch failed", { error: error.message, stack: error.stack });
    res.status(500).json({ message: "Server error" });
  }
};

export const getProductsByCategory = async (req, res) => {
  try {
    const { categoryId } = req.body;
///changessssssssssssssssssss
    const result = await pool.query(
      `SELECT product_id, category_id, product_name, description, image, created_at, updated_at, availability            
       FROM products
       WHERE category_id = $1
       ORDER BY created_at DESC`,
      [categoryId]
    );

    if (result.rows.length === 0) {
      log.warn("getProductsByCategory: No products found", { categoryId });
      return res.status(404).json({ message: "No products found for this category" });
    }

    log.product.fetchedByCategory(categoryId, result.rows.length);
    res.status(200).json(result.rows);
  } catch (error) {
    log.error("getProductsByCategory failed", { error: error.message, stack: error.stack });
    res.status(500).json({ message: "Server error" });
  }
};

export const getProductVariants = async (req, res) => {
  const { productId } = req.body;

  try {
    const productQuery = `SELECT image FROM products WHERE product_id = $1`;
    const { rows: productRows } = await pool.query(productQuery, [productId]);
    const productImage = productRows[0]?.image || null;

    const variantQuery = `
      SELECT product_id, variant_id, variant_name, price, created_at, updated_at
      FROM product_variants
      WHERE product_id = $1
      ORDER BY created_at ASC
    `;
    const { rows: variantRows } = await pool.query(variantQuery, [productId]);

    const variantsWithImage = variantRows.map(v => ({
      ...v,
      product_image: productImage
    }));

    log.variant.fetched(productId, variantRows.length);
    res.status(200).json({ variants: variantsWithImage });
  } catch (err) {
    log.error("getProductVariants failed", { error: err.message, stack: err.stack });
    res.status(500).json({ message: "Failed to fetch product variants" });
  }
};

export const variantCreateDisableApi = async (req, res) => {
  const { productId } = req.body;

  try {
    if (!productId) {
      log.validation.failed("variantCreateDisableApi", "Product ID is required");
      return res.status(400).json({ 
        message: "Product ID is required",
        existingVariants: []
      });
    }

    const variantQuery = `
      SELECT variant_name
      FROM product_variants
      WHERE product_id = $1
      ORDER BY created_at ASC
    `;
    
    const { rows: variantRows } = await pool.query(variantQuery, [productId]);
    const existingVariants = variantRows.map(v => v.variant_name);
    const shouldDisableMultiple = existingVariants.includes("only");
    const shouldDisableOnly = existingVariants.length > 0 && !existingVariants.includes("only");

    const disableRules = {
      disableMultipleVariants: shouldDisableMultiple,
      disableOnlyVariant: shouldDisableOnly
    };

    log.variant.disableCheck(productId, disableRules, { 
      existingVariants, 
      totalVariants: existingVariants.length 
    });

    res.status(200).json({ 
      success: true,
      productId: productId,
      existingVariants: existingVariants,
      totalVariants: existingVariants.length,
      disableRules
    });

  } catch (err) {
    log.error("variantCreateDisableApi failed", { error: err.message, stack: err.stack });
    res.status(500).json({ 
      success: false,
      message: "Failed to check variant status",
      existingVariants: []
    });
  }
};
























// import pool from "../data-source.js";
// import logger from "../utilities/winston-log-product.js";

// export const getCategoriesByBranch = async (req, res) => {
//   try {
//     const { branchId } = req.body;

//     const result = await pool.query(
//       `SELECT category_id, category_name, description, image_path, created_at, updated_at
//        FROM categories
//        WHERE branch_id = $1
//        ORDER BY created_at ASC`,
//       [branchId]
//     );

//     if (result.rows.length === 0) {
//       logger.warn({ message: "GetCategoriesByBranch: Not found" });
//       return res.status(404).json({ message: "No categories found for this branch" });
//     }

//     logger.info({ message: "GetCategoriesByBranch: Success" });
//     res.status(200).json(result.rows);
//   } catch (error) {
//     logger.error({ message: "GetCategoriesByBranch: Failed", error: error.message, stack: error.stack });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const getProductsByCategory = async (req, res) => {
//   try {
//     const { categoryId } = req.body;

//     const result = await pool.query(
//       `SELECT product_id, category_id, product_name, description, image, created_at, updated_at
//        FROM products
//        WHERE category_id = $1
//        ORDER BY created_at DESC`,
//       [categoryId]
//     );

//     if (result.rows.length === 0) {
//       logger.warn({ message: "GetProductsByCategory: Not found" });
//       return res.status(404).json({ message: "No products found for this category" });
//     }

//     logger.info({ message: "GetProductsByCategory: Success" });
//     res.status(200).json(result.rows);
//   } catch (error) {
//     logger.error({ message: "GetProductsByCategory: Failed", error: error.message, stack: error.stack });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const getProductVariants = async (req, res) => {
//   const { productId } = req.body;

//   try {
//     const productQuery = `SELECT image FROM products WHERE product_id = $1`;
//     const { rows: productRows } = await pool.query(productQuery, [productId]);
//     const productImage = productRows[0]?.image || null;

//     const variantQuery = `
//       SELECT product_id, variant_id, variant_name, price, created_at, updated_at
//       FROM product_variants
//       WHERE product_id = $1
//       ORDER BY created_at ASC
//     `;
//     const { rows: variantRows } = await pool.query(variantQuery, [productId]);

//     const variantsWithImage = variantRows.map(v => ({
//       ...v,
//       product_image: productImage
//     }));

//     logger.info({ message: "GetProductVariants: Success" });
//     res.status(200).json({ variants: variantsWithImage });
//   } catch (err) {
//     logger.error({ message: "GetProductVariants: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({ message: "Failed to fetch product variants" });
//   }
// };

// export const variantCreateDisableApi = async (req, res) => {
//   const { productId } = req.body;

//   try {
//     if (!productId) {
//       logger.warn({ message: "VariantCreateDisableApi: Validation failed" });
//       return res.status(400).json({ 
//         message: "Product ID is required",
//         existingVariants: []
//       });
//     }

//     const variantQuery = `
//       SELECT variant_name
//       FROM product_variants
//       WHERE product_id = $1
//       ORDER BY created_at ASC
//     `;
    
//     const { rows: variantRows } = await pool.query(variantQuery, [productId]);
//     const existingVariants = variantRows.map(v => v.variant_name);
//     const shouldDisableMultiple = existingVariants.includes("only");
//     const shouldDisableOnly = existingVariants.length > 0 && !existingVariants.includes("only");

//     logger.info({ message: "VariantCreateDisableApi: Success" });
//     res.status(200).json({ 
//       success: true,
//       productId: productId,
//       existingVariants: existingVariants,
//       totalVariants: existingVariants.length,
//       disableRules: {
//         disableMultipleVariants: shouldDisableMultiple,
//         disableOnlyVariant: shouldDisableOnly
//       }
//     });

//   } catch (err) {
//     logger.error({ message: "VariantCreateDisableApi: Failed", error: err.message, stack: err.stack });
//     res.status(500).json({ 
//       success: false,
//       message: "Failed to check variant status",
//       existingVariants: []
//     });
//   }
// };