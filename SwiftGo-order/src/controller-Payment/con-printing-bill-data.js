// controllers/con-printing-data.js

import Order from "../models/mod-orders.js";
// import { logger } from "../utility/winston-log-order.js";

export const getPrintingData = async (req, res) => {
  try {
    const { orderId } = req.body;

    // 🔍 basic validation
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "orderId is required"
      });
    }

    // 📦 find order
    const newOrder = await Order.findOne({ orderId }).lean();

    if (!newOrder) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    // 🧾 printing data (EXACT STRUCTURE)
    const printingData = {
      branch: {
        branchId: newOrder.branch.branchId,
        branchName: newOrder.branch.branchName,
        address: newOrder.branch.address,
        gstNumber: newOrder.branch.gstNumber,
        fssaiLicenseNo: newOrder.branch.fssaiLicenseNo
      },

      orderId: newOrder.orderId,
      invoiceNo: newOrder.invoiceNo,
      qrCode: newOrder.qrCode,

      date: newOrder.date,
      time: newOrder.time,
      serveNo: newOrder.serveNo,

      billingDetails: {
        subtotal: newOrder.billingDetails.subtotal,
        foodTax: newOrder.billingDetails.foodTax,
        foodTaxRate: newOrder.billingDetails.foodTaxRate,

        platformFee: newOrder.billingDetails.platformFee,
        convenienceFee: newOrder.billingDetails.convenienceFee,
        convenienceFeeRate: newOrder.billingDetails.convenienceFeeRate,

        serviceChargeTax: newOrder.billingDetails.serviceChargeTax,
        serviceChargeTaxRate: newOrder.billingDetails.serviceChargeTaxRate,

        total: newOrder.billingDetails.total
      },

      items: newOrder.items.map(item => ({
        productName: item.productName,
        quantity: item.quantity,
        price: item.price,
        totalPrice: item.totalPrice
      }))
    };

    // ✅ FIX: Return printingData directly, not nested
    return res.json(printingData);

  } catch (err) {
    console.error("PRINTING_DATA_FAILED:", err.message);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch printing data"
    });
  }
};
