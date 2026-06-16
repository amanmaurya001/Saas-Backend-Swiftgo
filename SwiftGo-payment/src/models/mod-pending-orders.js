import mongoose from "mongoose";

const pendingOrderSchema = new mongoose.Schema(
  {
    branch: {
      branchId: { type: String, required: true },
      branchName: { type: String, required: true },
      address: { type: String, default: "" },
      gstNumber: { type: String, default: null },
      fssaiLicenseNo: { type: String, default: null }
    },

    orderId: { type: String, required: true, unique: true },
    tokenNo: { type: String, default: null },

    date: { type: Date, required: true },
    time: { type: String, required: true },

    orderStatus: {
      type: String,
      enum: ["pending", "payment_pending", "done", "cancelled"],
      default: "payment_pending"
    },

    tableNo: { type: String, default: null },

    orderServeType: {
      type: String,
      enum: ["table", "takeaway", "dinein", "delivery"], // NEW: "delivery" added
      required: true
    },

    orderNotificationMethod: {
      type: String,
      enum: ["whatsapp", "paper"],
      default: "paper"
    },

    customerPhone: {
      type: String,
      trim: true,
      default: null,
    },

    // NEW
    deliveryDetails: {
      customerName: { type: String, default: null },
      deliveryAddress: { type: String, default: null },
      landmark: { type: String, default: null }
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

      // NEW
      deliveryCharge: { type: Number, default: 0 },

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
        default: "pending"
      },

      transactionId: { type: String, default: null },

      idempotencyKey: {
        type: String,
        default: null,
        index: true
      }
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
      role: {
        type: String,
        enum: ["staff", "manager", "admin", "kitchen", "guest"],
        required: true
      },
      name: { type: String, default: null }
    },

    userInfo: {
      userId: { type: String, required: true },
      userType: { type: String, enum: ["admin", "employee", "guest"], required: true }
    },

    rawPaymentResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    }
  },
  { timestamps: true }
);

pendingOrderSchema.index({ "billingDetails.idempotencyKey": 1 });

export default mongoose.model("PendingOrder", pendingOrderSchema, "pending_orders");
// import mongoose from "mongoose";

// const pendingOrderSchema = new mongoose.Schema(
//   {
//     branch: {
//       branchId: { type: String, required: true },
//       branchName: { type: String, required: true },
//       address: { type: String, default: "" },
//       gstNumber: { type: String, default: null },
//       fssaiLicenseNo: { type: String, default: null }
//     },

//     orderId: { type: String, required: true, unique: true },
//     tokenNo: { type: String, default: null },

//     date: { type: Date, required: true },
//     time: { type: String, required: true },

//     orderStatus: {
//       type: String,
//       enum: ["pending", "payment_pending", "done", "cancelled"],
//       default: "payment_pending"
//     },

//     tableNo: { type: String, default: null },

//     orderServeType: {
//       type: String,
//       enum: ["table", "takeaway", "dinein", "delivery"], // NEW: "delivery" added
//       required: true
//     },

//     orderNotificationMethod: {
//       type: String,
//       enum: ["whatsapp", "paper"],
//       default: "paper"
//     },

//     customerPhone: {
//       type: String,
//       trim: true,
//       default: null,
//     },

//     // NEW
//     deliveryDetails: {
//       customerName: { type: String, default: null },
//       deliveryAddress: { type: String, default: null },
//       landmark: { type: String, default: null }
//     },

//     billingDetails: {
//       subtotal: { type: Number, required: true },
//       foodTax: { type: Number, default: 0 },
//       foodTaxRate: { type: Number, default: 5 },

//       platformFee: { type: Number, default: 0 },
//       convenienceFee: { type: Number, default: 0 },
//       convenienceFeeRate: { type: Number, default: 1.5 },

//       serviceChargeTax: { type: Number, default: 0 },
//       serviceChargeTaxRate: { type: Number, default: 0 },

//       // NEW
//       deliveryCharge: { type: Number, default: 0 },

//       discount: { type: Number, default: 0 },
//       roundOff: { type: Number, default: 0 },

//       total: { type: Number, required: true },

//       paymentMethod: {
//         type: String,
//         enum: ["cash", "card", "online"],
//         required: true
//       },

//       paymentStatus: {
//         type: String,
//         enum: ["paid", "pending", "refunded"],
//         default: "pending"
//       },

//       transactionId: { type: String, default: null },

//       idempotencyKey: {
//         type: String,
//         default: null,
//         index: true
//       }
//     },

