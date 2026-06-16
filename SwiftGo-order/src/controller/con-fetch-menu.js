import pool from "../data-source.js";
import { log } from "../utility/winston-log-order.js";
import { getCache, setCache, CacheKeys } from "../conf/redis-caching.js";
import crypto from "crypto";

/*///////////////////////////////////////////////////////////////////////////////////////
//          A D M I N  FUNCTIONS
//////////////////////////////////////////////////////////////////////////////////////// */

export const getCategoriesForAdminToCreateOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { customer_id } = req.admin;
    const { branchId } = req.body;

    log.request.started(reqId, req.method, req.path, { adminId: customer_id, branchId });

    const cacheKey = CacheKeys.categories(branchId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getCategoriesForAdmin', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { categories: cachedData.length, cached: true });
      return res.status(200).json(cachedData);
    }

    const categoryResult = await pool.query(
      "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
      [branchId]
    );

    await setCache(cacheKey, categoryResult.rows);

    const duration = Date.now() - startTime;
    log.performance('getCategoriesForAdmin', duration, { reqId, cached: false });
    log.info("Categories fetched", { event: 'categories_fetched', reqId, userId: customer_id, branchId, count: categoryResult.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { categories: categoryResult.rows.length });

    res.status(200).json(categoryResult.rows);
  } catch (err) {
    const duration = Date.now() - startTime;
    log.error("Failed to get categories", { event: 'get_categories_failed', reqId, error: err.message, stack: err.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: err.message });
    res.status(500).json({ error: "Internal Server Error" });
  }
};

export const getProductsForAdminToCreateOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { customer_id } = req.admin;
    const { categoryId } = req.params;

    log.request.started(reqId, req.method, req.path, { adminId: customer_id, categoryId });

    const categoryCheck = await pool.query(
      `SELECT c.category_id, c.branch_id FROM categories c
       INNER JOIN branches br ON c.branch_id = br.branch_id
       INNER JOIN businesses b ON br.business_id = b.business_id
       WHERE c.category_id = $1 AND b.customer_id = $2`,
      [categoryId, customer_id]
    );

    if (categoryCheck.rows.length === 0) {
      log.warn("Category not found", { event: 'category_not_found', reqId, userId: customer_id, categoryId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);
      return res.status(404).json({ message: "Category not found" });
    }

    const branchId = categoryCheck.rows[0].branch_id;
    const cacheKey = CacheKeys.products(branchId, categoryId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getProductsForAdmin', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { products: cachedData.length, cached: true });
      return res.status(200).json(cachedData);
    }
////changesssssssssssssssssssss
    const result = await pool.query(
      `SELECT product_id, product_name, description, image,availability FROM products WHERE category_id = $1 ORDER BY created_at DESC`,
      [categoryId]
    );

    await setCache(cacheKey, result.rows);

    const duration = Date.now() - startTime;
    log.performance('getProductsForAdmin', duration, { reqId, cached: false });
    log.info("Products fetched", { event: 'products_fetched', reqId, userId: customer_id, categoryId, count: result.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { products: result.rows.length });

    res.status(200).json(result.rows);
  } catch (error) {
    const duration = Date.now() - startTime;
    log.error("Failed to get products", { event: 'get_products_failed', reqId, error: error.message, stack: error.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
    res.status(500).json({ message: "Server error" });
  }
};

export const getProductVariantsForAdminToCreateOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { productId } = req.params;
    const { customer_id } = req.admin;

    log.request.started(reqId, req.method, req.path, { adminId: customer_id, productId });

    if (!productId) {
      log.validation.failed('getProductVariants', 'Missing productId', { reqId, userId: customer_id });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "Product ID is required" });
    }

    const cacheKey = CacheKeys.variants(productId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getProductVariantsForAdmin', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { variants: cachedData.length, cached: true });
      return res.status(200).json({ success: true, customerId: customer_id, variants: cachedData });
    }

    const query = `
      SELECT variant_id, variant_name, price FROM product_variants WHERE product_id = $1
      ORDER BY CASE variant_name WHEN 'small' THEN 1 WHEN 'half' THEN 2 WHEN 'medium' THEN 3 WHEN 'full' THEN 4 WHEN 'large' THEN 5 WHEN 'only' THEN 6 END
    `;

    const result = await pool.query(query, [productId]);
    await setCache(cacheKey, result.rows);

    const duration = Date.now() - startTime;
    log.performance('getProductVariantsForAdmin', duration, { reqId, cached: false });
    log.info("Variants fetched", { event: 'variants_fetched', reqId, userId: customer_id, productId, count: result.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { variants: result.rows.length });

    res.status(200).json({ success: true, customerId: customer_id, variants: result.rows });
  } catch (error) {
    const duration = Date.now() - startTime;
    log.error("Failed to get variants", { event: 'get_variants_failed', reqId, error: error.message, stack: error.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
    res.status(500).json({ success: false, message: "Error fetching variants", variants: [] });
  }
};

/*///////////////////////////////////////////////////////////////////////////////////////
//          S T A F F  FUNCTIONS
//////////////////////////////////////////////////////////////////////////////////////// */

export const getCategoriesForemployee = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const branchId = req.staff?.branchId;

    log.request.started(reqId, req.method, req.path, { branchId });

    if (!branchId) {
      log.validation.failed('getCategoriesForemployee', 'Branch ID missing', { reqId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ error: "Branch ID missing" });
    }

    const cacheKey = CacheKeys.categories(branchId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getCategoriesForemployee', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { categories: cachedData.length, cached: true });
      return res.status(200).json(cachedData);
    }

    const categoryResult = await pool.query(
      "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
      [branchId]
    );

    await setCache(cacheKey, categoryResult.rows);

    const duration = Date.now() - startTime;
    log.performance('getCategoriesForemployee', duration, { reqId, cached: false });
    log.info("Categories fetched for employee", { event: 'categories_fetched', reqId, branchId, count: categoryResult.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { categories: categoryResult.rows.length });

    res.status(200).json(categoryResult.rows);
  } catch (err) {
    const duration = Date.now() - startTime;
    log.error("Failed to get categories for employee", { event: 'get_categories_failed', reqId, error: err.message, stack: err.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: err.message });
    res.status(500).json({ error: "Internal Server Error" });
  }
};

export const getCategoriesForBranchToCreateOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { staffId } = req.staff || {};
    const { branchId } = req.body || {};

    log.request.started(reqId, req.method, req.path, { staffId, branchId });

    if (!branchId) {
      log.validation.failed('getCategoriesForBranch', 'branchId missing', { reqId, staffId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "branchId is required" });
    }

    if (!staffId) {
      log.warn("Staff not authenticated", { event: 'staff_not_authenticated', reqId, branchId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 401, duration);
      return res.status(401).json({ success: false, message: "Staff not authenticated" });
    }

    const staffResult = await pool.query(
      `SELECT branch_id FROM branch_staff WHERE staff_id = $1`,
      [staffId]
    );

    if (staffResult.rows.length === 0) {
      log.warn("Invalid staff", { event: 'invalid_staff', reqId, staffId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 401, duration);
      return res.status(401).json({ success: false, message: "Invalid staff" });
    }

    const staffBranchId = staffResult.rows[0].branch_id;

    if (staffBranchId !== branchId) {
      log.warn("Unauthorized branch access", { event: 'unauthorized_branch_access', reqId, staffId, staffBranchId, branchId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 403, duration);
      return res.status(403).json({ success: false, message: "Unauthorized branch access" });
    }

    const cacheKey = CacheKeys.categories(branchId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getCategoriesForBranch', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { categories: cachedData.length, cached: true });
      return res.status(200).json({ success: true, data: cachedData });
    }

    const categoryResult = await pool.query(
      `SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC`,
      [branchId]
    );

    await setCache(cacheKey, categoryResult.rows);

    const duration = Date.now() - startTime;
    log.performance('getCategoriesForBranch', duration, { reqId, cached: false });
    log.info("Categories fetched for branch", { event: 'categories_fetched', reqId, staffId, branchId, count: categoryResult.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { categories: categoryResult.rows.length });

    res.status(200).json({ success: true, data: categoryResult.rows });
  } catch (err) {
    const duration = Date.now() - startTime;
    log.error("Failed to get categories for branch", { event: 'get_categories_failed', reqId, error: err.message, stack: err.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: err.message });
    res.status(500).json({ success: false, message: "Internal Server Error" });
  }
};

export const getProductsForBranchToCreateOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { staffId } = req.staff;
    const { categoryId } = req.params;

    log.request.started(reqId, req.method, req.path, { staffId, categoryId });

    const staffResult = await pool.query(
      `SELECT branch_id FROM branch_staff WHERE staff_id = $1`,
      [staffId]
    );

    if (staffResult.rows.length === 0) {
      log.warn("Invalid staff", { event: 'invalid_staff', reqId, staffId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 401, duration);
      return res.status(401).json({ success: false, message: "Invalid staff" });
    }

    const staffBranchId = staffResult.rows[0].branch_id;

    const categoryCheck = await pool.query(
      `SELECT category_id FROM categories WHERE category_id = $1 AND branch_id = $2`,
      [categoryId, staffBranchId]
    );

    if (categoryCheck.rows.length === 0) {
      log.warn("Category does not belong to branch", { event: 'category_branch_mismatch', reqId, staffId, categoryId, staffBranchId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 403, duration);
      return res.status(403).json({ success: false, message: "Category does not belong to this branch" });
    }

    const cacheKey = CacheKeys.products(staffBranchId, categoryId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getProductsForBranch', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { products: cachedData.length, cached: true });
      return res.status(200).json({ success: true, data: cachedData });
    }

    const result = await pool.query(
      `SELECT product_id, product_name, description, image FROM products WHERE category_id = $1 ORDER BY created_at DESC`,
      [categoryId]
    );

    await setCache(cacheKey, result.rows);

    const duration = Date.now() - startTime;
    log.performance('getProductsForBranch', duration, { reqId, cached: false });
    log.info("Products fetched for branch", { event: 'products_fetched', reqId, staffId, categoryId, count: result.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { products: result.rows.length });

    res.status(200).json({ success: true, data: result.rows });
  } catch (error) {
    const duration = Date.now() - startTime;
    log.error("Failed to get products for branch", { event: 'get_products_failed', reqId, error: error.message, stack: error.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getProductVariantsForBranchToCreateOrder = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { staffId } = req.staff;
    const { productId } = req.params;

    log.request.started(reqId, req.method, req.path, { staffId, productId });

    if (!productId) {
      log.validation.failed('getProductVariantsForBranch', 'Missing productId', { reqId, staffId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "Product ID is required" });
    }

    const staffResult = await pool.query(
      `SELECT branch_id FROM branch_staff WHERE staff_id = $1`,
      [staffId]
    );

    if (staffResult.rows.length === 0) {
      log.warn("Invalid staff", { event: 'invalid_staff', reqId, staffId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 401, duration);
      return res.status(401).json({ success: false, message: "Invalid staff" });
    }

    const staffBranchId = staffResult.rows[0].branch_id;

    const ownershipCheck = await pool.query(
      `SELECT p.product_id FROM products p INNER JOIN categories c ON p.category_id = c.category_id
       INNER JOIN branches b ON c.branch_id = b.branch_id WHERE p.product_id = $1 AND b.branch_id = $2`,
      [productId, staffBranchId]
    );

    if (ownershipCheck.rows.length === 0) {
      log.warn("Product does not belong to branch", { event: 'product_branch_mismatch', reqId, staffId, staffBranchId, productId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 403, duration);
      return res.status(403).json({ success: false, message: "Product does not belong to this branch" });
    }

    const cacheKey = CacheKeys.variants(productId);
    const cachedData = await getCache(cacheKey);

    if (cachedData) {
      const duration = Date.now() - startTime;
      log.performance('getProductVariantsForBranch', duration, { reqId, cached: true });
      log.request.completed(reqId, req.method, req.path, 200, duration, { variants: cachedData.length, cached: true });
      return res.status(200).json({ success: true, variants: cachedData });
    }

    const query = `
      SELECT variant_id, variant_name, price FROM product_variants WHERE product_id = $1
      ORDER BY CASE variant_name WHEN 'small' THEN 1 WHEN 'half' THEN 2 WHEN 'medium' THEN 3 WHEN 'full' THEN 4 WHEN 'large' THEN 5 WHEN 'only' THEN 6 END
    `;

    const result = await pool.query(query, [productId]);
    await setCache(cacheKey, result.rows);

    const duration = Date.now() - startTime;
    log.performance('getProductVariantsForBranch', duration, { reqId, cached: false });
    log.info("Variants fetched for branch", { event: 'variants_fetched', reqId, staffId, productId, count: result.rows.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { variants: result.rows.length });

    res.status(200).json({ success: true, variants: result.rows });
  } catch (error) {
    const duration = Date.now() - startTime;
    log.error("Failed to get variants for branch", { event: 'get_variants_failed', reqId, error: error.message, stack: error.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
    res.status(500).json({ success: false, message: "Error fetching variants", variants: [] });
  }
};

/*///////////////////////////////////////////////////////////////////////////////////////
//          G U E S T  FUNCTIONS
//////////////////////////////////////////////////////////////////////////////////////// */

export const getCategoryForGuest = async (req, res) => {
  const startTime = Date.now();
  const reqId = crypto.randomBytes(6).toString("hex");

  try {
    const { branchId, qrCode } = req.body;

    log.request.started(reqId, req.method, req.path, { branchId });

    if (!branchId || !qrCode) {
      log.validation.failed('getCategoryForGuest', 'branchId and qrCode required', { reqId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "branchId and qrCode required" });
    }

    const qrCheck = await pool.query("SELECT business_id FROM qr_codes WHERE qr_code = $1", [qrCode]);

    if (qrCheck.rows.length === 0) {
      log.warn("Invalid QR code", { event: 'invalid_qr_code', reqId, branchId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 404, duration);
      return res.status(404).json({ success: false, message: "Invalid QR code" });
    }

    const businessId = qrCheck.rows[0].business_id;

    if (!businessId) {
      log.warn("QR not linked to business", { event: 'qr_not_linked', reqId, branchId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 400, duration);
      return res.status(400).json({ success: false, message: "QR not linked to any business" });
    }

    const branchCheck = await pool.query(
      "SELECT branch_id, branch_status FROM branches WHERE branch_id = $1 AND business_id = $2",
      [branchId, businessId]
    );

    if (branchCheck.rows.length === 0) {
      log.warn("Branch does not belong to business", { event: 'branch_business_mismatch', reqId, branchId });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 409, duration);
      return res.status(409).json({ success: false, message: "Branch does not belong to this business" });
    }

    const branchStatus = branchCheck.rows[0].branch_status;

    if (branchStatus === 'close') {
      log.info("Branch closed", { event: 'branch_closed', reqId, branchId, branchStatus });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 200, duration);
      return res.status(200).json({ success: false, branchStatus: 'close', message: "Branch is closed today. Please visit us later!" });
    }

    if (branchStatus === 'break') {
      log.info("Branch on break", { event: 'branch_on_break', reqId, branchId, branchStatus });
      const duration = Date.now() - startTime;
      log.request.completed(reqId, req.method, req.path, 200, duration);
      return res.status(200).json({ success: false, branchStatus: 'break', message: "Branch is on break. Please come back after some time!" });
    }

    const cacheKey = CacheKeys.categories(branchId);
    const cachedData = await getCache(cacheKey);

    let categories;
    if (cachedData) {
      categories = cachedData.map(cat => ({
        category_id: cat.category_id,
        name: cat.category_name,
        description: cat.description,
        image_path: cat.image_path,
        created_at: cat.created_at
      }));

      const duration = Date.now() - startTime;
      log.performance('getCategoryForGuest', duration, { reqId, cached: true });
      log.info("Categories fetched for guest (cached)", { event: 'categories_fetched', reqId, branchId, count: categories.length });
      log.request.completed(reqId, req.method, req.path, 200, duration, { categories: categories.length, cached: true });

      return res.status(200).json({ success: true, branchStatus: 'live', branchId, categories });
    }

    const result = await pool.query(
      "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
      [branchId]
    );

    await setCache(cacheKey, result.rows);

    categories = result.rows.map(cat => ({
      category_id: cat.category_id,
      name: cat.category_name,
      description: cat.description,
      image_path: cat.image_path,
      created_at: cat.created_at
    }));

    const duration = Date.now() - startTime;
    log.performance('getCategoryForGuest', duration, { reqId, cached: false });
    log.info("Categories fetched for guest", { event: 'categories_fetched', reqId, branchId, count: categories.length });
    log.request.completed(reqId, req.method, req.path, 200, duration, { categories: categories.length });

    res.status(200).json({ success: true, branchStatus: 'live', branchId, categories });
  } catch (err) {
    const duration = Date.now() - startTime;
    log.error("Failed to get categories for guest", { event: 'get_categories_failed', reqId, error: err.message, stack: err.stack });
    log.request.completed(reqId, req.method, req.path, 500, duration, { error: err.message });
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// export const getProductsforGuest = async (req, res) => {
//   const startTime = Date.now();
//   const reqId = crypto.randomBytes(6).toString("hex");

//   try {
//     const { categoryId } = req.params;

//     log.request.started(reqId, req.method, req.path, { categoryId });

//     const categoryQuery = await pool.query(
//       "SELECT branch_id FROM categories WHERE category_id = $1",
//       [categoryId]
//     );

//     if (categoryQuery.rows.length === 0) {
//       log.warn("Category not found", { event: 'category_not_found', reqId, categoryId });
//       const duration = Date.now() - startTime;
//       log.request.completed(reqId, req.method, req.path, 404, duration);
//       return res.status(404).json({ message: "Category not found" });
//     }

//     const branchId = categoryQuery.rows[0].branch_id;

//     const cacheKey = CacheKeys.products(branchId, categoryId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       const duration = Date.now() - startTime;
//       log.performance('getProductsforGuest', duration, { reqId, cached: true });
//       log.info("Products fetched for guest (cached)", { event: 'products_fetched', reqId, categoryId, count: cachedData.length });
//       log.request.completed(reqId, req.method, req.path, 200, duration, { products: cachedData.length, cached: true });
//       return res.status(200).json(cachedData);
//     }

//     const query = `
//       SELECT p.product_id, p.product_name, p.image,
//         COALESCE(json_agg(json_build_object('variant_id', v.variant_id, 'variant_name', v.variant_name, 'price', v.price)) 
//         FILTER (WHERE v.variant_id IS NOT NULL), '[]') AS variants
//       FROM products p
//       LEFT JOIN product_variants v ON p.product_id = v.product_id
//       WHERE p.category_id = $1
//       GROUP BY p.product_id, p.product_name, p.image
//       ORDER BY p.product_name ASC
//     `;

//     const result = await pool.query(query, [categoryId]);
//     await setCache(cacheKey, result.rows || []);

//     const duration = Date.now() - startTime;
//     log.performance('getProductsforGuest', duration, { reqId, cached: false });
//     log.info("Products fetched for guest", { event: 'products_fetched', reqId, categoryId, count: (result.rows || []).length });
//     log.request.completed(reqId, req.method, req.path, 200, duration, { products: (result.rows || []).length });

//     res.status(200).json(result.rows || []);
//   } catch (error) {
//     const duration = Date.now() - startTime;
//     log.error("Failed to get products for guest", { event: 'get_products_failed', reqId, error: error.message, stack: error.stack });
//     log.request.completed(reqId, req.method, req.path, 500, duration, { error: error.message });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const getProductsforGuest = async (req, res) => {
//   try {
//     const { categoryId } = req.params;

//     const query = `
//       SELECT 
//         p.product_id,
//         p.product_name,
//         p.image,
//         COALESCE(
//           json_agg(
//             json_build_object(
//               'variant_id', v.variant_id,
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

//     res.status(200).json(result.rows || []);
//     logger.info("getProductsforGuest: Success", {
//       categoryId,
//       productsCount: (result.rows || []).length
//     });
//   } catch (error) {
//     logger.error("getProductsforGuest: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };





//changesssssssssssssssssssssssssssssss
export const getProductsforGuest = async (req, res) => {
  try {
    const { categoryId } = req.params;

    const query = `
      SELECT 
        p.product_id,
        p.product_name,
        p.image,
        p.availability,
        COALESCE(
          json_agg(
            json_build_object(
              'variant_id', v.variant_id,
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

    log.info("getProductsforGuest: Success", {
      categoryId,
      productsCount: (result.rows || []).length
    });

    return res.status(200).json(result.rows || []);

  } catch (error) {
    log.error("getProductsforGuest: Failed", {
      error: error.message,
      stack: error.stack
    });

    return res.status(500).json({ message: "Server error" });
  }
};












































// withou caching
// import pool from "../data-source.js";
// import logger from "../utility/winston-log-order.js";
// import { getCache, setCache, CacheKeys} from "../conf/redis-caching.js";

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //          A D M I N
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const getCategoriesForAdminToCreateOrder = async (req, res) => {
//   try {
//     const { customer_id } = req.admin;
//     const { branchId } = req.body;

//     // Try cache first
//     const cacheKey = CacheKeys.categories(branchId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getCategoriesForAdminToCreateOrder: Cache hit", {
//         userId: customer_id,
//         branchId,
//         categoriesCount: cachedData.length
//       });
//       return res.status(200).json(cachedData);
//     }

//     // Cache miss - fetch from DB
//     const categoryResult = await pool.query(
//       "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//       [branchId]
//     );

//     // Store in cache
//     await setCache(cacheKey, categoryResult.rows);

//     logger.info("getCategoriesForAdminToCreateOrder: Success (DB)", {
//       userId: customer_id,
//       branchId,
//       categoriesCount: categoryResult.rows.length
//     });

//     res.status(200).json(categoryResult.rows);
//   } catch (err) {
//     logger.error("getCategoriesForAdminToCreateOrder: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ error: "Internal Server Error" });
//   }
// };

// export const getProductsForAdminToCreateOrder = async (req, res) => {
//   try {
//     const { customer_id } = req.admin;
//     const { categoryId } = req.params;

//     const categoryCheck = await pool.query(
//       `SELECT c.category_id, c.branch_id
//        FROM categories c
//        INNER JOIN branches br ON c.branch_id = br.branch_id
//        INNER JOIN businesses b ON br.business_id = b.business_id
//        WHERE c.category_id = $1 AND b.customer_id = $2 `,
//       [categoryId, customer_id]
//     );

//     if (categoryCheck.rows.length === 0) {
//       logger.warn("getProductsForAdminToCreateOrder: Not found", {
//         userId: customer_id,
//         categoryId
//       });
//       return res.status(404).json({ message: "Category not found" });
//     }

//     const branchId = categoryCheck.rows[0].branch_id;

//     // Try cache
//     const cacheKey = CacheKeys.products(branchId, categoryId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getProductsForAdminToCreateOrder: Cache hit", {
//         userId: customer_id,
//         categoryId,
//         productsCount: cachedData.length
//       });
//       return res.status(200).json(cachedData);
//     }

//     // Cache miss - fetch from DB
//     const result = await pool.query(
//       `SELECT product_id, product_name, description, image
//        FROM products
//        WHERE category_id = $1
//        ORDER BY created_at DESC`,
//       [categoryId]
//     );

//     // Store in cache
//     await setCache(cacheKey, result.rows);

//     logger.info("getProductsForAdminToCreateOrder: Success (DB)", {
//       userId: customer_id,
//       categoryId,
//       productsCount: result.rows.length
//     });

//     res.status(200).json(result.rows);
//   } catch (error) {
//     logger.error("getProductsForAdminToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const getProductVariantsForAdminToCreateOrder = async (req, res) => {
//   try {
//     const { productId } = req.params;
//     const { customer_id } = req.admin;

//     if (!productId) {
//       logger.warn("getProductVariantsForAdminToCreateOrder: Validation failed", {
//         userId: customer_id
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Product ID is required"
//       });
//     }

//     // Try cache
//     const cacheKey = CacheKeys.variants(productId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getProductVariantsForAdminToCreateOrder: Cache hit", {
//         userId: customer_id,
//         productId,
//         variantCount: cachedData.length
//       });
//       return res.status(200).json({
//         success: true,
//         customerId: customer_id,
//         variants: cachedData
//       });
//     }

//     // Cache miss - fetch from DB
//     const query = `
//       SELECT 
//         variant_id,
//         variant_name,
//         price
//       FROM product_variants 
//       WHERE product_id = $1
//       ORDER BY 
//         CASE variant_name
//           WHEN 'small' THEN 1
//           WHEN 'half' THEN 2
//           WHEN 'medium' THEN 3
//           WHEN 'full' THEN 4
//           WHEN 'large' THEN 5
//           WHEN 'only' THEN 6
//         END
//     `;

//     const result = await pool.query(query, [productId]);

//     // Store in cache
//     await setCache(cacheKey, result.rows);

//     logger.info("getProductVariantsForAdminToCreateOrder: Success (DB)", {
//       userId: customer_id,
//       productId,
//       variantCount: result.rows.length
//     });

//     res.status(200).json({
//       success: true,
//       customerId: customer_id,
//       variants: result.rows
//     });
//   } catch (error) {
//     logger.error("getProductVariantsForAdminToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Error fetching variants",
//       variants: []
//     });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //          S T A F F
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const getCategoriesForemployee = async (req, res) => {
//   try {
//     const branchId = req.staff?.branchId;

//     if (!branchId) {
//       logger.warn("getCategoriesForemployee: Validation failed");
//       return res.status(400).json({ error: "Branch ID missing" });
//     }

//     // Try cache
//     const cacheKey = CacheKeys.categories(branchId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getCategoriesForemployee: Cache hit", {
//         branchId,
//         categoriesCount: cachedData.length
//       });
//       return res.status(200).json(cachedData);
//     }

//     // Cache miss - fetch from DB
//     const categoryResult = await pool.query(
//       "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//       [branchId]
//     );

//     // Store in cache
//     await setCache(cacheKey, categoryResult.rows);

//     logger.info("getCategoriesForemployee: Success (DB)", {
//       branchId,
//       categoriesCount: categoryResult.rows.length
//     });

//     res.status(200).json(categoryResult.rows);
//   } catch (err) {
//     logger.error("getCategoriesForemployee: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ error: "Internal Server Error" });
//   }
// };

// export const getCategoriesForBranchToCreateOrder = async (req, res) => {
//   try {
//     const { staffId } = req.staff || {};
//     const { branchId } = req.body || {};

//     if (!branchId) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Validation failed", {
//         staffId
//       });
//       return res.status(400).json({
//         success: false,
//         message: "branchId is required",
//       });
//     }

//     if (!staffId) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Unauthorized", { branchId });
//       return res.status(401).json({
//         success: false,
//         message: "Staff not authenticated",
//       });
//     }

//     const staffResult = await pool.query(
//       `SELECT branch_id 
//        FROM branch_staff 
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Not found", { staffId });
//       return res.status(401).json({
//         success: false,
//         message: "Invalid staff",
//       });
//     }

//     const staffBranchId = staffResult.rows[0].branch_id;

//     if (staffBranchId !== branchId) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Forbidden", {
//         staffId,
//         staffBranchId,
//         branchId
//       });
//       return res.status(403).json({
//         success: false,
//         message: "Unauthorized branch access",
//       });
//     }

//     // Try cache
//     const cacheKey = CacheKeys.categories(branchId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getCategoriesForBranchToCreateOrder: Cache hit", {
//         staffId,
//         branchId,
//         categoriesCount: cachedData.length
//       });
//       return res.status(200).json({
//         success: true,
//         data: cachedData,
//       });
//     }

//     // Cache miss - fetch from DB
//     const categoryResult = await pool.query(
//       `SELECT * 
//        FROM categories 
//        WHERE branch_id = $1 
//        ORDER BY created_at ASC`,
//       [branchId]
//     );

//     // Store in cache
//     await setCache(cacheKey, categoryResult.rows);

//     logger.info("getCategoriesForBranchToCreateOrder: Success (DB)", {
//       staffId,
//       branchId,
//       categoriesCount: categoryResult.rows.length
//     });

//     res.status(200).json({
//       success: true,
//       data: categoryResult.rows,
//     });
//   } catch (err) {
//     logger.error("getCategoriesForBranchToCreateOrder: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Internal Server Error",
//     });
//   }
// };

// export const getProductsForBranchToCreateOrder = async (req, res) => {
//   try {
//     const { staffId } = req.staff;
//     const { categoryId } = req.params;

//     const staffResult = await pool.query(
//       `SELECT branch_id
//        FROM branch_staff
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("getProductsForBranchToCreateOrder: Not found", { staffId });
//       return res.status(401).json({
//         success: false,
//         message: "Invalid staff",
//       });
//     }

//     const staffBranchId = staffResult.rows[0].branch_id;

//     const categoryCheck = await pool.query(
//       `SELECT category_id
//        FROM categories
//        WHERE category_id = $1
//        AND branch_id = $2`,
//       [categoryId, staffBranchId]
//     );

//     if (categoryCheck.rows.length === 0) {
//       logger.warn("getProductsForBranchToCreateOrder: Forbidden", {
//         staffId,
//         categoryId,
//         staffBranchId
//       });
//       return res.status(403).json({
//         success: false,
//         message: "Category does not belong to this branch",
//       });
//     }

//     // Try cache
//     const cacheKey = CacheKeys.products(staffBranchId, categoryId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getProductsForBranchToCreateOrder: Cache hit", {
//         staffId,
//         categoryId,
//         productsCount: cachedData.length
//       });
//       return res.status(200).json({
//         success: true,
//         data: cachedData,
//       });
//     }

//     // Cache miss - fetch from DB
//     const result = await pool.query(
//       `SELECT product_id, product_name, description, image
//        FROM products
//        WHERE category_id = $1
//        ORDER BY created_at DESC`,
//       [categoryId]
//     );

//     // Store in cache
//     await setCache(cacheKey, result.rows);

//     logger.info("getProductsForBranchToCreateOrder: Success (DB)", {
//       staffId,
//       categoryId,
//       productsCount: result.rows.length
//     });

//     res.status(200).json({
//       success: true,
//       data: result.rows,
//     });
//   } catch (error) {
//     logger.error("getProductsForBranchToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// export const getProductVariantsForBranchToCreateOrder = async (req, res) => {
//   try {
//     const { staffId } = req.staff;
//     const { productId } = req.params;

//     if (!productId) {
//       logger.warn("getProductVariantsForBranchToCreateOrder: Validation failed", {
//         staffId
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Product ID is required",
//       });
//     }

//     const staffResult = await pool.query(
//       `SELECT branch_id
//        FROM branch_staff
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("getProductVariantsForBranchToCreateOrder: Not found", { staffId });
//       return res.status(401).json({
//         success: false,
//         message: "Invalid staff",
//       });
//     }

//     const staffBranchId = staffResult.rows[0].branch_id;

//     const ownershipCheck = await pool.query(
//       `SELECT p.product_id
//        FROM products p
//        INNER JOIN categories c ON p.category_id = c.category_id
//        INNER JOIN branches b ON c.branch_id = b.branch_id
//        WHERE p.product_id = $1
//        AND b.branch_id = $2`,
//       [productId, staffBranchId]
//     );

//     if (ownershipCheck.rows.length === 0) {
//       logger.warn("getProductVariantsForBranchToCreateOrder: Forbidden", {
//         staffId,
//         staffBranchId,
//         productId
//       });
//       return res.status(403).json({
//         success: false,
//         message: "Product does not belong to this branch",
//       });
//     }

//     // Try cache
//     const cacheKey = CacheKeys.variants(productId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getProductVariantsForBranchToCreateOrder: Cache hit", {
//         staffId,
//         productId,
//         variantCount: cachedData.length
//       });
//       return res.status(200).json({
//         success: true,
//         variants: cachedData,
//       });
//     }

//     // Cache miss - fetch from DB
//     const query = `
//       SELECT 
//         variant_id,
//         variant_name,
//         price
//       FROM product_variants 
//       WHERE product_id = $1
//       ORDER BY 
//         CASE variant_name
//           WHEN 'small' THEN 1
//           WHEN 'half' THEN 2
//           WHEN 'medium' THEN 3
//           WHEN 'full' THEN 4
//           WHEN 'large' THEN 5
//           WHEN 'only' THEN 6
//         END
//     `;

//     const result = await pool.query(query, [productId]);

//     // Store in cache
//     await setCache(cacheKey, result.rows);

//     logger.info("getProductVariantsForBranchToCreateOrder: Success (DB)", {
//       staffId,
//       productId,
//       variantCount: result.rows.length
//     });

//     res.status(200).json({
//       success: true,
//       variants: result.rows,
//     });
//   } catch (error) {
//     logger.error("getProductVariantsForBranchToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Error fetching variants",
//       variants: [],
//     });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //           G U E S T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const getCategoryForGuest = async (req, res) => {
//   try {
//     const { branchId, qrCode } = req.body;

//     if (!branchId || !qrCode) {
//       logger.warn("getCategoryForGuest: Validation failed");
//       return res.status(400).json({
//         success: false,
//         message: "branchId and qrCode required",
//       });
//     }

//     const qrCheck = await pool.query(
//       "SELECT business_id FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (qrCheck.rows.length === 0) {
//       logger.warn("getCategoryForGuest: Not found", {
//         branchId,
//         qrCode
//       });
//       return res.status(404).json({
//         success: false,
//         message: "Invalid QR code",
//       });
//     }

//     const businessId = qrCheck.rows[0].business_id;

//     if (!businessId) {
//       logger.warn("getCategoryForGuest: Conflict", {
//         branchId,
//         qrCode
//       });
//       return res.status(400).json({
//         success: false,
//         message: "QR not linked to any business",
//       });
//     }

//     const branchCheck = await pool.query(
//       "SELECT branch_id, branch_status FROM branches WHERE branch_id = $1 AND business_id = $2",
//       [branchId, businessId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("getCategoryForGuest: Conflict", {
//         branchId,
//         qrCode
//       });
//       return res.status(409).json({
//         success: false,
//         message: "Branch does not belong to this business",
//       });
//     }

//     const branchStatus = branchCheck.rows[0].branch_status;

//     if (branchStatus === 'close') {
//       logger.info("getCategoryForGuest: Closed", {
//         branchId,
//         branchStatus
//       });
//       return res.status(200).json({
//         success: false,
//         branchStatus: 'close',
//         message: "Branch is closed today. Please visit us later!",
//       });
//     }

//     if (branchStatus === 'break') {
//       logger.info("getCategoryForGuest: Break", {
//         branchId,
//         branchStatus
//       });
//       return res.status(200).json({
//         success: false,
//         branchStatus: 'break',
//         message: "Branch is on break. Please come back after some time!",
//       });
//     }

//     // Try cache
//     const cacheKey = CacheKeys.categories(branchId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       const categories = cachedData.map(cat => ({
//         category_id: cat.category_id,
//         name: cat.category_name,
//         description: cat.description,
//         image_path: cat.image_path,
//         created_at: cat.created_at
//       }));

//       logger.info("getCategoryForGuest: Cache hit", {
//         branchId,
//         branchStatus: "live",
//         categoriesCount: categories.length
//       });

//       return res.status(200).json({
//         success: true,
//         branchStatus: 'live',
//         branchId,
//         categories: categories,
//       });
//     }

//     // Cache miss - fetch from DB
//     const result = await pool.query(
//       "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//       [branchId]
//     );

//     // Store in cache
//     await setCache(cacheKey, result.rows);

//     const categories = result.rows.map(cat => ({
//       category_id: cat.category_id,
//       name: cat.category_name,
//       description: cat.description,
//       image_path: cat.image_path,
//       created_at: cat.created_at
//     }));

//     logger.info("getCategoryForGuest: Success (DB)", {
//       branchId,
//       branchStatus: "live",
//       categoriesCount: categories.length
//     });

//     res.status(200).json({
//       success: true,
//       branchStatus: 'live',
//       branchId,
//       categories: categories,
//     });

//   } catch (err) {
//     logger.error("getCategoryForGuest: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// export const getProductsforGuest = async (req, res) => {
//   try {
//     const { categoryId } = req.params;

//     // For guest products, we need branchId for cache key
//     // Get branchId from category
//     const categoryQuery = await pool.query(
//       "SELECT branch_id FROM categories WHERE category_id = $1",
//       [categoryId]
//     );

//     if (categoryQuery.rows.length === 0) {
//       logger.warn("getProductsforGuest: Category not found", { categoryId });
//       return res.status(404).json({ message: "Category not found" });
//     }

//     const branchId = categoryQuery.rows[0].branch_id;

//     // Try cache
//     const cacheKey = CacheKeys.products(branchId, categoryId);
//     const cachedData = await getCache(cacheKey);

//     if (cachedData) {
//       logger.info("getProductsforGuest: Cache hit", {
//         categoryId,
//         productsCount: cachedData.length
//       });
//       return res.status(200).json(cachedData);
//     }

//     // Cache miss - fetch from DB
//     const query = `
//       SELECT 
//         p.product_id,
//         p.product_name,
//         p.image,
//         COALESCE(
//           json_agg(
//             json_build_object(
//               'variant_id', v.variant_id,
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

//     // Store in cache
//     await setCache(cacheKey, result.rows || []);

//     logger.info("getProductsforGuest: Success (DB)", {
//       categoryId,
//       productsCount: (result.rows || []).length
//     });

//     res.status(200).json(result.rows || []);
//   } catch (error) {
//     logger.error("getProductsforGuest: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// withou caching

// import pool from "../data-source.js";
// import logger from "../utility/winston-log-order.js";


// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //          A D M I N
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const getCategoriesForAdminToCreateOrder = async (req, res) => {
//   try {
//     const { customer_id } = req.admin;
//     const { branchId } = req.body;
//     const categoryResult = await pool.query(
//       "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//       [branchId]
//     );
//     res.status(200).json(categoryResult.rows);
//     logger.info("getCategoriesForAdminToCreateOrder: Success", {
//       userId: customer_id,
//       branchId,
//       categoriesCount: categoryResult.rows.length
//     });
//   } catch (err) {
//     logger.error("getCategoriesForAdminToCreateOrder: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ error: "Internal Server Error" });
//   }
// };

// export const getProductsForAdminToCreateOrder = async (req, res) => {
//   try {
//     const { customer_id } = req.admin;
//     const { categoryId } = req.params;

//     const categoryCheck = await pool.query(
//       `SELECT c.category_id
//        FROM categories c
//        INNER JOIN branches br ON c.branch_id = br.branch_id
//        INNER JOIN businesses b ON br.business_id = b.business_id
//        WHERE c.category_id = $1 AND b.customer_id = $2 `,
//       [categoryId, customer_id]
//     );

//     if (categoryCheck.rows.length === 0) {
//       logger.warn("getProductsForAdminToCreateOrder: Not found", {
//         userId: customer_id,
//         categoryId
//       });
//       return res.status(404).json({ message: "Category not found" });
//     }

//     const result = await pool.query(
//       `SELECT product_id, product_name, description, image
//        FROM products
//        WHERE category_id = $1
//        ORDER BY created_at DESC`,
//       [categoryId]
//     );

//     res.status(200).json(result.rows);
//     logger.info("getProductsForAdminToCreateOrder: Success", {
//       userId: customer_id,
//       categoryId,
//       productsCount: result.rows.length
//     });
//   } catch (error) {
//     logger.error("getProductsForAdminToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };

// export const getProductVariantsForAdminToCreateOrder = async (req, res) => {
//   try {
//     const { productId } = req.params;
//     const { customer_id } = req.admin;

//     if (!productId) {
//       logger.warn("getProductVariantsForAdminToCreateOrder: Validation failed", {
//         userId: customer_id
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Product ID is required"
//       });
//     }

//     const query = `
//       SELECT 
//         variant_id,
//         variant_name,
//         price
//       FROM product_variants 
//       WHERE product_id = $1
//       ORDER BY 
//         CASE variant_name
//           WHEN 'small' THEN 1
//           WHEN 'half' THEN 2
//           WHEN 'medium' THEN 3
//           WHEN 'full' THEN 4
//           WHEN 'large' THEN 5
//           WHEN 'only' THEN 6
//         END
//     `;

//     const result = await pool.query(query, [productId]);

//     res.status(200).json({
//       success: true,
//       customerId: customer_id,
//       variants: result.rows
//     });
//     logger.info("getProductVariantsForAdminToCreateOrder: Success", {
//       userId: customer_id,
//       productId,
//       variantCount: result.rows.length
//     });
//   } catch (error) {
//     logger.error("getProductVariantsForAdminToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Error fetching variants",
//       variants: []
//     });
//   }
// };

// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //          staff
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */


// export const getCategoriesForemployee = async (req, res) => {
//   try {
//     const branchId = req.staff?.branchId;
//     if (!branchId) {
//       logger.warn("getCategoriesForemployee: Validation failed");
//       return res.status(400).json({ error: "Branch ID missing" });
//     }
//     const categoryResult = await pool.query(
//        "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//       [branchId]
//     );
//     res.status(200).json(categoryResult.rows);
//     logger.info("getCategoriesForemployee: Success", {
//       branchId,
//       categoriesCount: categoryResult.rows.length
//     });
//   } catch (err) {
//     logger.error("getCategoriesForemployee: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({ error: "Internal Server Error" });
//   }
// };

// export const getCategoriesForBranchToCreateOrder = async (req, res) => {
//   try {
//     const { staffId } = req.staff || {};
//     const { branchId } = req.body || {};

//     if (!branchId) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Validation failed", {
//         staffId
//       });
//       return res.status(400).json({
//         success: false,
//         message: "branchId is required",
//       });
//     }

//     if (!staffId) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Unauthorized", { branchId });
//       return res.status(401).json({
//         success: false,
//         message: "Staff not authenticated",
//       });
//     }

//     const staffResult = await pool.query(
//       `SELECT branch_id 
//        FROM branch_staff 
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Not found", { staffId });
//       return res.status(401).json({
//         success: false,
//         message: "Invalid staff",
//       });
//     }

//     const staffBranchId = staffResult.rows[0].branch_id;

//     if (staffBranchId !== branchId) {
//       logger.warn("getCategoriesForBranchToCreateOrder: Forbidden", {
//         staffId,
//         staffBranchId,
//         branchId
//       });
//       return res.status(403).json({
//         success: false,
//         message: "Unauthorized branch access",
//       });
//     }

//     const categoryResult = await pool.query(
//       `SELECT * 
//        FROM categories 
//        WHERE branch_id = $1 
//        ORDER BY created_at ASC`,
//       [branchId]
//     );

//     res.status(200).json({
//       success: true,
//       data: categoryResult.rows,
//     });
//     logger.info("getCategoriesForBranchToCreateOrder: Success", {
//       staffId,
//       branchId,
//       categoriesCount: categoryResult.rows.length
//     });
//   } catch (err) {
//     logger.error("getCategoriesForBranchToCreateOrder: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Internal Server Error",
//     });
//   }
// };



// export const getProductsForBranchToCreateOrder = async (req, res) => {
//   try {
//     const { staffId } = req.staff;
//     const { categoryId } = req.params;

//     const staffResult = await pool.query(
//       `SELECT branch_id
//        FROM branch_staff
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("getProductsForBranchToCreateOrder: Not found", { staffId });
//       return res.status(401).json({
//         success: false,
//         message: "Invalid staff",
//       });
//     }

//     const staffBranchId = staffResult.rows[0].branch_id;

//     const categoryCheck = await pool.query(
//       `SELECT category_id
//        FROM categories
//        WHERE category_id = $1
//        AND branch_id = $2`,
//       [categoryId, staffBranchId]
//     );

//     if (categoryCheck.rows.length === 0) {
//       logger.warn("getProductsForBranchToCreateOrder: Forbidden", {
//         staffId,
//         staffBranchId,
//         categoryId
//       });
//       return res.status(403).json({
//         success: false,
//         message: "Category does not belong to this branch",
//       });
//     }

//     const result = await pool.query(
//       `SELECT product_id, product_name, description, image
//        FROM products
//        WHERE category_id = $1
//        ORDER BY created_at DESC`,
//       [categoryId]
//     );

//     res.status(200).json(result.rows);
//     logger.info("getProductsForBranchToCreateOrder: Success", {
//       staffId,
//       categoryId,
//       productsCount: result.rows.length
//     });
//   } catch (error) {
//     logger.error("getProductsForBranchToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };


// export const getProductVariantsForBranchToCreateOrder = async (req, res) => {
//   try {
//     const { staffId } = req.staff;
//     const { productId } = req.params;

//     if (!productId) {
//       logger.warn("getProductVariantsForBranchToCreateOrder: Validation failed", {
//         staffId
//       });
//       return res.status(400).json({
//         success: false,
//         message: "Product ID is required",
//       });
//     }

//     const staffResult = await pool.query(
//       `SELECT branch_id
//        FROM branch_staff
//        WHERE staff_id = $1`,
//       [staffId]
//     );

//     if (staffResult.rows.length === 0) {
//       logger.warn("getProductVariantsForBranchToCreateOrder: Not found", { staffId });
//       return res.status(401).json({
//         success: false,
//         message: "Invalid staff",
//       });
//     }

//     const staffBranchId = staffResult.rows[0].branch_id;

//     const ownershipCheck = await pool.query(
//       `SELECT p.product_id
//        FROM products p
//        INNER JOIN categories c ON p.category_id = c.category_id
//        INNER JOIN branches b ON c.branch_id = b.branch_id
//        WHERE p.product_id = $1
//        AND b.branch_id = $2`,
//       [productId, staffBranchId]
//     );

//     if (ownershipCheck.rows.length === 0) {
//       logger.warn("getProductVariantsForBranchToCreateOrder: Forbidden", {
//         staffId,
//         staffBranchId,
//         productId
//       });
//       return res.status(403).json({
//         success: false,
//         message: "Product does not belong to this branch",
//       });
//     }

//     const query = `
//       SELECT 
//         variant_id,
//         variant_name,
//         price
//       FROM product_variants 
//       WHERE product_id = $1
//       ORDER BY 
//         CASE variant_name
//           WHEN 'small' THEN 1
//           WHEN 'half' THEN 2
//           WHEN 'medium' THEN 3
//           WHEN 'full' THEN 4
//           WHEN 'large' THEN 5
//           WHEN 'only' THEN 6
//         END
//     `;

//     const result = await pool.query(query, [productId]);

//     res.status(200).json({
//       success: true,
//       variants: result.rows,
//     });
//     logger.info("getProductVariantsForBranchToCreateOrder: Success", {
//       staffId,
//       productId,
//       variantCount: result.rows.length
//     });
//   } catch (error) {
//     logger.error("getProductVariantsForBranchToCreateOrder: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Error fetching variants",
//       variants: [],
//     });
//   }
// };



// /*///////////////////////////////////////////////////////////////////////////////////////
// //                                                                                    
// //                                                                                
// //           G U E S T
// //
// //
// //////////////////////////////////////////////////////////////////////////////////////// */

// export const getCategoryForGuest = async (req, res) => {
//   try {
//     const { branchId, qrCode } = req.body;

//     if (!branchId || !qrCode) {
//       logger.warn("getCategoryForGuest: Validation failed");
//       return res.status(400).json({
//         success: false,
//         message: "branchId and qrCode required",
//       });
//     }

//     const qrCheck = await pool.query(
//       "SELECT business_id FROM qr_codes WHERE qr_code = $1",
//       [qrCode]
//     );

//     if (qrCheck.rows.length === 0) {
//       logger.warn("getCategoryForGuest: Not found", {
//         branchId,
//         qrCode
//       });
//       return res.status(404).json({
//         success: false,
//         message: "Invalid QR code",
//       });
//     }

//     const businessId = qrCheck.rows[0].business_id;

//     if (!businessId) {
//       logger.warn("getCategoryForGuest: Conflict", {
//         branchId,
//         qrCode
//       });
//       return res.status(400).json({
//         success: false,
//         message: "QR not linked to any business",
//       });
//     }

//     const branchCheck = await pool.query(
//       "SELECT branch_id, branch_status FROM branches WHERE branch_id = $1 AND business_id = $2",
//       [branchId, businessId]
//     );

//     if (branchCheck.rows.length === 0) {
//       logger.warn("getCategoryForGuest: Conflict", {
//         branchId,
//         qrCode
//       });
//       return res.status(409).json({
//         success: false,
//         message: "Branch does not belong to this business",
//       });
//     }

//     const branchStatus = branchCheck.rows[0].branch_status;

//     if (branchStatus === 'close') {
//       logger.info("getCategoryForGuest: Closed", {
//         branchId,
//         branchStatus
//       });
//       return res.status(200).json({
//         success: false,
//         branchStatus: 'close',
//         message: "Branch is closed today. Please visit us later!",
//       });
//     }

//     if (branchStatus === 'break') {
//       logger.info("getCategoryForGuest: Break", {
//         branchId,
//         branchStatus
//       });
//       return res.status(200).json({
//         success: false,
//         branchStatus: 'break',
//         message: "Branch is on break. Please come back after some time!",
//       });
//     }

//     const result = await pool.query(
//       "SELECT * FROM categories WHERE branch_id = $1 ORDER BY created_at ASC",
//       [branchId]
//     );

//     const categories = result.rows.map(cat => ({
//       category_id: cat.category_id,
//       name: cat.category_name,
//       description: cat.description,
//       image_path: cat.image_path,
//       created_at: cat.created_at
//     }));

//     res.status(200).json({
//       success: true,
//       branchStatus: 'live',
//       branchId,
//       categories: categories,
//     });

//     logger.info("getCategoryForGuest: Success", {
//       branchId,
//       branchStatus: "live",
//       categoriesCount: categories.length
//     });

//   } catch (err) {
//     logger.error("getCategoryForGuest: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };

// export const getProductsforGuest = async (req, res) => {
//   try {
//     const { categoryId } = req.params;

//     const query = `
//       SELECT 
//         p.product_id,
//         p.product_name,
//         p.image,
//         COALESCE(
//           json_agg(
//             json_build_object(
//               'variant_id', v.variant_id,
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

//     res.status(200).json(result.rows || []);
//     logger.info("getProductsforGuest: Success", {
//       categoryId,
//       productsCount: (result.rows || []).length
//     });
//   } catch (error) {
//     logger.error("getProductsforGuest: Failed", {
//       error: error.message,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Server error" });
//   }
// };