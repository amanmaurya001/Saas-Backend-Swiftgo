import pool from "../data-source.js";
import { log } from "../utilities/winston-log-product.js";

export const getAdminDashboardMenuCategories = async (req, res) => {
  try {
    const { branchId } = req.body;

    if (!branchId) {
      log.validation.failed("getAdminDashboardMenuCategories", "branchId is required");
      return res.status(400).json({ message: "branchId is required" });
    }

    const result = await pool.query(
      `SELECT category_id, category_name AS name, image_path AS image
       FROM categories
       WHERE branch_id = $1
       ORDER BY created_at ASC`,
      [branchId]
    );

    log.menu.categoriesFetched(branchId, result.rows.length);
    res.status(200).json(result.rows);

  } catch (error) {
    log.error("getAdminDashboardMenuCategories failed", { error: error.message, stack: error.stack });
    res.status(500).json({ message: "Server error" });
  }
};

export const getProductsForMenu = async (req, res) => {
  try {
    const { categoryId } = req.body;

    const query = `
      SELECT 
        p.product_id,
        p.product_name,
        p.image,
        COALESCE(
          json_agg(
            json_build_object(
              'variant_name', v.variant_name,
              'price', v.price
            )
          ) FILTER (WHERE v.variant_id IS NOT NULL), 
          '[]'
        ) AS variants
      FROM products p
      LEFT JOIN product_variants v ON p.product_id = v.product_id
      WHERE p.category_id = $1
      GROUP BY p.product_id, p.product_name, p.image
      ORDER BY p.product_name ASC;
    `;

    const result = await pool.query(query, [categoryId]);

    if (result.rows.length === 0) {
      log.warn("getProductsForMenu: No products found", { categoryId });
      return res
        .status(404)
        .json({ message: "No products found for this category" });
    }

    log.menu.productsFetched(categoryId, result.rows.length);
    res.status(200).json(result.rows);
  } catch (error) {
    log.error("getProductsForMenu failed", { error: error.message, stack: error.stack });
    res.status(500).json({ message: "Server error" });
  }
};



// import pool from "../data-source.js";
// import logger from "../utilities/winston-log-product.js";

// export const getAdminDashboardMenuCategories = async (req, res) => {
//   try {
//     const { branchId } = req.body;

//     if (!branchId) {
//       logger.warn({
//         message: "GetAdminDashboardMenuCategories: Validation failed"
//       });
//       return res.status(400).json({ message: "branchId is required" });
//     }

//     const result = await pool.query(
//       `SELECT category_id, category_name AS name, image_path AS image
//        FROM categories
//        WHERE branch_id = $1
//        ORDER BY created_at ASC`,
//       [branchId]
//     );

//     logger.info({
//       message: "GetAdminDashboardMenuCategories: Success"
//     });
//     res.status(200).json(result.rows);

//   } catch (error) {
//     logger.error({
//       message: "GetAdminDashboardMenuCategories: Failed",
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const getProductsForMenu = async (req, res) => {
//   try {
//     const { categoryId } = req.body;

//     const query = `
//       SELECT 
//         p.product_id,
//         p.product_name,
//         p.image,
//         COALESCE(
//           json_agg(
//             json_build_object(
//               'variant_name', v.variant_name,
//               'price', v.price
//             )
//           ) FILTER (WHERE v.variant_id IS NOT NULL), 
//           '[]'
//         ) AS variants
//       FROM products p
//       LEFT JOIN product_variants v ON p.product_id = v.product_id
//       WHERE p.category_id = $1
//       GROUP BY p.product_id, p.product_name, p.image
//       ORDER BY p.product_name ASC;
//     `;

//     const result = await pool.query(query, [categoryId]);

//     if (result.rows.length === 0) {
//       logger.warn({
//         message: "GetProductsForMenu: Not found"
//       });
//       return res
//         .status(404)
//         .json({ message: "No products found for this category" });
//     }

//     logger.info({
//       message: "GetProductsForMenu: Success"
//     });
//     res.status(200).json(result.rows);
//   } catch (error) {
//     logger.error({
//       message: "GetProductsForMenu: Failed",
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };
