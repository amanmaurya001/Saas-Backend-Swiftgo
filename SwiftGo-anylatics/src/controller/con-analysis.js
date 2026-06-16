import Order from "../models/mod-orders.js";
import pool from "../data-source.js";
import { log } from "../utility/winston-log-anylatics.js";


export const getTodayStatsByCustomer = async (req, res) => {
  try {
    const customerId = req.admin.customer_id;
    const { branchId } = req.body;
 
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
    const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
 
    // ============================
    // TODAY'S ORDERS — single call
    // ============================
    const todayOrders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: startOfToday, $lte: endOfToday }
    });
 
    const totalOrders = todayOrders.length;
 
    const totalSales = todayOrders.reduce(
      (sum, order) => sum + (order.billingDetails?.total || 0),
      0
    );
 
    // orderStatus: "pending" se pending count
    const pendingOrders = todayOrders.filter(
      (order) => order.orderStatus === "pending"
    ).length;
 
    // ============================
    // TOP DISHES
    // ============================
    const dishCount = {};
    todayOrders.forEach((order) => {
      order.items.forEach((item) => {
        dishCount[item.productName] = (dishCount[item.productName] || 0) + 1;
      });
    });
 
    const topDishes = Object.entries(dishCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);
 
    // ============================
    // LAST 10 DAYS — single DB call, filter in memory
    // ============================
    const last10Start = new Date();
    last10Start.setDate(today.getDate() - 9);
    last10Start.setHours(0, 0, 0, 0);
 
    const last10Orders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: last10Start, $lte: endOfToday }
    });
 
    const last10DaysData = [];
    for (let i = 9; i >= 0; i--) {
      const d = new Date();
      d.setDate(today.getDate() - i);
 
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const dateStr = `${yyyy}-${mm}-${dd}`;
 
      const dayOrders = last10Orders.filter((order) => {
        const od = new Date(order.date);
        return (
          od.getFullYear() === d.getFullYear() &&
          od.getMonth() === d.getMonth() &&
          od.getDate() === d.getDate()
        );
      });
 
      last10DaysData.push({
        date: dateStr,
        orders: dayOrders.length,
        sales: dayOrders.reduce(
          (sum, order) => sum + (order.billingDetails?.total || 0),
          0
        ),
      });
    }
 
    // ============================
    // LAST 7 DAYS — single DB call
    // ============================
    const last7Start = new Date();
    last7Start.setDate(last7Start.getDate() - 6);
    last7Start.setHours(0, 0, 0, 0);
 
    const last7DaysOrders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: last7Start, $lte: endOfToday }
    });
 
    let cashOrders = 0;
    let onlineOrders = 0;
    let totalAmount7Days = 0;
    const phoneCountMap = {};
 
    last7DaysOrders.forEach((order) => {
      const method = order.billingDetails?.paymentMethod;
      if (method === "cash") cashOrders++;
      else if (method === "online" || method === "card" || method === "upi") onlineOrders++;
 
      totalAmount7Days += order.billingDetails?.total || 0;
 
      // New vs repeat customers — phone se track karo
      const phone = order.customerPhone;
      if (phone) {
        phoneCountMap[phone] = (phoneCountMap[phone] || 0) + 1;
      }
    });
 
    const avgOrderPrice7Days =
      last7DaysOrders.length > 0
        ? Math.round((totalAmount7Days / last7DaysOrders.length) * 100) / 100
        : 0;
 
    const newCustomers = Object.values(phoneCountMap).filter((c) => c === 1).length;
    const repeatCustomers = Object.values(phoneCountMap).filter((c) => c > 1).length;
 
    // ============================
    // PAST 3 WEEKS — single DB call, filter in memory
    // ============================
    const getWeekStart = (date) => {
      const d = new Date(date);
      const day = d.getDay();
      const diff = (day === 0 ? -6 : 1) - day;
      d.setDate(d.getDate() + diff);
      d.setHours(0, 0, 0, 0);
      return d;
    };
 
    const currentWeekStart = getWeekStart(new Date());
    const past3WeeksStart = new Date(currentWeekStart);
    past3WeeksStart.setDate(past3WeeksStart.getDate() - 21);
 
    const past3WeeksOrders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: past3WeeksStart, $lte: endOfToday }
    });
 
    const past3Weeks = [];
    for (let i = 1; i <= 3; i++) {
      const start = new Date(currentWeekStart);
      start.setDate(start.getDate() - 7 * i);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 59, 999);
 
      const weekOrders = past3WeeksOrders.filter(
        (order) => order.date >= start && order.date <= end
      );
 
      past3Weeks.push({
        week: `${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`,
        sales: weekOrders.reduce(
          (sum, order) => sum + (order.billingDetails?.total || 0),
          0
        ),
      });
    }
 
    // ============================
    // UDHAAR — outstanding_records (PostgreSQL)
    // ============================
    let udhaar = { totalShortAmount: 0, totalShortOrders: 0, recoveredToday: 0 };
    try {
      // Total abhi bhi pending outstanding
      const outstandingResult = await pool.query(
        `SELECT
          COALESCE(SUM(outstanding_amount), 0) as total_amount,
          COUNT(*) as total_orders
         FROM outstanding_records
         WHERE branch_id = $1`,
        [branchId]
      );
 
      // Aaj jo naye outstanding records bane — matlab aaj ka baaki
      const recoveredResult = await pool.query(
        `SELECT COALESCE(SUM(outstanding_amount), 0) as today_outstanding
         FROM outstanding_records
         WHERE branch_id = $1
           AND DATE(created_at) = CURRENT_DATE`,
        [branchId]
      );
 
      udhaar = {
        totalShortAmount: parseFloat(outstandingResult.rows[0].total_amount) || 0,
        totalShortOrders: parseInt(outstandingResult.rows[0].total_orders) || 0,
        recoveredToday: parseFloat(recoveredResult.rows[0].today_outstanding) || 0,
      };
    } catch (udhaarErr) {
      log.error("Udhaar fetch failed", { branchId, errorMessage: udhaarErr.message });
      // Non-blocking
    }
 
    log.info("getTodayStatsByCustomer: Success", {
      userId: customerId,
      totalOrders,
      totalSales,
      pendingOrders,
      topDishes
    });
 
    return res.status(200).json({
      totalOrders,
      totalSales,
      topDishes,
      last10DaysData,
      last7Days: {
        cashOrders,
        onlineOrders,
        avgOrderPrice: avgOrderPrice7Days,
        totalRevenue: totalAmount7Days,
        newCustomers,
        repeatCustomers,
      },
      past3Weeks,
      pendingOrders,
      udhaar,
    });
 
  } catch (err) {
    log.error("getTodayStatsByCustomer: Failed", {
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({ error: "Server error" });
  }
};



// ========== ORDERS PER CATEGORY (Branch → Category → Product → Variant) ==========
export const getOrdersPerCategory = async (req, res) => {
  try {
    const { branchId, filterType = 'today', startDate, endDate } = req.body;
    
    let dateStart, dateEnd;
    const today = new Date();

    switch(filterType) {
      case 'today':
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
        break;

      case 'week':
        const currentDay = today.getDay();
        const diff = currentDay === 0 ? -6 : 1 - currentDay;
        dateStart = new Date(today);
        dateStart.setDate(today.getDate() + diff);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(today);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      case 'month':
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
        break;

      case 'custom':
        if (!startDate || !endDate) {
          log.warn("getOrdersPerCategory: Validation failed");
          return res.status(400).json({
            success: false,
            error: "Start date and end date are required for custom range"
          });
        }
        dateStart = new Date(startDate);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(endDate);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      default:
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    }

    const variantCategoryMap = await pool.query(`
      SELECT 
        pv.variant_id,
        c.category_id,
        c.category_name
      FROM product_variants pv
      INNER JOIN products p ON pv.product_id = p.product_id
      INNER JOIN categories c ON p.category_id = c.category_id
      WHERE c.branch_id = $1
    `, [branchId]);

    const categoryLookup = {};
    variantCategoryMap.rows.forEach(row => {
      categoryLookup[row.variant_id] = {
        categoryId: row.category_id,
        categoryName: row.category_name
      };
    });

    const orders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: dateStart, $lte: dateEnd }
    });

    const categoryStats = {};
    
    orders.forEach(order => {
      order.items.forEach(item => {
        const categoryInfo = categoryLookup[item.productId];
        if (!categoryInfo) {
          log.warn("getOrdersPerCategory: Resource not found");
          return;
        }

        const { categoryId, categoryName } = categoryInfo;
        
        if (!categoryStats[categoryId]) {
          categoryStats[categoryId] = {
            categoryName,
            orderCount: 0,
            revenue: 0,
            quantitySold: 0
          };
        }
        
        categoryStats[categoryId].orderCount += 1;
        categoryStats[categoryId].revenue += item.totalPrice;
        categoryStats[categoryId].quantitySold += item.quantity;
      });
    });

    const totalRevenue = Object.values(categoryStats).reduce((sum, cat) => sum + cat.revenue, 0);
    const totalOrders = Object.values(categoryStats).reduce((sum, cat) => sum + cat.orderCount, 0);

    const categoryData = Object.entries(categoryStats).map(([categoryId, stats]) => ({
      categoryId,
      categoryName: stats.categoryName,
      totalOrders: stats.orderCount,
      revenue: parseFloat(stats.revenue.toFixed(2)),
      quantitySold: stats.quantitySold,
      sharePercentage: totalRevenue > 0 ? parseFloat(((stats.revenue / totalRevenue) * 100).toFixed(2)) : 0,
      performanceScore: parseFloat(((stats.revenue / 1000) * 0.6 + (stats.orderCount / 10) * 0.4).toFixed(2))
    })).sort((a, b) => b.revenue - a.revenue);

    categoryData.forEach((item, index) => {
      item.rank = index + 1;
    });

    log.info("getOrdersPerCategory: Success", {
      branchId,
      filterType,
      totalOrders,
      totalRevenue: totalRevenue.toFixed(2)
    });

    return res.status(200).json({
      success: true,
      filterType,
      dateRange: {
        start: dateStart.toISOString(),
        end: dateEnd.toISOString()
      },
      totalOrders,
      totalRevenue: totalRevenue.toFixed(2),
      categories: categoryData
    });

  } catch (err) {
    log.error("getOrdersPerCategory: Failed", {
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({ 
      success: false,
      error: "Server error",
      message: err.message
    });
  }
};


// ========== ALL ABOUT PRODUCTS (Branch → Category → Product) ==========
export const getAllAboutProducts = async (req, res) => {
  try {
    const { branchId, filterType = 'today', startDate, endDate } = req.body;
    
    let dateStart, dateEnd;
    const today = new Date();

    switch(filterType) {
      case 'today':
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
        break;

      case 'week':
        const currentDay = today.getDay();
        const diff = currentDay === 0 ? -6 : 1 - currentDay;
        dateStart = new Date(today);
        dateStart.setDate(today.getDate() + diff);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(today);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      case 'month':
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
        break;

      case 'custom':
        if (!startDate || !endDate) {
          log.warn("getAllAboutProducts: Validation failed");
          return res.status(400).json({
            success: false,
            error: "Start date and end date are required for custom range"
          });
        }
        dateStart = new Date(startDate);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(endDate);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      default:
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    }

    const variantProductMap = await pool.query(`
      SELECT 
        pv.variant_id,
        p.product_id,
        p.product_name,
        p.description,
        p.image,
        c.category_id,
        c.category_name
      FROM product_variants pv
      INNER JOIN products p ON pv.product_id = p.product_id
      INNER JOIN categories c ON p.category_id = c.category_id
      WHERE c.branch_id = $1
    `, [branchId]);

    const productLookup = {};
    variantProductMap.rows.forEach(row => {
      productLookup[row.variant_id] = {
        productId: row.product_id,
        productName: row.product_name,
        description: row.description,
        image: row.image,
        categoryId: row.category_id,
        categoryName: row.category_name
      };
    });

    const orders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: dateStart, $lte: dateEnd }
    });

    const productStats = {};
    
    orders.forEach(order => {
      order.items.forEach(item => {
        const productInfo = productLookup[item.productId];
        if (!productInfo) {
          log.warn("getAllAboutProducts: Resource not found");
          return;
        }

        const { productId, productName, description, image, categoryId, categoryName } = productInfo;
        
        if (!productStats[productId]) {
          productStats[productId] = {
            productName,
            description,
            image,
            categoryId,
            categoryName,
            orderCount: 0,
            revenue: 0,
            quantitySold: 0
          };
        }
        
        productStats[productId].orderCount += 1;
        productStats[productId].revenue += item.totalPrice;
        productStats[productId].quantitySold += item.quantity;
      });
    });

    const totalRevenue = Object.values(productStats).reduce((sum, prod) => sum + prod.revenue, 0);
    const totalOrders = Object.values(productStats).reduce((sum, prod) => sum + prod.orderCount, 0);

    const productData = Object.entries(productStats).map(([productId, stats]) => ({
      productId,
      categoryName: stats.productName,
      productName: stats.productName,
      description: stats.description,
      image: stats.image,
      categoryId: stats.categoryId,
      actualCategoryName: stats.categoryName,
      totalOrders: stats.orderCount,
      revenue: parseFloat(stats.revenue.toFixed(2)),
      quantitySold: stats.quantitySold,
      sharePercentage: totalRevenue > 0 ? parseFloat(((stats.revenue / totalRevenue) * 100).toFixed(2)) : 0,
      performanceScore: parseFloat(((stats.revenue / 1000) * 0.6 + (stats.orderCount / 10) * 0.4).toFixed(2))
    })).sort((a, b) => b.revenue - a.revenue);

    productData.forEach((item, index) => {
      item.rank = index + 1;
    });

    log.info("getAllAboutProducts: Success", {
      branchId,
      filterType,
      totalOrders,
      totalRevenue: parseFloat(totalRevenue.toFixed(2))
    });

    return res.status(200).json({
      success: true,
      filterType,
      dateRange: {
        start: dateStart.toISOString(),
        end: dateEnd.toISOString()
      },
      totalOrders,
      totalRevenue: parseFloat(totalRevenue.toFixed(2)),
      categories: productData
    });

  } catch (err) {
    log.error("getAllAboutProducts: Failed", {
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({ 
      success: false,
      error: "Server error",
      message: err.message
    });
  }
};



// ========== ALL ABOUT VARIANTS (Branch → Category → Product → Variant) ==========
export const getAllAboutVariants = async (req, res) => {
  try {
    const { branchId, filterType = 'today', startDate, endDate } = req.body;
    
    let dateStart, dateEnd;
    const today = new Date();

    switch(filterType) {
      case 'today':
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
        break;

      case 'week':
        const currentDay = today.getDay();
        const diff = currentDay === 0 ? -6 : 1 - currentDay;
        dateStart = new Date(today);
        dateStart.setDate(today.getDate() + diff);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(today);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      case 'month':
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
        break;

      case 'custom':
        if (!startDate || !endDate) {
          log.warn("getAllAboutVariants: Validation failed");
          return res.status(400).json({
            success: false,
            error: "Start date and end date are required for custom range"
          });
        }
        dateStart = new Date(startDate);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(endDate);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      default:
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    }

    const variantDetailsMap = await pool.query(`
      SELECT 
        pv.variant_id,
        pv.variant_name,
        pv.price,
        p.product_id,
        p.product_name,
        p.description,
        p.image,
        c.category_id,
        c.category_name
      FROM product_variants pv
      INNER JOIN products p ON pv.product_id = p.product_id
      INNER JOIN categories c ON p.category_id = c.category_id
      WHERE c.branch_id = $1
    `, [branchId]);

    const variantLookup = {};
    variantDetailsMap.rows.forEach(row => {
      variantLookup[row.variant_id] = {
        variantId: row.variant_id,
        variantName: row.variant_name,
        price: parseFloat(row.price),
        productId: row.product_id,
        productName: row.product_name,
        description: row.description,
        image: row.image,
        categoryId: row.category_id,
        categoryName: row.category_name
      };
    });

    const orders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: dateStart, $lte: dateEnd }
    });

    const variantStats = {};
    
    orders.forEach(order => {
      order.items.forEach(item => {
        const variantInfo = variantLookup[item.productId];
        if (!variantInfo) {
          log.warn("getAllAboutVariants: Resource not found");
          return;
        }

        const variantId = item.productId;
        
        if (!variantStats[variantId]) {
          variantStats[variantId] = {
            ...variantInfo,
            orderCount: 0,
            revenue: 0,
            quantitySold: 0
          };
        }
        
        variantStats[variantId].orderCount += 1;
        variantStats[variantId].revenue += item.totalPrice;
        variantStats[variantId].quantitySold += item.quantity;
      });
    });

    const totalRevenue = Object.values(variantStats).reduce((sum, variant) => sum + variant.revenue, 0);
    const totalOrders = Object.values(variantStats).reduce((sum, variant) => sum + variant.orderCount, 0);

    const variantData = Object.entries(variantStats).map(([variantId, stats]) => ({
      variantId: stats.variantId,
      categoryName: `${stats.productName} - ${stats.variantName}`,
      variantName: stats.variantName,
      price: stats.price,
      productId: stats.productId,
      productName: stats.productName,
      description: stats.description,
      image: stats.image,
      categoryId: stats.categoryId,
      actualCategoryName: stats.categoryName,
      totalOrders: stats.orderCount,
      revenue: parseFloat(stats.revenue.toFixed(2)),
      quantitySold: stats.quantitySold,
      sharePercentage: totalRevenue > 0 ? parseFloat(((stats.revenue / totalRevenue) * 100).toFixed(2)) : 0,
      performanceScore: parseFloat(((stats.revenue / 1000) * 0.6 + (stats.orderCount / 10) * 0.4).toFixed(2))
    })).sort((a, b) => b.revenue - a.revenue);

    variantData.forEach((item, index) => {
      item.rank = index + 1;
    });

    log.info("getAllAboutVariants: Success", {
      branchId,
      filterType,
      totalOrders,
      totalRevenue: parseFloat(totalRevenue.toFixed(2))
    });

   return res.status(200).json({
      success: true,
      filterType,
      dateRange: {
        start: dateStart.toISOString(),
        end: dateEnd.toISOString()
      },
      totalOrders,
      totalRevenue: parseFloat(totalRevenue.toFixed(2)),
      variants: variantData
    });
  } catch (err) {
    log.error("getAllAboutVariants: Failed", {
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({ 
      success: false,
      error: "Server error",
      message: err.message
    });
  }
};

// ========== OVERVIEW ANALYTICS WITH DATE FILTERS ==========
export const getOverviewAnalytics = async (req, res) => {
  try {
    const { branchId, filterType = 'month', startDate, endDate } = req.body;
    
    let dateStart, dateEnd;
    const today = new Date();

    switch(filterType) {
      case 'today':
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
        break;

      case 'week':
        const currentDay = today.getDay();
        const diff = currentDay === 0 ? -6 : 1 - currentDay;
        dateStart = new Date(today);
        dateStart.setDate(today.getDate() + diff);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(today);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      case 'month':
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
        break;

      case 'custom':
        if (!startDate || !endDate) {
          log.warn("getOverviewAnalytics: Validation failed");
          return res.status(400).json({
            success: false,
            error: "Start date and end date are required for custom range"
          });
        }
        dateStart = new Date(startDate);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(endDate);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      default:
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
    }

    const orders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: dateStart, $lte: dateEnd }
    });

    const totalOrders = orders.length;
    const totalRevenue = orders.reduce(
      (sum, order) => sum + (order.billingDetails?.total || 0),
      0
    );

    const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    const hourCounts = {};
    orders.forEach(order => {
      if (order.time) {
        const hour = parseInt(order.time.split(':')[0]);
        hourCounts[hour] = (hourCounts[hour] || 0) + 1;
      }
    });

    let peakHour = null;
    let maxCount = 0;
    for (const [hour, count] of Object.entries(hourCounts)) {
      if (count > maxCount) {
        maxCount = count;
        peakHour = parseInt(hour);
      }
    }

    const peakOrderHours = peakHour !== null 
      ? `${peakHour}:00 - ${(peakHour + 1) % 24}:00` 
      : 'N/A';

    const customerPhones = {};
    orders.forEach(order => {
      if (order.customerPhone) {
        customerPhones[order.customerPhone] = (customerPhones[order.customerPhone] || 0) + 1;
      }
    });

    const returningCustomers = Object.values(customerPhones).filter(count => count > 1).length;
    const totalUniqueCustomers = Object.keys(customerPhones).length;
    const returningCustomerPercentage = totalUniqueCustomers > 0 
      ? ((returningCustomers / totalUniqueCustomers) * 100).toFixed(0)
      : 0;

    const paymentMethods = {};
    orders.forEach(order => {
      const method = order.billingDetails?.paymentMethod;
      if (method) {
        paymentMethods[method] = (paymentMethods[method] || 0) + 1;
      }
    });

    let topPaymentMethod = 'N/A';
    let topPaymentPercentage = 0;
    let maxPaymentCount = 0;

    for (const [method, count] of Object.entries(paymentMethods)) {
      if (count > maxPaymentCount) {
        maxPaymentCount = count;
        topPaymentMethod = method.toUpperCase();
        topPaymentPercentage = totalOrders > 0 
          ? ((count / totalOrders) * 100).toFixed(0)
          : 0;
      }
    }

    const periodDuration = dateEnd - dateStart;
    const prevDateEnd = new Date(dateStart - 1);
    const prevDateStart = new Date(prevDateEnd - periodDuration);

    const prevOrders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: prevDateStart, $lte: prevDateEnd }
    });

    const prevTotalOrders = prevOrders.length;
    const prevTotalRevenue = prevOrders.reduce(
      (sum, order) => sum + (order.billingDetails?.total || 0),
      0
    );
    const prevAvgOrderValue = prevTotalOrders > 0 ? prevTotalRevenue / prevTotalOrders : 0;

    const ordersGrowth = prevTotalOrders > 0 
      ? (((totalOrders - prevTotalOrders) / prevTotalOrders) * 100).toFixed(0)
      : 0;

    const revenueGrowth = prevTotalRevenue > 0 
      ? (((totalRevenue - prevTotalRevenue) / prevTotalRevenue) * 100).toFixed(0)
      : 0;

    const avgOrderValueGrowth = prevAvgOrderValue > 0 
      ? (((avgOrderValue - prevAvgOrderValue) / prevAvgOrderValue) * 100).toFixed(0)
      : 0;

    const prevCustomerPhones = {};
    prevOrders.forEach(order => {
      if (order.customerPhone) {
        prevCustomerPhones[order.customerPhone] = (prevCustomerPhones[order.customerPhone] || 0) + 1;
      }
    });

    const prevReturningCustomers = Object.values(prevCustomerPhones).filter(count => count > 1).length;
    const prevTotalUniqueCustomers = Object.keys(prevCustomerPhones).length;
    const prevReturningPercentage = prevTotalUniqueCustomers > 0 
      ? ((prevReturningCustomers / prevTotalUniqueCustomers) * 100)
      : 0;

    const returningCustomersGrowth = prevReturningPercentage > 0 
      ? (((parseFloat(returningCustomerPercentage) - prevReturningPercentage) / prevReturningPercentage) * 100).toFixed(0)
      : 0;

    log.info("getOverviewAnalytics: Success", {
      branchId,
      filterType,
      totalOrders,
      totalRevenue: parseFloat(totalRevenue.toFixed(2)),
      avgOrderValue: parseFloat(avgOrderValue.toFixed(2)),
      peakOrderHours,
      topPaymentMethod,
      returningCustomerPercentage
    });

    return res.status(200).json({
   success: true, 
      filterType,
      dateRange: {
        start: dateStart.toISOString(),
        end: dateEnd.toISOString()
      },
      overview: {
        totalOrders: {
          value: totalOrders,
          growth: `${ordersGrowth >= 0 ? '+' : ''}${ordersGrowth}%`
        },
        totalRevenue: {
          value: parseFloat(totalRevenue.toFixed(2)),
          formatted: `₹${totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
          growth: `${revenueGrowth >= 0 ? '+' : ''}${revenueGrowth}%`
        },
        avgOrderValue: {
          value: parseFloat(avgOrderValue.toFixed(2)),
          formatted: `₹${avgOrderValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
          growth: `${avgOrderValueGrowth >= 0 ? '+' : ''}${avgOrderValueGrowth}%`
        },
        peakOrderHours: {
          value: peakOrderHours,
          orderCount: maxCount
        },
        returningCustomers: {
          value: `${returningCustomerPercentage}%`,
          count: returningCustomers,
          total: totalUniqueCustomers,
          growth: `${returningCustomersGrowth >= 0 ? '+' : ''}${returningCustomersGrowth}%`
        },
        topPaymentMethod: {
          value: topPaymentMethod,
          percentage: `${topPaymentPercentage}%`,
          count: maxPaymentCount
        }
      }
    });

  } catch (err) {
    log.error("getOverviewAnalytics: Failed", {
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({ 
      success: false,
      error: "Server error",
      message: err.message
    });
  }
};




// ========== GET TOP 20 COMBO DEALS ==========
export const getTop20Combos = async (req, res) => {
  try {
    const { branchId, filterType = 'month', startDate, endDate } = req.body;
    
    let dateStart, dateEnd;
    const today = new Date();

    switch(filterType) {
      case 'today':
        dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
        break;

      case 'week':
        const currentDay = today.getDay();
        const diff = currentDay === 0 ? -6 : 1 - currentDay;
        dateStart = new Date(today);
        dateStart.setDate(today.getDate() + diff);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(today);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      case 'month':
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
        break;

      case 'custom':
        if (!startDate || !endDate) {
          log.warn("getTop20Combos: Validation failed");
          return res.status(400).json({
            success: false,
            error: "Start date and end date are required for custom range"
          });
        }
        dateStart = new Date(startDate);
        dateStart.setHours(0, 0, 0, 0);
        dateEnd = new Date(endDate);
        dateEnd.setHours(23, 59, 59, 999);
        break;

      default:
        dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
        dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
    }

    const orders = await Order.find({
      "branch.branchId": branchId,
      date: { $gte: dateStart, $lte: dateEnd }
    });

    const comboOrders = orders.filter(order => order.items.length >= 2);

    const comboMap = {};

    comboOrders.forEach(order => {
      const sortedItems = [...order.items].sort((a, b) => 
        a.productId.localeCompare(b.productId)
      );

      const comboKey = sortedItems.map(item => item.productId).join('|');
      
      if (!comboMap[comboKey]) {
        comboMap[comboKey] = {
          items: sortedItems.map(item => ({
            productId: item.productId,
            productName: item.productName,
            img: item.img || '',
            quantity: item.quantity,
            price: item.price
          })),
          orderCount: 0,
          totalRevenue: 0,
          avgOrderValue: 0
        };
      }

      comboMap[comboKey].orderCount += 1;
      comboMap[comboKey].totalRevenue += order.billingDetails?.total || 0;
    });

    Object.keys(comboMap).forEach(key => {
      const combo = comboMap[key];
      combo.avgOrderValue = combo.orderCount > 0 
        ? combo.totalRevenue / combo.orderCount 
        : 0;
    });

    const sortedCombos = Object.entries(comboMap)
      .map(([key, data]) => ({
        comboId: key,
        ...data
      }))
      .sort((a, b) => b.orderCount - a.orderCount)
      .slice(0, 20);

    sortedCombos.forEach((combo, index) => {
      combo.rank = index + 1;
    });

    const totalComboOrders = comboOrders.length;
    const totalComboRevenue = comboOrders.reduce(
      (sum, order) => sum + (order.billingDetails?.total || 0),
      0
    );

    const avgComboOrderValue = totalComboOrders > 0 
      ? totalComboRevenue / totalComboOrders 
      : 0;

    const comboSizes = {};
    comboOrders.forEach(order => {
      const size = order.items.length;
      comboSizes[size] = (comboSizes[size] || 0) + 1;
    });

    let mostPopularSize = 2;
    let maxSizeCount = 0;
    Object.entries(comboSizes).forEach(([size, count]) => {
      if (count > maxSizeCount) {
        maxSizeCount = count;
        mostPopularSize = parseInt(size);
      }
    });

    log.info("getTop20Combos: Success", {
      branchId,
      filterType,
      totalComboOrders,
      totalComboRevenue: parseFloat(totalComboRevenue.toFixed(2)),
      uniqueCombosCount: Object.keys(comboMap).length
    });

    return res.status(200).json({
      success: true,
      filterType,
      dateRange: {
        start: dateStart.toISOString(),
        end: dateEnd.toISOString()
      },
      statistics: {
        totalOrders: orders.length,
        totalComboOrders,
        comboPercentage: orders.length > 0 
          ? parseFloat(((totalComboOrders / orders.length) * 100).toFixed(2))
          : 0,
        totalComboRevenue: parseFloat(totalComboRevenue.toFixed(2)),
        avgComboOrderValue: parseFloat(avgComboOrderValue.toFixed(2)),
        mostPopularComboSize: mostPopularSize,
        uniqueCombosCount: Object.keys(comboMap).length
      },
      topCombos: sortedCombos.map(combo => ({
        rank: combo.rank,
        comboId: combo.comboId,
        items: combo.items,
        orderCount: combo.orderCount,
        totalRevenue: parseFloat(combo.totalRevenue.toFixed(2)),
        avgOrderValue: parseFloat(combo.avgOrderValue.toFixed(2)),
        revenueShare: totalComboRevenue > 0 
          ? parseFloat(((combo.totalRevenue / totalComboRevenue) * 100).toFixed(2))
          : 0
      }))
    });

  } catch (err) {
    log.error("getTop20Combos: Failed", {
      error: err.message,
      stack: err.stack
    });
    return res.status(500).json({ 
      success: false,
      error: "Server error",
      message: err.message
    });
  }
};


// import Order from "../models/mod-orders.js";
// import pool from "../data-source.js";
// import { log } from "../utility/winston-log-anylatics.js";


// export const getTodayStatsByCustomer = async (req, res) => {
//   try {
//     const customerId = req.admin.customer_id;
//     const { branchId } = req.body;

//     const today = new Date();
//     const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//     const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);

//     const todayOrders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: startOfToday, $lte: endOfToday }
//     });

//     const totalOrders = todayOrders.length;
//     const totalSales = todayOrders.reduce(
//       (sum, order) => sum + (order.billingDetails?.finalAmount || 0),
//       0
//     );

//     const dishCount = {};
//     todayOrders.forEach((order) => {
//       order.items.forEach((item) => {
//         dishCount[item.productName] = (dishCount[item.productName] || 0) + 1;
//       });
//     });

//     const topDishes = Object.entries(dishCount)
//       .sort((a, b) => b[1] - a[1])
//       .slice(0, 3)
//       .map(([name]) => name);

//     const last10DaysData = [];
//     for (let i = 9; i >= 0; i--) {
//       const d = new Date();
//       d.setDate(today.getDate() - i);

//       const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
//       const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

//       const orders = await Order.find({
//         "branch.branchId": branchId,
//         date: { $gte: dayStart, $lte: dayEnd }
//       });

//       const yyyy = d.getFullYear();
//       const mm = String(d.getMonth() + 1).padStart(2, "0");
//       const dd = String(d.getDate()).padStart(2, "0");
//       const dateStr = `${yyyy}-${mm}-${dd}`;

//       last10DaysData.push({
//         date: dateStr,
//         orders: orders.length,
//         sales: orders.reduce(
//           (sum, order) => sum + (order.billingDetails?.finalAmount || 0),
//           0
//         ),
//       });
//     }

//     const last7Start = new Date();
//     last7Start.setDate(last7Start.getDate() - 6);
//     last7Start.setHours(0, 0, 0, 0);

//     const last7End = new Date();
//     last7End.setHours(23, 59, 59, 999);

//     const last7DaysOrders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: last7Start, $lte: last7End }
//     });

//     let cashOrders = 0;
//     let onlineOrders = 0;
//     let totalAmount7Days = 0;

//     last7DaysOrders.forEach((order) => {
//       if (order.billingDetails?.paymentMethod === "cash") {
//         cashOrders++;
//       } else if (
//         order.billingDetails?.paymentMethod === "online" ||
//         order.billingDetails?.paymentMethod === "card"
//       ) {
//         onlineOrders++;
//       }
//       totalAmount7Days += order.billingDetails?.finalAmount || 0;
//     });

//     const avgOrderPrice7Days =
//       last7DaysOrders.length > 0
//         ? totalAmount7Days / last7DaysOrders.length
//         : 0;

//     const getWeekStart = (date) => {
//       const d = new Date(date);
//       const day = d.getDay();
//       const diff = (day === 0 ? -6 : 1) - day;
//       d.setDate(d.getDate() + diff);
//       d.setHours(0, 0, 0, 0);
//       return d;
//     };

//     const currentWeekStart = getWeekStart(new Date());
//     const past3Weeks = [];

//     for (let i = 1; i <= 3; i++) {
//       const start = new Date(currentWeekStart);
//       start.setDate(start.getDate() - 7 * i);
//       const end = new Date(start);
//       end.setDate(start.getDate() + 6);
//       end.setHours(23, 59, 59, 999);

//       const weekOrders = await Order.find({
//         "branch.branchId": branchId,
//         date: { $gte: start, $lte: end },
//       });

//       const weekSales = weekOrders.reduce(
//         (sum, order) => sum + (order.billingDetails?.finalAmount || 0),
//         0
//       );

//       past3Weeks.push({
//         week: `${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`,
//         sales: weekSales,
//       });
//     }

//     logger.info("getTodayStatsByCustomer: Success", {
//       userId: customerId,
//       totalOrders,
//       totalSales,
//       topDishes
//     });

//     return res.status(200).json({
//       totalOrders,
//       totalSales,
//       topDishes,
//       last10DaysData,
//       last7Days: {
//         cashOrders,
//         onlineOrders,
//         avgOrderPrice: avgOrderPrice7Days,
//       },
//       past3Weeks,
//     });

//   } catch (err) {
//     logger.error("getTodayStatsByCustomer: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ error: "Server error" });
//   }
// };


// // ========== ORDERS PER CATEGORY (Branch → Category → Product → Variant) ==========
// export const getOrdersPerCategory = async (req, res) => {
//   try {
//     const { branchId, filterType = 'today', startDate, endDate } = req.body;
    
//     let dateStart, dateEnd;
//     const today = new Date();

//     switch(filterType) {
//       case 'today':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//         break;

//       case 'week':
//         const currentDay = today.getDay();
//         const diff = currentDay === 0 ? -6 : 1 - currentDay;
//         dateStart = new Date(today);
//         dateStart.setDate(today.getDate() + diff);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(today);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       case 'month':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//         break;

//       case 'custom':
//         if (!startDate || !endDate) {
//           logger.warn("getOrdersPerCategory: Validation failed");
//           return res.status(400).json({
//             success: false,
//             error: "Start date and end date are required for custom range"
//           });
//         }
//         dateStart = new Date(startDate);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(endDate);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       default:
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//     }

//     const variantCategoryMap = await pool.query(`
//       SELECT 
//         pv.variant_id,
//         c.category_id,
//         c.category_name
//       FROM product_variants pv
//       INNER JOIN products p ON pv.product_id = p.product_id
//       INNER JOIN categories c ON p.category_id = c.category_id
//       WHERE c.branch_id = $1
//     `, [branchId]);

//     const categoryLookup = {};
//     variantCategoryMap.rows.forEach(row => {
//       categoryLookup[row.variant_id] = {
//         categoryId: row.category_id,
//         categoryName: row.category_name
//       };
//     });

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: dateStart, $lte: dateEnd }
//     });

//     const categoryStats = {};
    
//     orders.forEach(order => {
//       order.items.forEach(item => {
//         const categoryInfo = categoryLookup[item.productId];
//         if (!categoryInfo) {
//           logger.warn("getOrdersPerCategory: Resource not found");
//           return;
//         }

//         const { categoryId, categoryName } = categoryInfo;
        
//         if (!categoryStats[categoryId]) {
//           categoryStats[categoryId] = {
//             categoryName,
//             orderCount: 0,
//             revenue: 0,
//             quantitySold: 0
//           };
//         }
        
//         categoryStats[categoryId].orderCount += 1;
//         categoryStats[categoryId].revenue += item.totalPrice;
//         categoryStats[categoryId].quantitySold += item.quantity;
//       });
//     });

//     const totalRevenue = Object.values(categoryStats).reduce((sum, cat) => sum + cat.revenue, 0);
//     const totalOrders = Object.values(categoryStats).reduce((sum, cat) => sum + cat.orderCount, 0);

//     const categoryData = Object.entries(categoryStats).map(([categoryId, stats]) => ({
//       categoryId,
//       categoryName: stats.categoryName,
//       totalOrders: stats.orderCount,
//       revenue: parseFloat(stats.revenue.toFixed(2)),
//       quantitySold: stats.quantitySold,
//       sharePercentage: totalRevenue > 0 ? parseFloat(((stats.revenue / totalRevenue) * 100).toFixed(2)) : 0,
//       performanceScore: parseFloat(((stats.revenue / 1000) * 0.6 + (stats.orderCount / 10) * 0.4).toFixed(2))
//     })).sort((a, b) => b.revenue - a.revenue);

