// con-get-cash-order-status.js
import Order from "../models/mod-orders.js";
import pool from "../data-source.js";
export const getCashOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    
    const order = await Order.findOne({ orderId });
    
    if (!order) {
      return res.json({
        orderAccepted: false,
        shouldRetry: true
      });
    }
    
    return res.json({
      orderAccepted: true,
      orderId: order.orderId,
    
      amount: order.billingDetails.total,
    
  paymentMethod: order.billingDetails.paymentMethod,
      createdAt: order.createdAt
    });
  } catch (err) {
    res.status(500).json({ 
      orderAccepted: false,
      hasError: true,
      message: "Server error"
    });
  }
};

export const getGuestOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findOne(
      { orderId },
      {
        orderId: 1,
        invoiceNo: 1,
        "billingDetails.total": 1,
        "billingDetails.paymentMethod": 1,
        "branch.branchId": 1,
      }
    ).lean();

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // billing_pdf_holder se billUrl nikalo
    let billUrl = null;
    try {
      const pdfResult = await pool.query(
        `SELECT id FROM billing_pdf_holder WHERE order_id = $1 AND branch_id = $2`,
        [orderId, order.branch.branchId]
      );
      if (pdfResult.rows.length > 0) {
        billUrl = `https://api.swiftgo.in/api/v1/order/download-bill/${pdfResult.rows[0].id}`;
      }
    } catch (pdfErr) {
      // billUrl null rahega, order data phir bhi return hoga
    }

    return res.status(200).json({
      success: true,
      data: {
        orderId: order.orderId,
        invoiceNo: order.invoiceNo,
        total: order.billingDetails.total,
        paymentMethod: order.billingDetails.paymentMethod,
        billUrl,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Server error", error: err.message });
  }
};