//     items: [
//       {
//         productId: { type: String, required: true },
//         productName: { type: String, required: true },
//         img: { type: String, default: "" },
//         quantity: { type: Number, required: true },
//         price: { type: Number, required: true },
//         totalPrice: { type: Number, required: true },
//         customerNote: { type: String, default: "" },
//         status: {
//           type: String,
//           enum: ["pending", "completed"],
//           default: "pending"
//         }
//       }
//     ],

//     itemsTotalCount: { type: Number, required: true },
//     itemsCompletedCount: { type: Number, default: 0 },

//     statusHistory: [
//       {
//         status: { type: String, required: true },
//         timestamp: { type: Date, required: true }
//       }
//     ],

//     createdBy: {
//       role: {
//         type: String,
//         enum: ["staff", "manager", "admin", "kitchen", "guest"],
//         required: true
//       },
//       name: { type: String, default: null }
//     },

//     userInfo: {
//       userId: { type: String, required: true },
//       userType: { type: String, enum: ["admin", "employee", "guest"], required: true }
//     },

//     rawPaymentResponse: {
//       type: mongoose.Schema.Types.Mixed,
//       default: null
//     }
//   },
//   { timestamps: true }
// );

// pendingOrderSchema.index({ "billingDetails.idempotencyKey": 1 });

// export default mongoose.model("PendingOrder", pendingOrderSchema, "pending_orders");

































// import mongoose from "mongoose";

// const pendingOrderSchema = new mongoose.Schema(
//   {
//     branch: {
//       branchId: { type: String, required: true },
//       branchName: { type: String, required: true },
//       address: { type: String, default: "" },
//       gstNumber: { type: String, default: null },
//       fssaiLicenseNo: { type: String, default: null }
//     },

//     orderId: { type: String, required: true, unique: true },
//     // queueNo: { type: Number, required: true },
//     tokenNo: { type: String, default: null },

//     date: { type: Date, required: true },
//     time: { type: String, required: true },

//     orderStatus: {
//       type: String,
//       enum: ["pending", "payment_pending", "done", "cancelled"],
//       default: "payment_pending"
//     },
//     tableNo: { type: String, default: null },
//     orderServeType: {
//       type: String,
//         enum: ["table", "takeaway", "dinein"],
//       required: true
//     },

//     orderNotificationMethod: {
//       type: String,
//       enum: ["whatsapp", "paper"],
//       default: "paper"
//     },

//    customerPhone: {
//   type: String,
//   trim: true,
//   default: null,
// },


//     billingDetails: {
//       subtotal: { type: Number, required: true },
//       foodTax: { type: Number, default: 0 },
//       foodTaxRate: { type: Number, default: 5 },
      
//       platformFee: { type: Number, default: 0 },
//       convenienceFee: { type: Number, default: 0 },
//       convenienceFeeRate: { type: Number, default: 1.5 },
      
//       serviceChargeTax: { type: Number, default: 0 },
//       serviceChargeTaxRate: { type: Number, default: 0 },
      
//       discount: { type: Number, default: 0 },
//       roundOff: { type: Number, default: 0 },
      
//       total: { type: Number, required: true },

//       paymentMethod: {
//         type: String,
//         enum: ["cash", "card", "online"],
//         required: true
//       },

//       paymentStatus: {
//         type: String,
//         enum: ["paid", "pending", "refunded"],
//         default: "pending"
//       },

//       transactionId: { type: String, default: null },

//       idempotencyKey: {
//         type: String,
//         default: null,
//         index: true
//       }
//     },

//     items: [
//       {
//         productId: { type: String, required: true },
//         productName: { type: String, required: true },
//         img: { type: String, default: "" },
//         quantity: { type: Number, required: true },
//         price: { type: Number, required: true },
//         totalPrice: { type: Number, required: true },
//         customerNote: { type: String, default: "" },
//         status: {
//           type: String,
//           enum: ["pending", "completed"],
//           default: "pending"
//         }
//       }
//     ],

//     itemsTotalCount: { type: Number, required: true },
//     itemsCompletedCount: { type: Number, default: 0 },

//     statusHistory: [
//       {
//         status: { type: String, required: true },
//         timestamp: { type: Date, required: true }
//       }
//     ],

//     createdBy: {
//       role: {
//         type: String,
//         enum: ["staff", "manager", "admin", "kitchen", "guest"],
//         required: true
//       },
//       name: { type: String, default: null }
//     },

//     userInfo: {
//       userId: { type: String, required: true },
//       userType: { type: String, enum: ["admin", "employee", "guest"], required: true }
//     },

//     rawPaymentResponse: {
//       type: mongoose.Schema.Types.Mixed,
//       default: null
//     }
//   },
//   { timestamps: true }
// );

// pendingOrderSchema.index({ "billingDetails.idempotencyKey": 1 });

// export default mongoose.model("PendingOrder", pendingOrderSchema, "pending_orders");