//     categoryData.forEach((item, index) => {
//       item.rank = index + 1;
//     });

//     logger.info("getOrdersPerCategory: Success", {
//       branchId,
//       filterType,
//       totalOrders,
//       totalRevenue: totalRevenue.toFixed(2)
//     });

//     return res.status(200).json({
//       success: true,
//       filterType,
//       dateRange: {
//         start: dateStart.toISOString(),
//         end: dateEnd.toISOString()
//       },
//       totalOrders,
//       totalRevenue: totalRevenue.toFixed(2),
//       categories: categoryData
//     });

//   } catch (err) {
//     logger.error("getOrdersPerCategory: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ 
//       success: false,
//       error: "Server error",
//       message: err.message
//     });
//   }
// };


// // ========== ALL ABOUT PRODUCTS (Branch → Category → Product) ==========
// export const getAllAboutProducts = async (req, res) => {
//   try {
//     const { branchId, filterType = 'today', startDate, endDate } = req.body;
    
//     let dateStart, dateEnd;
//     const today = new Date();

//     switch(filterType) {
//       case 'today':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//         break;

//       case 'week':
//         const currentDay = today.getDay();
//         const diff = currentDay === 0 ? -6 : 1 - currentDay;
//         dateStart = new Date(today);
//         dateStart.setDate(today.getDate() + diff);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(today);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       case 'month':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//         break;

