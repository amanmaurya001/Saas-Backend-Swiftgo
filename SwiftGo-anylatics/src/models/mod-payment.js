// models/mod-payment.js
import mongoose from "mongoose";
const paymentSchema= new mongoose.Schema({
  userId: String,
  orderId: String,
  amount: Number,
  currency: String,
  gateway: String,
  sessionId: { type: String, index: true },
  sessionUrl: String,
  status: { type: String, default: "created" }, // created, captured, failed, processed
  metadata: Object,
  createdAt: { type: Date, default: Date.now }
});
// recommended unique index to prevent duplicates
paymentSchema.index({ "metadata.orderId": 1 }, { unique: true, sparse: true });
export default mongoose.model("Payment", paymentSchema,"Payments");
