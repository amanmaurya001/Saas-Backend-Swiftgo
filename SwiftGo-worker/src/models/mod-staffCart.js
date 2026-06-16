import mongoose from "mongoose";

const itemSchema = new mongoose.Schema({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  qty: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  note: { type: String, default: "" },
  image: { type: String, default: "" }, // new field for product image URL
  addedAt: { type: Date, default: Date.now }
});

const staffCartSchema = new mongoose.Schema({
  branchId: { type: String, required: true },
  staffId: { type: String, required: true }, // string, can contain dash/underscore
  items: { type: [itemSchema], default: [] },
  lastModifiedBy: { type: String }, // optional, last staffId who modified cart
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Middleware to auto-update updatedAt
staffCartSchema.pre("save", function (next) {
  this.updatedAt = Date.now();
  next();
});

const StaffCart = mongoose.model("StaffCart", staffCartSchema, "staff_carts");

export default StaffCart;