//       case 'custom':
//         if (!startDate || !endDate) {
//           logger.warn("getAllAboutProducts: Validation failed");
//           return res.status(400).json({
//             success: false,
//             error: "Start date and end date are required for custom range"
//           });
//         }
//         dateStart = new Date(startDate);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(endDate);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       default:
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//     }

//     const variantProductMap = await pool.query(`
//       SELECT 
//         pv.variant_id,
//         p.product_id,
//         p.product_name,
//         p.description,
//         p.image,
//         c.category_id,
//         c.category_name
//       FROM product_variants pv
//       INNER JOIN products p ON pv.product_id = p.product_id
//       INNER JOIN categories c ON p.category_id = c.category_id
//       WHERE c.branch_id = $1
//     `, [branchId]);

//     const productLookup = {};
//     variantProductMap.rows.forEach(row => {
//       productLookup[row.variant_id] = {
//         productId: row.product_id,
//         productName: row.product_name,
//         description: row.description,
//         image: row.image,
//         categoryId: row.category_id,
//         categoryName: row.category_name
//       };
//     });

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: dateStart, $lte: dateEnd }
//     });

//     const productStats = {};
    
//     orders.forEach(order => {
//       order.items.forEach(item => {
//         const productInfo = productLookup[item.productId];
//         if (!productInfo) {
//           logger.warn("getAllAboutProducts: Resource not found");
//           return;
//         }

