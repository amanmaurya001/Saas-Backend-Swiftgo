import pool from "../data-source.js";
import { log } from "../utility/winston-log-order.js";

// Middleware 2: Verify Branch Ownership
export const verifyBranchOwnership = async (req, res, next) => {
  try {
    const { branchId } = req.body;
    const customerId = req.admin.customer_id;

    const { rows } = await pool.query(
      `SELECT b.branch_id
       FROM branches b
       JOIN businesses bus ON b.business_id = bus.business_id
       WHERE b.branch_id=$1 AND bus.customer_id=$2`,
      [branchId, customerId]
    );

    if (!rows.length) {
      log.security("Branch ownership verification failed", { 
        event: "OWNERSHIP_BRANCH_DENIED", 
        branchId, 
        customerId 
      });
      return res.status(403).json({ message: "Unauthorized: Branch not owned by you" });
    }

    log.debug("Branch ownership verified", { 
      event: "OWNERSHIP_BRANCH_VERIFIED", 
      branchId 
    });
    next();
  } catch (err) {
    log.error("Branch ownership check error", {
      event: "OWNERSHIP_BRANCH_ERROR",
      error: err.message,
      stack: err.stack
    });
    res.status(500).json({ message: "Server error" });
  }
};

// Middleware 3: Verify Category Ownership
export const verifyCategoryOwnership = async (req, res, next) => {
  try {
    const { categoryId } = req.body;
    const customerId = req.admin.customer_id;

    const { rows } = await pool.query(
      `SELECT c.category_id
       FROM categories c
       JOIN branches b ON c.branch_id = b.branch_id
       JOIN businesses bus ON b.business_id = bus.business_id
       WHERE c.category_id=$1 AND bus.customer_id=$2`,
      [categoryId, customerId]
    );

    if (!rows.length) {
      log.security("Category ownership verification failed", { 
        event: "OWNERSHIP_CATEGORY_DENIED", 
        categoryId, 
        customerId 
      });
      return res.status(403).json({ message: "Unauthorized: Category not owned by you" });
    }

    log.debug("Category ownership verified", { 
      event: "OWNERSHIP_CATEGORY_VERIFIED", 
      categoryId 
    });
    next();
  } catch (err) {
    log.error("Category ownership check error", {
      event: "OWNERSHIP_CATEGORY_ERROR",
      error: err.message,
      stack: err.stack
    });
    res.status(500).json({ message: "Server error" });
  }
};

// Middleware 4: Verify Product Ownership
export const verifyProductOwnership = async (req, res, next) => {
  try {
    const { productId } = req.body;
    const customerId = req.admin.customer_id;

    const { rows } = await pool.query(
      `SELECT p.product_id
       FROM products p
       JOIN categories c ON p.category_id = c.category_id
       JOIN branches b ON c.branch_id = b.branch_id
       JOIN businesses bus ON b.business_id = bus.business_id
       WHERE p.product_id=$1 AND bus.customer_id=$2`,
      [productId, customerId]
    );

    if (!rows.length) {
      log.security("Product ownership verification failed", { 
        event: "OWNERSHIP_PRODUCT_DENIED", 
        productId, 
        customerId 
      });
      return res.status(403).json({ message: "Unauthorized: Product not owned by you" });
    }

    log.debug("Product ownership verified", { 
      event: "OWNERSHIP_PRODUCT_VERIFIED", 
      productId 
    });
    next();
  } catch (err) {
    log.error("Product ownership check error", {
      event: "OWNERSHIP_PRODUCT_ERROR",
      error: err.message,
      stack: err.stack
    });
    res.status(500).json({ message: "Server error" });
  }
};

