import pool from "../data-source.js";
import { v4 as uuidv4 } from "uuid";

export const createInventoryCategory = async (req, res) => {
  try {
    const { customer_id } = req.admin;
    const { name, branch_id } = req.body;

    // Get current_branch_id from users table
    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [customer_id]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }

    const current_branch_id = userResult.rows[0].current_branch_id;

    // Match branch_id from body with current_branch_id
    if (branch_id !== current_branch_id) {
      return res.status(403).json({ error: "Branch mismatch" });
    }

    // Save to inventory_categories
    const inventory_category_id = uuidv4();

    const result = await pool.query(
      `INSERT INTO inventory_categories (inventory_category_id, branch_id, name)
       VALUES ($1, $2, $3) RETURNING *`,
      [inventory_category_id, current_branch_id, name]
    );

    return res.status(201).json(result.rows[0]);

  } catch (err) {
    return res.status(500).json({ error: "Internal server error" });
  }
};



export const getInventoryCategories = async (req, res) => {
  try {
    const { customer_id } = req.admin;

    // Get current_branch_id from users table
    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [customer_id]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }

    const current_branch_id = userResult.rows[0].current_branch_id;

    // Get categories with product count
    const result = await pool.query(
      `SELECT 
        ic.inventory_category_id,
        ic.name,
        ic.created_at,
        COUNT(ip.inventory_product_id) AS itemCount
       FROM inventory_categories ic
       LEFT JOIN inventory_products ip 
         ON ip.inventory_category_id = ic.inventory_category_id
       WHERE ic.branch_id = $1
       GROUP BY ic.inventory_category_id`,
      [current_branch_id]
    );

    return res.status(200).json(result.rows);

  } catch (err) {
    return res.status(500).json({ error: "Internal server error" });
  }
};



export const createInventoryProduct = async (req, res) => {
  try {
    const { customer_id } = req.admin;
    const { inventory_category_id, name, unit, quantity, product_size, expiry_date, min_stock, branch_id } = req.body;

    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [customer_id]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }

    const current_branch_id = userResult.rows[0].current_branch_id;

    if (branch_id !== current_branch_id) {
      return res.status(403).json({ error: "Branch mismatch" });
    }

    const catResult = await pool.query(
      `SELECT inventory_category_id FROM inventory_categories 
       WHERE inventory_category_id = $1 AND branch_id = $2`,
      [inventory_category_id, current_branch_id]
    );

    if (!catResult.rows.length) {
      return res.status(403).json({ error: "Category not found for this branch" });
    }

    const inventory_product_id = uuidv4();

    const result = await pool.query(
      `INSERT INTO inventory_products 
        (inventory_product_id, inventory_category_id, name, unit, quantity, product_size, expiry_date, min_stock)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        inventory_product_id,
        inventory_category_id,
        name,
        unit,
        quantity,
        product_size || 1,
        expiry_date || null,
        min_stock,
      ]
    );

    return res.status(201).json(result.rows[0]);

  } catch (err) {
    return res.status(500).json({ error: "Internal server error" });
  }
};


export const getInventoryData = async (req, res) => {
  try {
    const { customer_id } = req.admin;

    // Get current_branch_id
    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [customer_id]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }

    const current_branch_id = userResult.rows[0].current_branch_id;

    // Get all categories with their products
const result = await pool.query(
      `SELECT 
        ic.name AS category_name,
        ip.name,
        ip.unit,
        ip.quantity,
        ip.product_size,
        ip.entry_date,
        ip.expiry_date,
        ip.min_stock
       FROM inventory_categories ic
       LEFT JOIN inventory_products ip 
         ON ip.inventory_category_id = ic.inventory_category_id
       WHERE ic.branch_id = $1
       ORDER BY ic.name, ip.name`,
      [current_branch_id]
    );

    // Group products under categories
    const grouped = {};
    result.rows.forEach((row) => {
      if (!grouped[row.category_name]) {
        grouped[row.category_name] = {
          category_name: row.category_name,
          items: [],
        };
      }
      if (row.name) {
        grouped[row.category_name].items.push({
          name: row.name,
          unit: row.unit,
          quantity: row.quantity,
           product_size: row.product_size, 
          entry_date: row.entry_date,
          expiry_date: row.expiry_date,
          min_stock: row.min_stock,
        });
      }
    });

    return res.status(200).json(Object.values(grouped));

  } catch (err) {
    return res.status(500).json({ error: "Internal server error" });
  }
};

export const getInventoryProducts = async (req, res) => {
  try {
    const { customer_id } = req.admin;

    const userResult = await pool.query(
      `SELECT current_branch_id FROM users WHERE customer_id = $1`,
      [customer_id]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }

    const current_branch_id = userResult.rows[0].current_branch_id;

    const result = await pool.query(
      `SELECT 
        ip.inventory_product_id,
        ic.name  AS category_name,
        ip.name
       FROM inventory_products ip
       JOIN inventory_categories ic
         ON ip.inventory_category_id = ic.inventory_category_id
       WHERE ic.branch_id = $1
       ORDER BY ic.name, ip.name`,
      [current_branch_id]
    );

    return res.status(200).json(result.rows);

  } catch (err) {
    return res.status(500).json({ error: "Internal server error" });
  }
};

export const updateInventoryProduct = async (req, res) => {
  try {
    console.log("📥 Incoming request body:", req.body);

    const { inventory_product_id, name } = req.body;

    if (!inventory_product_id || !name?.trim()) {
      console.log("❌ Missing required fields");
      return res.status(400).json({ error: "inventory_product_id and name are required" });
    }

    console.log("➡️ Updating product:", inventory_product_id);
    console.log("📝 New name:", name.trim());

    const result = await pool.query(
      `UPDATE inventory_products 
       SET name = $1, updated_at = NOW()
       WHERE inventory_product_id = $2
       RETURNING inventory_product_id, name`,
      [name.trim(), inventory_product_id]
    );

    console.log("📊 Update query result:", result.rows);

    if (!result.rows.length) {
      console.log("❌ Product not found");
      return res.status(404).json({ error: "Product not found" });
    }

    console.log("✅ Update successful:", result.rows[0]);

    return res.status(200).json(result.rows[0]);

  } catch (err) {
    console.error("🔥 Error in updateInventoryProduct:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};


export const deleteInventoryProduct = async (req, res) => {
  try {
    const { inventory_product_id } = req.body;

    if (!inventory_product_id) {
      return res.status(400).json({ error: "inventory_product_id is required" });
    }

    const result = await pool.query(
      `DELETE FROM inventory_products 
       WHERE inventory_product_id = $1
       RETURNING inventory_product_id`,
      [inventory_product_id]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: "Product not found" });
    }

    return res.status(200).json({ message: "Product deleted successfully" });

  } catch (err) {
    return res.status(500).json({ error: "Internal server error" });
  }
};