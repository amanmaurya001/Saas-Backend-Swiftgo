import { deleteCache, CacheKeys } from "../conf/redis-caching.js";
import pool from "../data-source.js";


//changesssssssssssssssssssssss

export const toggleAvailabilityofproducts = async (req, res) => {
  try {
    const { productId, availability } = req.body;

    await pool.query(
      `UPDATE products SET availability = $1 WHERE product_id = $2`,
      [availability, productId]
    );

    // Cache clear
    const result = await pool.query(
      `SELECT p.category_id, c.branch_id 
       FROM products p
       JOIN categories c ON p.category_id = c.category_id
       WHERE p.product_id = $1`,
      [productId]
    );

    const { category_id, branch_id } = result.rows[0];
    await deleteCache(CacheKeys.products(branch_id, category_id)); // ✅

    res.status(200).json({ success: true });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