// Middleware 5: Verify Product Variant Ownership
export const verifyVariantOwnership = async (req, res, next) => {
  try {
    const { variantId } = req.body;
    const customerId = req.admin.customer_id;

    const { rows } = await pool.query(
      `SELECT v.variant_id
       FROM product_variants v
       JOIN products p ON v.product_id = p.product_id
       JOIN categories c ON p.category_id = c.category_id
       JOIN branches b ON c.branch_id = b.branch_id
       JOIN businesses bus ON b.business_id = bus.business_id
       WHERE v.variant_id = $1 AND bus.customer_id = $2`,
      [variantId, customerId]
    );

    if (!rows.length) {
      log.security("Variant ownership verification failed", { 
        event: "OWNERSHIP_VARIANT_DENIED", 
        variantId, 
        customerId 
      });
      return res.status(403).json({ message: "Unauthorized: Variant not owned by you" });
    }

    log.debug("Variant ownership verified", { 
      event: "OWNERSHIP_VARIANT_VERIFIED", 
      variantId 
    });
    next();
  } catch (err) {
    log.error("Variant ownership check error", {
      event: "OWNERSHIP_VARIANT_ERROR",
      error: err.message,
      stack: err.stack
    });
    res.status(500).json({ message: "Server error" });
  }
};

// import pool from "../data-source.js";
// // ✅ Middleware 2: Verify Branch Ownership
// export const verifyBranchOwnership = async (req, res, next) => {
//   try {
//     const { branchId } = req.body;
//     const customerId = req.admin.customer_id;

//     const { rows } = await pool.query(
//       `SELECT b.branch_id
//        FROM branches b
//        JOIN businesses bus ON b.business_id = bus.business_id
//        WHERE b.branch_id=$1 AND bus.customer_id=$2`,
//       [branchId, customerId]
//     );

//     if (!rows.length)
//       return res.status(403).json({ message: "Unauthorized: Branch not owned by you" });

//     next();
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ message: "Server error" });
//   }
// };

// // ✅ Middleware 3: Verify Category Ownership
// export const verifyCategoryOwnership = async (req, res, next) => {
//   try {
//     const { categoryId } = req.body;
//     const customerId = req.admin.customer_id;

//     const { rows } = await pool.query(
//       `SELECT c.category_id
//        FROM categories c
//        JOIN branches b ON c.branch_id = b.branch_id
//        JOIN businesses bus ON b.business_id = bus.business_id
//        WHERE c.category_id=$1 AND bus.customer_id=$2`,
//       [categoryId, customerId]
//     );

//     if (!rows.length)
//       return res.status(403).json({ message: "Unauthorized: Category not owned by you" });

//     next();
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ message: "Server error" });
//   }
// };

// // ✅ Middleware 4: Verify Product Ownership
// export const verifyProductOwnership = async (req, res, next) => {
//   try {
//     const { productId } = req.body;
//     const customerId = req.admin.customer_id;

//     const { rows } = await pool.query(
//       `SELECT p.product_id
//        FROM products p
//        JOIN categories c ON p.category_id = c.category_id
//        JOIN branches b ON c.branch_id = b.branch_id
//        JOIN businesses bus ON b.business_id = bus.business_id
//        WHERE p.product_id=$1 AND bus.customer_id=$2`,
//       [productId, customerId]
//     );

//     if (!rows.length)
//       return res.status(403).json({ message: "Unauthorized: Product not owned by you" });

//     next();
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ message: "Server error" });
//   }
// };

// // ✅ Middleware 5: Verify Product Variant Ownership
// export const verifyVariantOwnership = async (req, res, next) => {
//   try {
//     const { variantId } = req.body; // ya req.params
//     const customerId = req.admin.customer_id;

//     const { rows } = await pool.query(
//       `SELECT v.variant_id
//        FROM product_variants v
//        JOIN products p ON v.product_id = p.product_id
//        JOIN categories c ON p.category_id = c.category_id
//        JOIN branches b ON c.branch_id = b.branch_id
//        JOIN businesses bus ON b.business_id = bus.business_id
//        WHERE v.variant_id = $1 AND bus.customer_id = $2`,
//       [variantId, customerId]
//     );

//     if (!rows.length)
//       return res.status(403).json({ message: "Unauthorized: Variant not owned by you" });

//     next();
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ message: "Server error" });
//   }
// };
