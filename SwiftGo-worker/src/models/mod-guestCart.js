import mongoose from "mongoose";

const guestItemSchema = new mongoose.Schema({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  qty: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  note: { type: String, default: "" },
  image: { type: String, default: "" },
  addedAt: { type: Date, default: Date.now }
});

const guestCartSchema = new mongoose.Schema({
  branchId: { type: String, required: true }, // guest kis branch se order kar raha
  guestId: { type: String, required: true },  // sessionId / cookie value
  items: { type: [guestItemSchema], default: [] },
  lastModifiedBy: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },

  // auto-delete after 3 days
  expiresAt: {
    type: Date,
    default: () => Date.now() + 3 * 24 * 60 * 60 * 1000,
    index: { expires: 0 }
  }
});

// Middleware to auto-update updatedAt
guestCartSchema.pre("save", function (next) {
  this.updatedAt = Date.now();
  next();
});

const GuestCart = mongoose.model("GuestCart", guestCartSchema, "guest_carts");

export default GuestCart;
