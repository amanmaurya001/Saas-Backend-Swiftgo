// models/mod-payment.js
import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema({
  userId: String,
  orderId: String,
  amount: Number,
  currency: String,
  gateway: String,
  
  razorpayOrderId: { type: String, index: true, unique: true },
  razorpayPaymentId: { type: String, index: true, sparse: true, unique: true },
  razorpayKeyId: String,
  
  sessionId: { type: String, index: true },
  sessionUrl: String,
  
  // ✅ MAIN STATUS - Frontend ko yahi bhejo
  status: { 
    type: String, 
    default: "created",
    enum: [
      "created",    // Order created
      "pending",    // Payment initiated
      "captured",   // Payment success
      "refunded"    // Refund ho gaya
    ]
  },
// âœ… ORDER ACCEPTANCE - New field
orderAccepted: {
  type: Boolean,
  default: false
},
  // ✅ DETAILED ERROR INFO - Backend ke liye
  hasError: {
    type: Boolean,
    default: false
  },
  error: {

    code: String,        // "AMOUNT_MISMATCH", "ORPHAN_PAYMENT", "TIMEOUT"
    message: String,     // Human readable
    timestamp: Date,
    webhookPayload: Object,
    reason: String       // Short reason for logs
  },

  // ✅ REFUND INFO - Backend ke liye
  refund: {
    required: { type: Boolean, default: false },
    reason: String,
    status: {
      type: String,
      enum: ["pending", "processing", "completed", "failed"],
      default: "pending"
    },
    razorpayRefundId: String,
    amount: Number,
    initiatedAt: Date,
    completedAt: Date,
    attempts: { type: Number, default: 0 },
    lastError: String
  },

  expectWebhookBy: Date,
  webhookReceivedAt: Date,
  requiresManualReview: { type: Boolean, default: false },
  
  metadata: Object,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// ✅ INDEXES
paymentSchema.index({ "metadata.orderId": 1 }, { unique: true, sparse: true });
paymentSchema.index({ razorpayOrderId: 1 }, { unique: true });
paymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ status: 1 }); // ⭐ Frontend queries
paymentSchema.index({ "refund.required": 1, "refund.status": 1 }); // Refund worker

paymentSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

export default mongoose.model("Payment", paymentSchema, "Payments");