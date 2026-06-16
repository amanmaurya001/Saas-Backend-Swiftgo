import mongoose from "mongoose";

const orderSchema = new mongoose.Schema(
  {
    branch: {
      branchId: { type: String, required: true },
      branchName: { type: String, required: true },
      address: { type: String, default: "" },
      gstNumber: { type: String, default: null },
      fssaiLicenseNo: { type: String, default: null }
    },

    orderId: { type: String, required: true, unique: true },
    invoiceNo: { type: String, required: true, unique: true },
    qrCode: { type: String, default: null },
    queueNo: { type: Number, required: true },

    date: { type: Date, required: true },
    time: { type: String, required: true },

    orderStatus: {
      type: String,
      enum: ["pending", "done", "cancelled"],
      default: "pending"
    },

    orderServeType: {
      type: String,
      enum: ["table", "pickup", "walkin"],
      required: true
    },

    serveNo: { type: String, required: true },

    orderNotificationMethod: {
      type: String,
      enum: ["whatsapp", "paper"],
      default: "paper",
    },

    customerPhone: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: function (v) {
          if (!v) return true;
          return /^\d{10}$/.test(v);
        },
        message: "Phone number must be exactly 10 digits",
      },
    },

    billingDetails: {
      subtotal: { type: Number, required: true },
      foodTax: { type: Number, default: 0 },
      foodTaxRate: { type: Number, default: 5 },
      
      platformFee: { type: Number, default: 0 },
      convenienceFee: { type: Number, default: 0 },
      convenienceFeeRate: { type: Number, default: 1.5 },
      
      serviceChargeTax: { type: Number, default: 0 },
      serviceChargeTaxRate: { type: Number, default: 0 },
      
      discount: { type: Number, default: 0 },
      roundOff: { type: Number, default: 0 },
      
      total: { type: Number, required: true },

      paymentMethod: {
        type: String,
        enum: ["cash", "card", "online"],
        required: true
      },

      paymentStatus: {
        type: String,
        enum: ["paid", "pending", "refunded"],
        default: "paid"
      },

      transactionId: { type: String, default: null }
    },

    items: [
      {
        productId: { type: String, required: true },
        productName: { type: String, required: true },
        img: { type: String, default: "" },
        quantity: { type: Number, required: true },
        price: { type: Number, required: true },
        totalPrice: { type: Number, required: true },
        customerNote: { type: String, default: "" },

        status: {
          type: String,
          enum: ["pending", "completed"],
          default: "pending"
        }
      }
    ],

    itemsTotalCount: { type: Number, required: true },
    itemsCompletedCount: { type: Number, default: 0 },

    statusHistory: [
      {
        status: { type: String, required: true },
        timestamp: { type: Date, required: true }
      }
    ],

    createdBy: {
      id: { type: String, required: true },
      role: {
        type: String,
        enum: ["staff", "manager", "admin", "kitchen", "guest"],
        required: true
      },
      name: { type: String, default: null }
    }
  },
  { timestamps: true }
);

export default mongoose.model("Order", orderSchema, "orders");