//         const { productId, productName, description, image, categoryId, categoryName } = productInfo;
        
//         if (!productStats[productId]) {
//           productStats[productId] = {
//             productName,
//             description,
//             image,
//             categoryId,
//             categoryName,
//             orderCount: 0,
//             revenue: 0,
//             quantitySold: 0
//           };
//         }
        
//         productStats[productId].orderCount += 1;
//         productStats[productId].revenue += item.totalPrice;
//         productStats[productId].quantitySold += item.quantity;
//       });
//     });

//     const totalRevenue = Object.values(productStats).reduce((sum, prod) => sum + prod.revenue, 0);
//     const totalOrders = Object.values(productStats).reduce((sum, prod) => sum + prod.orderCount, 0);

//     const productData = Object.entries(productStats).map(([productId, stats]) => ({
//       productId,
//       categoryName: stats.productName,
//       productName: stats.productName,
//       description: stats.description,
//       image: stats.image,
//       categoryId: stats.categoryId,
//       actualCategoryName: stats.categoryName,
//       totalOrders: stats.orderCount,
//       revenue: parseFloat(stats.revenue.toFixed(2)),
//       quantitySold: stats.quantitySold,
//       sharePercentage: totalRevenue > 0 ? parseFloat(((stats.revenue / totalRevenue) * 100).toFixed(2)) : 0,
//       performanceScore: parseFloat(((stats.revenue / 1000) * 0.6 + (stats.orderCount / 10) * 0.4).toFixed(2))
//     })).sort((a, b) => b.revenue - a.revenue);

