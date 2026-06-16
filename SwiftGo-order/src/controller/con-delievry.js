import crypto from "crypto";
import Order from "../models/mod-orders.js";
import pool from "../data-source.js";
function decryptField(value) {
  if (!value) return null;
  try {
    const algorithm = "aes-256-cbc";
    const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, "hex");
    const iv  = Buffer.from(process.env.PHONE_ENCRYPTION_IV, "hex");
    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    let decrypted = decipher.update(value, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch {
    return null;
  }
}
function encryptField(value) {
  if (!value) return null;
  try {
    const algorithm = "aes-256-cbc";
    const key = Buffer.from(process.env.PHONE_ENCRYPTION_KEY, "hex");
    const iv  = Buffer.from(process.env.PHONE_ENCRYPTION_IV, "hex");
    const cipher = crypto.createCipheriv(algorithm, key, iv);
    let encrypted = cipher.update(value, "utf8", "hex");
    encrypted += cipher.final("hex");
    return encrypted;
  } catch {
    return null;
  }
}

export const getDeliveryOrders = async (req, res) => {
  try {
    const { branchId } = req.params;

    const orders = await Order.find({
      "branch.branchId": branchId,
      orderServeType: "delivery",
      "billingDetails.paymentMethod": "pending",
      "billingDetails.paymentStatus": "pending",
      orderStatus: { $ne: "cancelled" },
    })
      .select(
        "orderId serveNo customerPhone deliveryDetails billingDetails.total billingDetails.paymentMethod items.productName items.quantity"
      )
      .lean()
      .sort({ createdAt: -1 });

    // ✅ decrypt
    orders.forEach(order => {
      if (order.customerPhone) {
        order.customerPhone = decryptField(order.customerPhone);
      }

      if (order.deliveryDetails) {
        order.deliveryDetails.customerName =
          decryptField(order.deliveryDetails.customerName);

        order.deliveryDetails.deliveryAddress =
          decryptField(order.deliveryDetails.deliveryAddress);

        order.deliveryDetails.landmark =
          decryptField(order.deliveryDetails.landmark);
      }
    });

    return res.status(200).json({ success: true, orders });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};


export const getDeliveryCollectInfo = async (req, res) => {
  try {
    const { branchId, orderId } = req.body;

    console.log("➡️ Incoming:", { branchId, orderId });

    const order = await Order.findOne(
      { orderId, "branch.branchId": branchId },
      { "billingDetails.total": 1, customerPhone: 1 }
    ).lean();

    console.log("📦 Order:", order);

    if (!order) {
      console.log("❌ Order not found");
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const orderTotal = order.billingDetails?.total || 0;
    console.log("💰 Order Total:", orderTotal);

    const phone = decryptField(order.customerPhone);
    console.log("📞 Decrypted Phone:", phone);

    let outstanding = 0;

    if (phone) {
      const encryptedPhone = encryptField(phone);
      console.log("🔐 Encrypted Phone:", encryptedPhone);

      const result = await pool.query(
        `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
         FROM outstanding_records
         WHERE branch_id = $1 AND customer_phone = $2`,
        [branchId, encryptedPhone]
      );

      console.log("🧾 DB Result:", result.rows);

      outstanding = parseFloat(result.rows[0]?.total_outstanding) || 0;
    } else {
      console.log("⚠️ Phone null after decrypt");
    }

    console.log("✅ Final Outstanding:", outstanding);

    return res.status(200).json({
      success: true,
      orderTotal,
      outstanding,
    });

  } catch (err) {
    console.log("🔥 ERROR:", err); // 👈 main debug
    return res.status(500).json({
      success: false,
      message: err.message,
      errorStack: err.stack // 👈 optional deep debug
    });
  }
};


export const completeDeliveryPayment = async (req, res) => {
  try {
    const { branchId, orderId, paymentMode, amountPaid, deliveryCharges } = req.body;

    if (!branchId || !orderId || !paymentMode || amountPaid === undefined) {
      return res.status(400).json({ success: false, message: "Missing required fields" });
    }

    // 1. Order fetch
    const order = await Order.findOne({ orderId, "branch.branchId": branchId }).lean();
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    const orderTotal = order.billingDetails.total;
    const delivery = Number(deliveryCharges || 0);
    const paid = Number(amountPaid);
    const orderPlusDelivery = Number((orderTotal + delivery).toFixed(2));

    // 2. Phone se outstanding fetch
    const phone = decryptField(order.customerPhone);
    let outstanding = 0;
    let encryptedPhone = null;

    if (phone) {
      encryptedPhone = encryptField(phone);
      const result = await pool.query(
        `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
         FROM outstanding_records
         WHERE branch_id = $1 AND customer_phone = $2`,
        [branchId, encryptedPhone]
      );
      outstanding = parseFloat(result.rows[0].total_outstanding) || 0;
    }

    const grandTotal = Number((orderPlusDelivery + outstanding).toFixed(2));

    // 3. Validation
    if (paid > grandTotal) {
      return res.status(400).json({ success: false, message: "Amount paid cannot exceed grand total" });
    }

    // 4. Outstanding logic
    if (phone && encryptedPhone) {
      if (paid < orderPlusDelivery) {
        // Case 4: current bill bhi poora nahi diya
        // purana udhar SAME, naya bacha hua insert
        const newOutstanding = Number((orderPlusDelivery - paid).toFixed(2));
        await pool.query(
          `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
          [uuidv4(), orderId, branchId, encryptedPhone, newOutstanding]
        );
      } else if (paid > orderPlusDelivery) {
        // Case 2: bill poora + kuch extra — purana udhar kam karo
        const extra = Number((paid - orderPlusDelivery).toFixed(2));
        const newOutstanding = Number((outstanding - extra).toFixed(2));

        if (newOutstanding <= 0) {
          // purana udhar pura khatam
          await pool.query(
            `DELETE FROM outstanding_records WHERE branch_id = $1 AND customer_phone = $2`,
            [branchId, encryptedPhone]
          );
        } else {
          // purana udhar partially reduce — delete old, insert new
          await pool.query(
            `DELETE FROM outstanding_records WHERE branch_id = $1 AND customer_phone = $2`,
            [branchId, encryptedPhone]
          );
          await pool.query(
            `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
            [uuidv4(), orderId, branchId, encryptedPhone, newOutstanding]
          );
        }
      }
      // Case 1 & 3: paid === orderPlusDelivery — purana udhar SAME, kuch nahi karo
    }

    // 5. Order update
    await Order.updateOne(
      { orderId, "branch.branchId": branchId },
      {
        $set: {
          "billingDetails.total": orderPlusDelivery,
          "billingDetails.deliveryCharge": delivery,
          "billingDetails.amountPaid": paid,
          "billingDetails.paymentMethod": paymentMode,
          "billingDetails.paymentStatus": "paid",
        },
      }
    );

    return res.status(200).json({ success: true, message: "Payment completed" });

  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};



// export const completeDeliveryPayment = async (req, res) => {
//   try {
//     const { branchId, orderId, paymentMode, amountPaid, deliveryCharges } = req.body;

//     if (!branchId || !orderId || !paymentMode || amountPaid === undefined) {
//       return res.status(400).json({ success: false, message: "Missing required fields" });
//     }

//     // 1. Order fetch
//     const order = await Order.findOne({ orderId, "branch.branchId": branchId }).lean();
//     if (!order) return res.status(404).json({ success: false, message: "Order not found" });

//     const orderTotal = order.billingDetails.total;
//     const delivery = Number(deliveryCharges || 0);
//     const paid = Number(amountPaid);
//     const orderPlusDelivery = Number((orderTotal + delivery).toFixed(2));

//     // 2. Phone se outstanding fetch
//     const phone = decryptField(order.customerPhone);
//     let outstanding = 0;
//     let encryptedPhone = null;

//     if (phone) {
//       encryptedPhone = encryptField(phone);
//       const result = await pool.query(
//         `SELECT COALESCE(SUM(outstanding_amount), 0) as total_outstanding
//          FROM outstanding_records
//          WHERE branch_id = $1 AND customer_phone = $2`,
//         [branchId, encryptedPhone]
//       );
//       outstanding = parseFloat(result.rows[0].total_outstanding) || 0;
//     }

//     const grandTotal = Number((orderPlusDelivery + outstanding).toFixed(2));

//     // 3. Validation
//     if (paid > grandTotal) {
//       return res.status(400).json({ success: false, message: "Amount paid cannot exceed total" });
//     }

//     // 4. Outstanding logic
//     if (phone && encryptedPhone) {
//       if (paid >= grandTotal) {
//         // Full paid — delete all outstanding records
//         await pool.query(
//           `DELETE FROM outstanding_records WHERE branch_id = $1 AND customer_phone = $2`,
//           [branchId, encryptedPhone]
//         );
//       } else if (paid < orderPlusDelivery) {
//         // Order bhi poora nahi diya — naya outstanding insert
//         const newOutstanding = Number((orderPlusDelivery - paid).toFixed(2));
//         await pool.query(
//           `INSERT INTO outstanding_records (id, order_id, branch_id, customer_phone, outstanding_amount, created_at, updated_at)
//            VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
//           [uuidv4(), orderId, branchId, encryptedPhone, newOutstanding]
//         );
//       }
//       // agar paid >= orderPlusDelivery but < grandTotal — purana outstanding touch mat karo
//     }

//     // 5. Order update
//     await Order.updateOne(
//       { orderId, "branch.branchId": branchId },
//       {
//         $set: {
//           "billingDetails.total": orderPlusDelivery,
//           "billingDetails.deliveryCharge": delivery,
//           "billingDetails.amountPaid": paid,
//           "billingDetails.paymentMethod": paymentMode,
//           "billingDetails.paymentStatus": "paid",
//         },
//       }
//     );

//     return res.status(200).json({ success: true, message: "Payment completed" });

//   } catch (err) {
//     return res.status(500).json({ success: false, message: err.message });
//   }
// };


// export const deliveryCharge = async (req, res) => {
//   const { lat, lng, qrCode } = req.body;

//   try {
//     const qrResult = await pool.query(
//       `SELECT branch_id FROM qr_codes WHERE qr_code = $1`,
//       [qrCode]
//     );

//     if (!qrResult.rows.length) {
//       return res.status(404).json({ success: false, message: "Invalid QR Code" });
//     }

//     const { branch_id } = qrResult.rows[0];

//     const branchResult = await pool.query(
//       `SELECT latitude, longitude, delivery_charge_1, delivery_charge_2, delivery_charge_3 
//        FROM branches WHERE branch_id = $1`,
//       [branch_id]
//     );

//     if (!branchResult.rows.length) {
//       return res.status(404).json({ success: false, message: "Branch not found" });
//     }

//     const { latitude, longitude, delivery_charge_1, delivery_charge_2, delivery_charge_3 } = branchResult.rows[0];

//     if (!latitude || !longitude) {
//       return res.status(200).json({ available: false, message: "Delivery not available" });
//     }

//     // Haversine
//     const R = 6371000;
//     const dLat = (lat - latitude) * Math.PI / 180;
//     const dLon = (lng - longitude) * Math.PI / 180;
//     const a =
//       Math.sin(dLat / 2) ** 2 +
//       Math.cos(latitude * Math.PI / 180) *
//       Math.cos(lat * Math.PI / 180) *
//       Math.sin(dLon / 2) ** 2;
//     const distance = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

//     let charge = null;
//     if (distance <= 500)       charge = delivery_charge_1;
//     else if (distance <= 1000) charge = delivery_charge_2;
//     else if (distance <= 1500) charge = delivery_charge_3;

//     if (charge === null || charge === undefined) {
//       return res.status(200).json({ available: false, message: "Delivery not available in your area" });
//     }

//     return res.status(200).json({ available: true, charge, distance: Math.round(distance) });

//   } catch (err) {
//     console.error(err);
//     return res.status(500).json({ success: false, message: "Server error" });
//   }
// };


export const deliveryCharge = async (req, res) => {
  const startTime = Date.now();
  const { lat, lng, qrCode } = req.body;

  console.log("📥 Request aayi:", { lat, lng, qrCode });

  try {
    // =========================
    // QR CODE FETCH
    // =========================
    const qrResult = await pool.query(
      `SELECT branch_id FROM qr_codes WHERE qr_code = $1`,
      [qrCode]
    );

    console.log("🔍 QR Query Result:", qrResult.rows);

    if (!qrResult.rows.length) {
      console.log("❌ Invalid QR Code");
      return res.status(404).json({ success: false, message: "Invalid QR Code" });
    }

    const { branch_id } = qrResult.rows[0];
    console.log("🏢 Branch ID mila:", branch_id);

    // =========================
    // BRANCH FETCH
    // =========================
    const branchResult = await pool.query(
      `SELECT latitude, longitude, delivery_charge_1, delivery_charge_2, delivery_charge_3 
       FROM branches WHERE branch_id = $1`,
      [branch_id]
    );

    console.log("📍 Branch Data:", branchResult.rows);

    if (!branchResult.rows.length) {
      console.log("❌ Branch not found");
      return res.status(404).json({ success: false, message: "Branch not found" });
    }

    const {
      latitude,
      longitude,
      delivery_charge_1,
      delivery_charge_2,
      delivery_charge_3
    } = branchResult.rows[0];

    console.log("📌 Raw Coordinates:", { latitude, longitude });

    if (!latitude || !longitude) {
      console.log("❌ Branch coordinates missing");
      return res.status(200).json({ available: false, message: "Delivery not available" });
    }

    // =========================
    // DISTANCE CALCULATION
    // =========================
    const R = 6371000;

    const dLat = (lat - latitude) * Math.PI / 180;
    const dLon = (lng - longitude) * Math.PI / 180;

    console.log("📐 dLat, dLon:", { dLat, dLon });

    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(latitude * Math.PI / 180) *
      Math.cos(lat * Math.PI / 180) *
      Math.sin(dLon / 2) ** 2;

    console.log("🧮 Haversine 'a':", a);

    const distance = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    console.log("📏 Distance (meters):", distance);

    // =========================
    // CHARGE LOGIC
    // =========================
    let charge = null;

    if (distance <= 500) {
      charge = delivery_charge_1;
      console.log("💰 Charge Tier: 0-500m →", charge);
    } else if (distance <= 1000) {
      charge = delivery_charge_2;
      console.log("💰 Charge Tier: 500-1000m →", charge);
    } else if (distance <= 1500) {
      charge = delivery_charge_3;
      console.log("💰 Charge Tier: 1000-1500m →", charge);
    } else {
      console.log("🚫 Distance out of range (>1500m)");
    }

    if (charge === null || charge === undefined) {
      console.log("❌ No charge applicable → Delivery unavailable");
      return res.status(200).json({
        available: false,
        message: "Delivery not available in your area"
      });
    }

    const finalDistance = Math.round(distance);

    console.log("✅ Final Response:", {
      available: true,
      charge,
      distance: finalDistance
    });

    console.log("⏱️ Total Time:", Date.now() - startTime, "ms");

    return res.status(200).json({
      available: true,
      charge,
      distance: finalDistance
    });

  } catch (err) {
    console.error("🔥 ERROR:", err);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};
