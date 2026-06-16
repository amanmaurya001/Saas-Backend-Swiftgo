import mongoose from "mongoose";

// Admin cart item schema
const adminItemSchema = new mongoose.Schema({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  qty: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  note: { type: String, default: "" },
  image: { type: String, default: "" },
  addedAt: { type: Date, default: Date.now }
});

// Admin cart schema
const adminCartSchema = new mongoose.Schema({
  branchId: { type: String, required: true }, // admin kis branch se order kar raha
  adminId: { type: String, required: true },  // admin identifier / JWT id
  items: { type: [adminItemSchema], default: [] },
  lastModifiedBy: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Middleware to auto-update updatedAt
adminCartSchema.pre("save", function (next) {
  this.updatedAt = Date.now();
  next();
});

const AdminCart = mongoose.model("AdminCart", adminCartSchema, "admin_carts");

export default AdminCart;