//     productData.forEach((item, index) => {
//       item.rank = index + 1;
//     });

//     logger.info("getAllAboutProducts: Success", {
//       branchId,
//       filterType,
//       totalOrders,
//       totalRevenue: parseFloat(totalRevenue.toFixed(2))
//     });

//     return res.status(200).json({
//       success: true,
//       filterType,
//       dateRange: {
//         start: dateStart.toISOString(),
//         end: dateEnd.toISOString()
//       },
//       totalOrders,
//       totalRevenue: parseFloat(totalRevenue.toFixed(2)),
//       categories: productData
//     });

//   } catch (err) {
//     logger.error("getAllAboutProducts: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ 
//       success: false,
//       error: "Server error",
//       message: err.message
//     });
//   }
// };



// // ========== ALL ABOUT VARIANTS (Branch → Category → Product → Variant) ==========
// export const getAllAboutVariants = async (req, res) => {
//   try {
//     const { branchId, filterType = 'today', startDate, endDate } = req.body;
    
//     let dateStart, dateEnd;
//     const today = new Date();

//     switch(filterType) {
//       case 'today':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//         break;

//       case 'week':
//         const currentDay = today.getDay();
//         const diff = currentDay === 0 ? -6 : 1 - currentDay;
//         dateStart = new Date(today);
//         dateStart.setDate(today.getDate() + diff);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(today);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       case 'month':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//         break;

//       case 'custom':
//         if (!startDate || !endDate) {
//           logger.warn("getAllAboutVariants: Validation failed");
//           return res.status(400).json({
//             success: false,
//             error: "Start date and end date are required for custom range"
//           });
//         }
//         dateStart = new Date(startDate);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(endDate);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       default:
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//     }

//     const variantDetailsMap = await pool.query(`
//       SELECT 
//         pv.variant_id,
//         pv.variant_name,
//         pv.price,
//         p.product_id,
//         p.product_name,
//         p.description,
//         p.image,
//         c.category_id,
//         c.category_name
//       FROM product_variants pv
//       INNER JOIN products p ON pv.product_id = p.product_id
//       INNER JOIN categories c ON p.category_id = c.category_id
//       WHERE c.branch_id = $1
//     `, [branchId]);

//     const variantLookup = {};
//     variantDetailsMap.rows.forEach(row => {
//       variantLookup[row.variant_id] = {
//         variantId: row.variant_id,
//         variantName: row.variant_name,
//         price: parseFloat(row.price),
//         productId: row.product_id,
//         productName: row.product_name,
//         description: row.description,
//         image: row.image,
//         categoryId: row.category_id,
//         categoryName: row.category_name
//       };
//     });

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: dateStart, $lte: dateEnd }
//     });

//     const variantStats = {};
    
