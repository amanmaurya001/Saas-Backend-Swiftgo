import mongoose from "mongoose";

const tableItemSchema = new mongoose.Schema({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  qty: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  note: { type: String, default: "" },
  image: { type: String, default: "" },
  status: { type: String, enum: ["pending", "completed"], default: "pending" },
  addedAt: { type: Date, default: Date.now }
});

const tableCartSchema = new mongoose.Schema({
  tableNumber: { type: String, default: null },
  branchId: { type: String, required: true },
  tableId: { type: String, required: true },
  items: { type: [tableItemSchema], default: [] },
  itemsTotalCount: { type: Number, default: 0 },
  itemsCompletedCount: { type: Number, default: 0 },
  lastModifiedBy: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

tableCartSchema.pre("save", function (next) {
  this.updatedAt = Date.now();
  this.itemsTotalCount = this.items.length;
  this.itemsCompletedCount = this.items.filter(i => i.status === "completed").length;
  next();
});

const TableCart = mongoose.model("TableCart", tableCartSchema, "table_carts");

export default TableCart;


// import mongoose from "mongoose";

// // Table cart item schema
// const tableItemSchema = new mongoose.Schema({
//   productId: { type: String, required: true },
//   name: { type: String, required: true },
//   qty: { type: Number, required: true, default: 1 },
//   price: { type: Number, required: true },
//   note: { type: String, default: "" },
//   image: { type: String, default: "" },
//   addedAt: { type: Date, default: Date.now }
// });

// // Table cart schema
// const tableCartSchema = new mongoose.Schema({
//   branchId: { type: String, required: true },
//   tableId: { type: String, required: true },
//   items: { type: [tableItemSchema], default: [] },
//   lastModifiedBy: { type: String, default: "" },
//   createdAt: { type: Date, default: Date.now },
//   updatedAt: { type: Date, default: Date.now }
// });

// // Middleware to auto-update updatedAt
// tableCartSchema.pre("save", function (next) {
//   this.updatedAt = Date.now();
//   next();
// });

// const TableCart = mongoose.model("TableCart", tableCartSchema, "table_carts");

// export default TableCart;