//     orders.forEach(order => {
//       order.items.forEach(item => {
//         const variantInfo = variantLookup[item.productId];
//         if (!variantInfo) {
//           logger.warn("getAllAboutVariants: Resource not found");
//           return;
//         }

//         const variantId = item.productId;
        
//         if (!variantStats[variantId]) {
//           variantStats[variantId] = {
//             ...variantInfo,
//             orderCount: 0,
//             revenue: 0,
//             quantitySold: 0
//           };
//         }
        
//         variantStats[variantId].orderCount += 1;
//         variantStats[variantId].revenue += item.totalPrice;
//         variantStats[variantId].quantitySold += item.quantity;
//       });
//     });

//     const totalRevenue = Object.values(variantStats).reduce((sum, variant) => sum + variant.revenue, 0);
//     const totalOrders = Object.values(variantStats).reduce((sum, variant) => sum + variant.orderCount, 0);

//     const variantData = Object.entries(variantStats).map(([variantId, stats]) => ({
//       variantId: stats.variantId,
//       categoryName: `${stats.productName} - ${stats.variantName}`,
//       variantName: stats.variantName,
//       price: stats.price,
//       productId: stats.productId,
//       productName: stats.productName,
//       description: stats.description,
//       image: stats.image,
//       categoryId: stats.categoryId,
//       actualCategoryName: stats.categoryName,
//       totalOrders: stats.orderCount,
//       revenue: parseFloat(stats.revenue.toFixed(2)),
//       quantitySold: stats.quantitySold,
//       sharePercentage: totalRevenue > 0 ? parseFloat(((stats.revenue / totalRevenue) * 100).toFixed(2)) : 0,
//       performanceScore: parseFloat(((stats.revenue / 1000) * 0.6 + (stats.orderCount / 10) * 0.4).toFixed(2))
//     })).sort((a, b) => b.revenue - a.revenue);

//     variantData.forEach((item, index) => {
//       item.rank = index + 1;
//     });

//     logger.info("getAllAboutVariants: Success", {
//       branchId,
//       filterType,
//       totalOrders,
//       totalRevenue: parseFloat(totalRevenue.toFixed(2))
//     });

//    return res.status(200).json({
//       success: true,
//       filterType,
//       dateRange: {
//         start: dateStart.toISOString(),
//         end: dateEnd.toISOString()
//       },
//       totalOrders,
//       totalRevenue: parseFloat(totalRevenue.toFixed(2)),
//       variants: variantData
//     });
//   } catch (err) {
//     logger.error("getAllAboutVariants: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ 
//       success: false,
//       error: "Server error",
//       message: err.message
//     });
//   }
// };

// // ========== OVERVIEW ANALYTICS WITH DATE FILTERS ==========
// export const getOverviewAnalytics = async (req, res) => {
//   try {
//     const { branchId, filterType = 'month', startDate, endDate } = req.body;
    
//     let dateStart, dateEnd;
//     const today = new Date();

//     switch(filterType) {
//       case 'today':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//         break;

//       case 'week':
//         const currentDay = today.getDay();
//         const diff = currentDay === 0 ? -6 : 1 - currentDay;
//         dateStart = new Date(today);
//         dateStart.setDate(today.getDate() + diff);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(today);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       case 'month':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//         break;

//       case 'custom':
//         if (!startDate || !endDate) {
//           logger.warn("getOverviewAnalytics: Validation failed");
//           return res.status(400).json({
//             success: false,
//             error: "Start date and end date are required for custom range"
//           });
//         }
//         dateStart = new Date(startDate);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(endDate);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       default:
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//     }

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: dateStart, $lte: dateEnd }
//     });

//     const totalOrders = orders.length;
//     const totalRevenue = orders.reduce(
//       (sum, order) => sum + (order.billingDetails?.total || 0),
//       0
//     );

//     const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

//     const hourCounts = {};
//     orders.forEach(order => {
//       if (order.time) {
//         const hour = parseInt(order.time.split(':')[0]);
//         hourCounts[hour] = (hourCounts[hour] || 0) + 1;
//       }
//     });

//     let peakHour = null;
//     let maxCount = 0;
//     for (const [hour, count] of Object.entries(hourCounts)) {
//       if (count > maxCount) {
//         maxCount = count;
//         peakHour = parseInt(hour);
//       }
//     }

//     const peakOrderHours = peakHour !== null 
//       ? `${peakHour}:00 - ${(peakHour + 1) % 24}:00` 
//       : 'N/A';

//     const customerPhones = {};
//     orders.forEach(order => {
//       if (order.customerPhone) {
//         customerPhones[order.customerPhone] = (customerPhones[order.customerPhone] || 0) + 1;
//       }
//     });

//     const returningCustomers = Object.values(customerPhones).filter(count => count > 1).length;
//     const totalUniqueCustomers = Object.keys(customerPhones).length;
//     const returningCustomerPercentage = totalUniqueCustomers > 0 
//       ? ((returningCustomers / totalUniqueCustomers) * 100).toFixed(0)
//       : 0;

//     const paymentMethods = {};
//     orders.forEach(order => {
//       const method = order.billingDetails?.paymentMethod;
//       if (method) {
//         paymentMethods[method] = (paymentMethods[method] || 0) + 1;
//       }
//     });

//     let topPaymentMethod = 'N/A';
//     let topPaymentPercentage = 0;
//     let maxPaymentCount = 0;

//     for (const [method, count] of Object.entries(paymentMethods)) {
//       if (count > maxPaymentCount) {
//         maxPaymentCount = count;
//         topPaymentMethod = method.toUpperCase();
//         topPaymentPercentage = totalOrders > 0 
//           ? ((count / totalOrders) * 100).toFixed(0)
//           : 0;
//       }
//     }

//     const periodDuration = dateEnd - dateStart;
//     const prevDateEnd = new Date(dateStart - 1);
//     const prevDateStart = new Date(prevDateEnd - periodDuration);

//     const prevOrders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: prevDateStart, $lte: prevDateEnd }
//     });

//     const prevTotalOrders = prevOrders.length;
//     const prevTotalRevenue = prevOrders.reduce(
//       (sum, order) => sum + (order.billingDetails?.total || 0),
//       0
//     );
//     const prevAvgOrderValue = prevTotalOrders > 0 ? prevTotalRevenue / prevTotalOrders : 0;

//     const ordersGrowth = prevTotalOrders > 0 
//       ? (((totalOrders - prevTotalOrders) / prevTotalOrders) * 100).toFixed(0)
//       : 0;

//     const revenueGrowth = prevTotalRevenue > 0 
//       ? (((totalRevenue - prevTotalRevenue) / prevTotalRevenue) * 100).toFixed(0)
//       : 0;

//     const avgOrderValueGrowth = prevAvgOrderValue > 0 
//       ? (((avgOrderValue - prevAvgOrderValue) / prevAvgOrderValue) * 100).toFixed(0)
//       : 0;

//     const prevCustomerPhones = {};
//     prevOrders.forEach(order => {
//       if (order.customerPhone) {
//         prevCustomerPhones[order.customerPhone] = (prevCustomerPhones[order.customerPhone] || 0) + 1;
//       }
//     });

//     const prevReturningCustomers = Object.values(prevCustomerPhones).filter(count => count > 1).length;
//     const prevTotalUniqueCustomers = Object.keys(prevCustomerPhones).length;
//     const prevReturningPercentage = prevTotalUniqueCustomers > 0 
//       ? ((prevReturningCustomers / prevTotalUniqueCustomers) * 100)
//       : 0;

//     const returningCustomersGrowth = prevReturningPercentage > 0 
//       ? (((parseFloat(returningCustomerPercentage) - prevReturningPercentage) / prevReturningPercentage) * 100).toFixed(0)
//       : 0;

//     logger.info("getOverviewAnalytics: Success", {
//       branchId,
//       filterType,
//       totalOrders,
//       totalRevenue: parseFloat(totalRevenue.toFixed(2)),
//       avgOrderValue: parseFloat(avgOrderValue.toFixed(2)),
//       peakOrderHours,
//       topPaymentMethod,
//       returningCustomerPercentage
//     });

//     return res.status(200).json({
//    success: true, 
//       filterType,
//       dateRange: {
//         start: dateStart.toISOString(),
//         end: dateEnd.toISOString()
//       },
//       overview: {
//         totalOrders: {
//           value: totalOrders,
//           growth: `${ordersGrowth >= 0 ? '+' : ''}${ordersGrowth}%`
//         },
//         totalRevenue: {
//           value: parseFloat(totalRevenue.toFixed(2)),
//           formatted: `₹${totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
//           growth: `${revenueGrowth >= 0 ? '+' : ''}${revenueGrowth}%`
//         },
//         avgOrderValue: {
//           value: parseFloat(avgOrderValue.toFixed(2)),
//           formatted: `₹${avgOrderValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
//           growth: `${avgOrderValueGrowth >= 0 ? '+' : ''}${avgOrderValueGrowth}%`
//         },
//         peakOrderHours: {
//           value: peakOrderHours,
//           orderCount: maxCount
//         },
//         returningCustomers: {
//           value: `${returningCustomerPercentage}%`,
//           count: returningCustomers,
//           total: totalUniqueCustomers,
//           growth: `${returningCustomersGrowth >= 0 ? '+' : ''}${returningCustomersGrowth}%`
//         },
//         topPaymentMethod: {
//           value: topPaymentMethod,
//           percentage: `${topPaymentPercentage}%`,
//           count: maxPaymentCount
//         }
//       }
//     });

//   } catch (err) {
//     logger.error("getOverviewAnalytics: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ 
//       success: false,
//       error: "Server error",
//       message: err.message
//     });
//   }
// };




// // ========== GET TOP 20 COMBO DEALS ==========
// export const getTop20Combos = async (req, res) => {
//   try {
//     const { branchId, filterType = 'month', startDate, endDate } = req.body;
    
//     let dateStart, dateEnd;
//     const today = new Date();

//     switch(filterType) {
//       case 'today':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
//         break;

//       case 'week':
//         const currentDay = today.getDay();
//         const diff = currentDay === 0 ? -6 : 1 - currentDay;
//         dateStart = new Date(today);
//         dateStart.setDate(today.getDate() + diff);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(today);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       case 'month':
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//         break;

//       case 'custom':
//         if (!startDate || !endDate) {
//           logger.warn("getTop20Combos: Validation failed");
//           return res.status(400).json({
//             success: false,
//             error: "Start date and end date are required for custom range"
//           });
//         }
//         dateStart = new Date(startDate);
//         dateStart.setHours(0, 0, 0, 0);
//         dateEnd = new Date(endDate);
//         dateEnd.setHours(23, 59, 59, 999);
//         break;

//       default:
//         dateStart = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0);
//         dateEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
//     }

//     const orders = await Order.find({
//       "branch.branchId": branchId,
//       date: { $gte: dateStart, $lte: dateEnd }
//     });

//     const comboOrders = orders.filter(order => order.items.length >= 2);

//     const comboMap = {};

//     comboOrders.forEach(order => {
//       const sortedItems = [...order.items].sort((a, b) => 
//         a.productId.localeCompare(b.productId)
//       );

//       const comboKey = sortedItems.map(item => item.productId).join('|');
      
//       if (!comboMap[comboKey]) {
//         comboMap[comboKey] = {
//           items: sortedItems.map(item => ({
//             productId: item.productId,
//             productName: item.productName,
//             img: item.img || '',
//             quantity: item.quantity,
//             price: item.price
//           })),
//           orderCount: 0,
//           totalRevenue: 0,
//           avgOrderValue: 0
//         };
//       }

//       comboMap[comboKey].orderCount += 1;
//       comboMap[comboKey].totalRevenue += order.billingDetails?.total || 0;
//     });

//     Object.keys(comboMap).forEach(key => {
//       const combo = comboMap[key];
//       combo.avgOrderValue = combo.orderCount > 0 
//         ? combo.totalRevenue / combo.orderCount 
//         : 0;
//     });

//     const sortedCombos = Object.entries(comboMap)
//       .map(([key, data]) => ({
//         comboId: key,
//         ...data
//       }))
//       .sort((a, b) => b.orderCount - a.orderCount)
//       .slice(0, 20);

//     sortedCombos.forEach((combo, index) => {
//       combo.rank = index + 1;
//     });

//     const totalComboOrders = comboOrders.length;
//     const totalComboRevenue = comboOrders.reduce(
//       (sum, order) => sum + (order.billingDetails?.total || 0),
//       0
//     );

//     const avgComboOrderValue = totalComboOrders > 0 
//       ? totalComboRevenue / totalComboOrders 
//       : 0;

//     const comboSizes = {};
//     comboOrders.forEach(order => {
//       const size = order.items.length;
//       comboSizes[size] = (comboSizes[size] || 0) + 1;
//     });

//     let mostPopularSize = 2;
//     let maxSizeCount = 0;
//     Object.entries(comboSizes).forEach(([size, count]) => {
//       if (count > maxSizeCount) {
//         maxSizeCount = count;
//         mostPopularSize = parseInt(size);
//       }
//     });

//     logger.info("getTop20Combos: Success", {
//       branchId,
//       filterType,
//       totalComboOrders,
//       totalComboRevenue: parseFloat(totalComboRevenue.toFixed(2)),
//       uniqueCombosCount: Object.keys(comboMap).length
//     });

//     return res.status(200).json({
//       success: true,
//       filterType,
//       dateRange: {
//         start: dateStart.toISOString(),
//         end: dateEnd.toISOString()
//       },
//       statistics: {
//         totalOrders: orders.length,
//         totalComboOrders,
//         comboPercentage: orders.length > 0 
//           ? parseFloat(((totalComboOrders / orders.length) * 100).toFixed(2))
//           : 0,
//         totalComboRevenue: parseFloat(totalComboRevenue.toFixed(2)),
//         avgComboOrderValue: parseFloat(avgComboOrderValue.toFixed(2)),
//         mostPopularComboSize: mostPopularSize,
//         uniqueCombosCount: Object.keys(comboMap).length
//       },
//       topCombos: sortedCombos.map(combo => ({
//         rank: combo.rank,
//         comboId: combo.comboId,
//         items: combo.items,
//         orderCount: combo.orderCount,
//         totalRevenue: parseFloat(combo.totalRevenue.toFixed(2)),
//         avgOrderValue: parseFloat(combo.avgOrderValue.toFixed(2)),
//         revenueShare: totalComboRevenue > 0 
//           ? parseFloat(((combo.totalRevenue / totalComboRevenue) * 100).toFixed(2))
//           : 0
//       }))
//     });

//   } catch (err) {
//     logger.error("getTop20Combos: Failed", {
//       error: err.message,
//       stack: err.stack
//     });
//     return res.status(500).json({ 
//       success: false,
//       error: "Server error",
//       message: err.message
//     });
//   }
// };
