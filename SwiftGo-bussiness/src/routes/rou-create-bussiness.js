import express from "express";

import { getCustomerBusinesses,getBranchesByBusiness } from "../controller/con-bussiness-fetch.js";
import { createBusiness,createBranch } from "../controller/con-create-bussiness.js";
import { editFetchBussiness,editFetchBranch} from "../controller/con-fetch-for edit-bussiness.js";
import { updateBusiness,updateBranch} from "../controller/con-update-bussiness.js";
import { deleteBusiness,deleteBranch } from "../controller/con-delete-bussiness.js";
import { createStaff,getStaffByBranch,deleteStaff } from "../controller/con-staff-management.js";
import { dashboardNavbarAllBranches,dashboardNavbarSetCurrentBranch ,dashboardNavbarGetCurrentBranchStatus,dashboardNavbarUpdateStatus} from "../controller/con-navbar.js";
import { getBranchOrderStatus,updateBranchOrderStatus } from "../controller/con-navbar.js";
import { createPickupQr ,fetchPickupQr,deletePickupQr, deleteTableQr} from "../controller/con-qr-code.js";
import { createTableQr,fetchTableQr,createFoodCourtTableQr } from "../controller/con-qr-code.js";
import { fetchBusinessQr,deleteFoodCourtTableQr } from "../controller/con-qr-code.js";
import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
import{checkBranchLimit} from "../controller/con-suscription.js"
import { 
  validateGetBranches,
  validateCreateBusiness,
  validateCreateBranch,
  validateDeleteBusiness,
  validateDeleteBranch,
  validateEditFetchBusiness,
  validateEditFetchBranch,
  validateSetCurrentBranch,
  validateUpdateStatus,
  validateCreateStaff,
  validateCreatePickupQr,
  validateFetchPickupQr,
  validateDeletePickupQr,
  validateCreateTableQr,
  validateFetchTableQr,
  validateDeleteTableQr,
  validateCreateFoodCourtTableQr,
  validateFetchBusinessQr,
  validateDeleteFoodCourtTableQr,
  } from "../Validation/val-bussiness.js";

import { createInventoryCategory,getInventoryCategories,createInventoryProduct,getInventoryData,getInventoryProducts,updateInventoryProduct,deleteInventoryProduct } from "../controller/con-inventory.js";


import { verifyCSRF } from "../middleware/verifyCSRF.js";
import { verifyAdminJWT } from "../middleware/verifyJWT.js"; 
import { verifyBusinessOwnership,verifyBranchOwnership } from "../middleware/verifyOwnership.js";
import { strictRateLimit, moderateRateLimit, standardRateLimit, relaxedRateLimit } from "../rateLimiter/rate-bussiness.js";

const router = express.Router();

//////////////
// Admin - Business
//////////////

// Create
router.post("/registerbussiness", moderateRateLimit, verifyCSRF, verifyAdminJWT, validateCreateBusiness, createBusiness);
// Fetch
router.get("/getbussinesses", standardRateLimit, verifyCSRF, verifyAdminJWT, getCustomerBusinesses);
// Fetch for edit 
router.post("/editfetch", standardRateLimit, verifyCSRF, verifyAdminJWT, verifyBusinessOwnership, validateEditFetchBusiness, editFetchBussiness);
// Update
router.post("/update", moderateRateLimit, verifyCSRF, verifyAdminJWT, updateBusiness);
// Delete
router.delete("/deletebusiness", moderateRateLimit, verifyCSRF, verifyAdminJWT, validateDeleteBusiness, deleteBusiness);

//////////////
// Admin - Branches
//////////////

// Create
router.post("/registerbranch", moderateRateLimit, verifyCSRF, verifyAdminJWT, validateCreateBranch, createBranch);
router.get("/checkbranchsuscounter", standardRateLimit, verifyCSRF, verifyAdminJWT, checkBranchLimit);
// Fetch
router.post("/getbranches", standardRateLimit, verifyCSRF, verifyAdminJWT, verifyBusinessOwnership, validateGetBranches, getBranchesByBusiness);
// Fetch for edit 
router.post("/brancheditfetch", standardRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateEditFetchBranch, editFetchBranch);
// Update 
router.put("/branchupdate", moderateRateLimit, verifyCSRF, verifyAdminJWT, updateBranch);
// Delete
router.delete("/deletebranch", moderateRateLimit, verifyCSRF, verifyAdminJWT, validateDeleteBranch, deleteBranch);

//////////////
// STAFF MANAGEMENT
//////////////

// Create
router.post("/createstaff", strictRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateCreateStaff, createStaff);
// Fetch
router.post("/getstaff/:branchId", standardRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, getStaffByBranch);
// Delete
router.delete("/deletestaff/:staffId", strictRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, deleteStaff);

//////////////
// QR CODES - Pickup
//////////////

// Create
router.post("/createpickup", moderateRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateCreatePickupQr, createPickupQr);
// Fetch
router.post("/fetchpickupqr", standardRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateFetchPickupQr, fetchPickupQr);
// Delete
router.delete("/deletepickupqr", moderateRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateDeletePickupQr, deletePickupQr);

//////////////
// QR CODES - Table
//////////////

// Create
router.post("/createtableQR", moderateRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateCreateTableQr, createTableQr);
// Fetch
router.post("/fetchtableqr", standardRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateFetchTableQr, fetchTableQr);
// Delete
router.delete("/deletetableqr", moderateRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateDeleteTableQr, deleteTableQr);

//////////////
// QR CODES - Food Court
//////////////

// Create
router.post("/createFoodCourtTableQr", moderateRateLimit, verifyCSRF, verifyAdminJWT, validateCreateFoodCourtTableQr, createFoodCourtTableQr);
// Fetch
router.post("/fetchBusinessQr", standardRateLimit, verifyCSRF, verifyAdminJWT, validateFetchBusinessQr, fetchBusinessQr);
// Delete
router.delete("/deleteFoodCourtTableQr", moderateRateLimit, verifyCSRF, verifyAdminJWT, validateDeleteFoodCourtTableQr, deleteFoodCourtTableQr);

//////////////
// inventory 
//////////////

//create category
router.post("/createinventorycategory", moderateRateLimit, verifyCSRF, verifyAdminJWT, createInventoryCategory );
router.get("/getInventoryCategories", moderateRateLimit, verifyCSRF, verifyAdminJWT, getInventoryCategories );
router.post("/createInventoryProduct", moderateRateLimit, verifyCSRF, verifyAdminJWT, createInventoryProduct );
router.get("/getInventoryData", moderateRateLimit, verifyCSRF, verifyAdminJWT, getInventoryData );
router.get("/getInventoryProducts", moderateRateLimit, verifyCSRF, verifyAdminJWT, getInventoryProducts);

router.put("/updateInventoryProduct", moderateRateLimit, verifyCSRF, verifyAdminJWT, updateInventoryProduct);
router.delete("/deleteInventoryProduct", moderateRateLimit, verifyCSRF, verifyAdminJWT, deleteInventoryProduct);



//////////////
// NAVBAR - Branch Switch & Status
//////////////

// Branch switching
router.get("/allbranches", relaxedRateLimit, verifyCSRF, verifyAdminJWT, dashboardNavbarAllBranches);
router.post("/setcurrentbranch", relaxedRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateSetCurrentBranch, dashboardNavbarSetCurrentBranch);

// Status management - Admin
router.get("/admin/getcurrentbranchstatus", relaxedRateLimit, verifyCSRF, verifyAdminJWT, dashboardNavbarGetCurrentBranchStatus);
router.post("/admin/updatestatus", relaxedRateLimit, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateUpdateStatus, dashboardNavbarUpdateStatus);

// Status management - Staff
router.get("/staff/getbranchorderstatus", relaxedRateLimit, verifyCSRF, verifyEmployee, getBranchOrderStatus);
router.post("/api/v1/staff/business/update-status", relaxedRateLimit, verifyCSRF, verifyEmployee, updateBranchOrderStatus);

export default router;




// import express from "express";

// import { getCustomerBusinesses,getBranchesByBusiness } from "../controller/con-bussiness-fetch.js";
// import { createBusiness,createBranch } from "../controller/con-create-bussiness.js";
// import { editFetchBussiness,editFetchBranch} from "../controller/con-fetch-for edit-bussiness.js";
// import { updateBusiness,updateBranch} from "../controller/con-update-bussiness.js";
// import { deleteBusiness,deleteBranch } from "../controller/con-delete-bussiness.js";
// import { createStaff,getStaffByBranch,deleteStaff } from "../controller/con-staff-management.js";
// import { dashboardNavbarAllBranches,dashboardNavbarSetCurrentBranch ,dashboardNavbarGetCurrentBranchStatus,dashboardNavbarUpdateStatus} from "../controller/con-navbar.js";
// import { getBranchOrderStatus,updateBranchOrderStatus } from "../controller/con-navbar.js";
// import { createPickupQr ,fetchPickupQr,deletePickupQr, deleteTableQr} from "../controller/con-qr-code.js";
// import { createTableQr,fetchTableQr,createFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { fetchBusinessQr,deleteFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import{checkBranchLimit} from "../controller/con-suscription.js"
// import { 
//   validateGetBranches,
//   validateCreateBusiness,
//   validateCreateBranch,
//   validateDeleteBusiness,
//   validateDeleteBranch,
//   validateEditFetchBusiness,
//   validateEditFetchBranch,
//   validateSetCurrentBranch,
//   validateUpdateStatus,
//   validateCreateStaff,
//   validateCreatePickupQr,
//   validateFetchPickupQr,
//   validateDeletePickupQr,
//   validateCreateTableQr,
//   validateFetchTableQr,
//   validateDeleteTableQr,
//   validateCreateFoodCourtTableQr,
//   validateFetchBusinessQr,
//   validateDeleteFoodCourtTableQr,
//   validateUpdateBusiness, 
//   validateUpdateBranch 
// } from "../Validation/val-bussiness.js";
// import { verifyCSRF } from "../middleware/verifyCSRF.js";
// import { verifyAdminJWT } from "../middleware/verifyJWT.js"; 
// import { verifyBusinessOwnership,verifyBranchOwnership } from "../middleware/verifyOwnership.js";
// import { strictRateLimit, moderateRateLimit, standardRateLimit, relaxedRateLimit } from "../rateLimiter/rate-bussiness.js";
// import { verifyCSRF } from "../middleware/verifyCSRF.js";

// const router = express.Router();

// //////////////
// // Admin - Business
// //////////////

// // Create
// router.post("/registerbussiness", moderateRateLimit, verifyAdminJWT, validateCreateBusiness, createBusiness);
// // Fetch
// router.get("/getbussinesses", standardRateLimit, verifyAdminJWT, getCustomerBusinesses);
// // Fetch for edit 
// router.post("/editfetch", standardRateLimit, verifyAdminJWT, verifyBusinessOwnership, validateEditFetchBusiness, editFetchBussiness);
// // Update
// router.post("/update", moderateRateLimit,verifyAdminJWT, updateBusiness);
// // Delete
// router.delete("/deletebusiness", moderateRateLimit, verifyAdminJWT, validateDeleteBusiness, deleteBusiness);

// //////////////
// // Admin - Branches
// //////////////

// // Create
// router.post("/registerbranch", moderateRateLimit, verifyAdminJWT, validateCreateBranch, createBranch);
// router.get("/checkbranchsuscounter", standardRateLimit, verifyAdminJWT, checkBranchLimit);
// // Fetch
// router.post("/getbranches", standardRateLimit, verifyAdminJWT, verifyBusinessOwnership, validateGetBranches, getBranchesByBusiness);
// // Fetch for edit 
// router.post("/brancheditfetch", standardRateLimit, verifyAdminJWT, verifyBranchOwnership, validateEditFetchBranch, editFetchBranch);
// // Update 
// router.put("/branchupdate", moderateRateLimit,verifyAdminJWT,  updateBranch);
// // Delete
// router.delete("/deletebranch", moderateRateLimit, verifyAdminJWT, validateDeleteBranch, deleteBranch);

// //////////////
// // STAFF MANAGEMENT
// //////////////

// // Create
// router.post("/createstaff", strictRateLimit, verifyAdminJWT, verifyBranchOwnership, validateCreateStaff, createStaff);
// // Fetch
// router.post("/getstaff/:branchId", standardRateLimit, verifyAdminJWT, verifyBranchOwnership, getStaffByBranch);
// // Delete
// router.delete("/deletestaff/:staffId", strictRateLimit, verifyAdminJWT, verifyBranchOwnership, deleteStaff);

// //////////////
// // QR CODES - Pickup
// //////////////

// // Create
// router.post("/createpickup", moderateRateLimit, verifyAdminJWT, verifyBranchOwnership, validateCreatePickupQr, createPickupQr);
// // Fetch
// router.post("/fetchpickupqr", standardRateLimit, verifyAdminJWT, verifyBranchOwnership, validateFetchPickupQr, fetchPickupQr);
// // Delete
// router.delete("/deletepickupqr", moderateRateLimit, verifyAdminJWT, verifyBranchOwnership, validateDeletePickupQr, deletePickupQr);

// //////////////
// // QR CODES - Table
// //////////////

// // Create
// router.post("/createtableQR", moderateRateLimit, verifyAdminJWT, verifyBranchOwnership, validateCreateTableQr, createTableQr);
// // Fetch
// router.post("/fetchtableqr", standardRateLimit, verifyAdminJWT, verifyBranchOwnership, validateFetchTableQr, fetchTableQr);
// // Delete
// router.delete("/deletetableqr", moderateRateLimit, verifyAdminJWT, verifyBranchOwnership, validateDeleteTableQr, deleteTableQr);

// //////////////
// // QR CODES - Food Court
// //////////////

// // Create
// router.post("/createFoodCourtTableQr", moderateRateLimit, verifyAdminJWT, validateCreateFoodCourtTableQr, createFoodCourtTableQr);
// // Fetch
// router.post("/fetchBusinessQr", standardRateLimit, verifyAdminJWT, validateFetchBusinessQr, fetchBusinessQr);
// // Delete
// router.delete("/deleteFoodCourtTableQr", moderateRateLimit, verifyAdminJWT, validateDeleteFoodCourtTableQr, deleteFoodCourtTableQr);

// //////////////
// // NAVBAR - Branch Switch & Status
// //////////////

// // Branch switching
// router.get("/allbranches", relaxedRateLimit, verifyAdminJWT, dashboardNavbarAllBranches);
// router.post("/setcurrentbranch", relaxedRateLimit, verifyAdminJWT, verifyBranchOwnership, validateSetCurrentBranch, dashboardNavbarSetCurrentBranch);

// // Status management - Admin
// router.get("/admin/getcurrentbranchstatus", relaxedRateLimit, verifyAdminJWT, dashboardNavbarGetCurrentBranchStatus);
// router.post("/admin/updatestatus", relaxedRateLimit, verifyAdminJWT, verifyBranchOwnership, validateUpdateStatus, dashboardNavbarUpdateStatus);

// // Status management - Staff
// router.get("/staff/getbranchorderstatus", relaxedRateLimit, verifyEmployee, getBranchOrderStatus);
// router.post("/api/v1/staff/business/update-status", relaxedRateLimit, verifyEmployee, updateBranchOrderStatus);

// export default router;







// import express from "express";

// import { getCustomerBusinesses,getBranchesByBusiness } from "../controller/con-bussiness-fetch.js";
// import { createBusiness,createBranch } from "../controller/con-create-bussiness.js";
// import { editFetchBussiness,editFetchBranch} from "../controller/con-fetch-for edit-bussiness.js";
// import { updateBusiness,updateBranch} from "../controller/con-update-bussiness.js";
// import { deleteBusiness,deleteBranch } from "../controller/con-delete-bussiness.js";
// import { createStaff,getStaffByBranch,deleteStaff } from "../controller/con-staff-management.js";
// import { dashboardNavbarAllBranches,dashboardNavbarSetCurrentBranch ,dashboardNavbarGetCurrentBranchStatus,dashboardNavbarUpdateStatus} from "../controller/con-navbar.js";
// import { getBranchOrderStatus,updateBranchOrderStatus } from "../controller/con-navbar.js";
// import { createPickupQr ,fetchPickupQr,deletePickupQr, deleteTableQr} from "../controller/con-qr-code.js";
// import { createTableQr,fetchDiningTableQRs,createFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { fetchBusinessQr,deleteFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import{checkBranchLimit} from "../controller/con-suscription.js"
// import { 
//   validateGetBranches,
//   validateCreateBusiness,
//   validateCreateBranch,
//   validateDeleteBusiness,
//   validateDeleteBranch,
//   validateEditFetchBusiness,
//   validateEditFetchBranch,
//   validateSetCurrentBranch,
//   validateUpdateStatus,
//   validateCreateStaff,
//   validateCreatePickupQr,
//   validateFetchPickupQr,
//   validateDeletePickupQr,
//   validateCreateTableQr,
//   validateFetchTableQr,
//   validateDeleteTableQr,
//   validateCreateFoodCourtTableQr,
//   validateFetchBusinessQr,
//   validateDeleteFoodCourtTableQr
// } from "../Validation/val-bussiness.js";

// import { verifyAdminJWT } from "../middleware/verifyJWT.js"; 
// import { verifyBusinessOwnership,verifyBranchOwnership } from "../middleware/verifyOwnership.js";
// const router = express.Router();
// //////////////
// // Admin
// //////////////

// // bussiness 
// // Create
// router.post("/registerbussiness",               verifyAdminJWT, validateCreateBusiness, createBusiness);
// //Fetch
// router.get("/getbussinesses",                   verifyAdminJWT,                         getCustomerBusinesses);
// // Fetch for edit 
// router.post("/editfetch",                       verifyAdminJWT, verifyBusinessOwnership, validateEditFetchBusiness, editFetchBussiness);
// // Update
// router.post("/update", updateBusiness);
// //Delete
// router.delete("/deletebusiness",                verifyAdminJWT, validateDeleteBusiness, deleteBusiness);

// // branches

// // Create
// router.post("/registerbranch",                  verifyAdminJWT, validateCreateBranch, createBranch);
// router.get("/checkbranchsuscounter",            verifyAdminJWT, checkBranchLimit);

// //Fetch
// router.post("/getbranches",                      verifyAdminJWT, verifyBusinessOwnership, validateGetBranches, getBranchesByBusiness);

// // Fetch for edit 
// router.post("/brancheditfetch",                  verifyAdminJWT, verifyBranchOwnership, validateEditFetchBranch, editFetchBranch);

// // Update 
// router.put("/branchupdate", updateBranch);

// //Delete
// router.delete("/deletebranch",                   verifyAdminJWT, validateDeleteBranch, deleteBranch);



// //-----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// //////////////
// // HANDEL STAFF
// //////////////

// //create
// router.post("/createstaff", verifyAdminJWT, verifyBranchOwnership,  validateCreateStaff, createStaff);
// // fetch
// router.post("/getstaff/:branchId", verifyAdminJWT, verifyBranchOwnership,  getStaffByBranch);
// // Delete
// router.delete("/deletestaff/:staffId", verifyAdminJWT, verifyBranchOwnership,  deleteStaff);

// //-----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// //////////////
// // HANDEL QR codes 
// //////////////

// // resturant Pickup branch  QR graphs

// //create
// router.post("/createpickup",                       verifyAdminJWT, verifyBranchOwnership, validateCreatePickupQr, createPickupQr);
// //fetch
// router.post("/fetchpickupqr",                      verifyAdminJWT, verifyBranchOwnership, validateFetchPickupQr, fetchPickupQr);
// //delete
// router.delete("/deletepickupqr",                   verifyAdminJWT, verifyBranchOwnership, validateDeletePickupQr, deletePickupQr);

// // resturant Table QR graphs

// //create
// router.post("/createtableQR",                      verifyAdminJWT, verifyBranchOwnership, validateCreateTableQr, createTableQr);
// //fetch
// router.post("/fetchtableqr",                       verifyAdminJWT, verifyBranchOwnership, validateFetchTableQr, fetchDiningTableQRs);
// //delete
// router.delete("/deletetableqr",                    verifyAdminJWT, verifyBranchOwnership, validateDeleteTableQr, deleteTableQr);

// // Food court Table QR graphs

// //create
// router.post("/createFoodCourtTableQr",              verifyAdminJWT, validateCreateFoodCourtTableQr, createFoodCourtTableQr);
// //fetch
// router.post("/fetchBusinessQr",                     verifyAdminJWT, validateFetchBusinessQr, fetchBusinessQr);
// //delete
// router.delete("/deleteFoodCourtTableQr",            verifyAdminJWT, validateDeleteFoodCourtTableQr, deleteFoodCourtTableQr);
// //---------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// // this to chnge branch though navbar
// router.get("/allbranches",                          verifyAdminJWT, dashboardNavbarAllBranches);
// router.post("/setcurrentbranch",                    verifyAdminJWT, verifyBranchOwnership, validateSetCurrentBranch, dashboardNavbarSetCurrentBranch);

// // handel branch staus (LIVE BREAK CLOSE)

// // admin
// router.get("/admin/getcurrentbranchstatus",         verifyAdminJWT, dashboardNavbarGetCurrentBranchStatus);
// router.post("/admin/updatestatus",                  verifyAdminJWT, verifyBranchOwnership, validateUpdateStatus, dashboardNavbarUpdateStatus);

// // branch
// router.get("/staff/getbranchorderstatus",           verifyEmployee, getBranchOrderStatus);
// router.post("/api/v1/staff/business/update-status", verifyEmployee, updateBranchOrderStatus);

// export default router;
//---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// import express from "express";

// import { getCustomerBusinesses,getBranchesByBusiness } from "../controller/con-bussiness-fetch.js";
// import { createBusiness,createBranch } from "../controller/con-create-bussiness.js";
// import { editFetchBussiness,editFetchBranch} from "../controller/con-fetch-for edit-bussiness.js";
// import { updateBusiness,updateBranch} from "../controller/con-update-bussiness.js";
// import { deleteBusiness,deleteBranch } from "../controller/con-delete-bussiness.js";
// import { createStaff,getStaffByBranch,deleteStaff } from "../controller/con-staff-management.js";
// import { dashboardNavbarAllBranches,dashboardNavbarSetCurrentBranch ,dashboardNavbarGetCurrentBranchStatus,dashboardNavbarUpdateStatus} from "../controller/con-navbar.js";
// import { getBranchOrderStatus,updateBranchOrderStatus } from "../controller/con-navbar.js";
// import { createPickupQr ,fetchPickupQr,deletePickupQr, deleteTableQr} from "../controller/con-qr-code.js";
// import { createTableQr,fetchDiningTableQRs,createFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { fetchBusinessQr,deleteFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import{checkBranchLimit} from "../controller/con-suscription.js"
// import { 
//   validateGetBranches,
//   validateCreateBusiness,
//   validateCreateBranch,
//   validateDeleteBusiness,
//   validateDeleteBranch
// } from "../middleware/businessValidation.middleware.js";

// import { verifyAdminJWT } from "../middleware/verifyJWT.js"; 
// import { verifyBusinessOwnership,verifyBranchOwnership } from "../middleware/verifyOwnership.js";
// const router = express.Router();
// //////////////
// // Admin
// //////////////

// // bussiness 
// // Create
// router.post("/registerbussiness", verifyAdminJWT, validateCreateBusiness, createBusiness);
// //Fetch
// router.get("/getbussinesses", verifyAdminJWT, getCustomerBusinesses);
// // Fetch for edit 
// router.post("/editfetch", verifyAdminJWT, verifyBusinessOwnership, editFetchBussiness);
// // Update
// router.post("/update", updateBusiness);
// //Delete
// router.delete("/deletebusiness", verifyAdminJWT, validateDeleteBusiness, deleteBusiness);

// // branches

// // Create
// router.post("/registerbranch", verifyAdminJWT, validateCreateBranch, createBranch);
// router.get("/checkbranchsuscounter", verifyAdminJWT, checkBranchLimit);

// //Fetch
// router.post("/getbranches", verifyAdminJWT, verifyBusinessOwnership, validateGetBranches, getBranchesByBusiness);

// // Fetch for edit 
// router.post("/brancheditfetch", verifyAdminJWT, verifyBranchOwnership, editFetchBranch);

// // Update 
// router.put("/branchupdate", updateBranch);

// //Delete
// router.delete("/deletebranch", verifyAdminJWT, validateDeleteBranch, deleteBranch);



// //-----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// //////////////
// // HANDEL STAFF
// //////////////

// //create
// router.post("/createstaff", createStaff);
// // fetch
// router.get("/getstaff/:branchId", getStaffByBranch);
// // Delete
// router.delete("/deletestaff/:staffId", deleteStaff);

// //-----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// //////////////
// // HANDEL QR codes 
// //////////////

// // resturant Pickup branch  QR graphs

// //create
// router.post("/createpickup", verifyAdminJWT, verifyBranchOwnership, createPickupQr);
// //fetch
// router.post("/fetchpickupqr", verifyAdminJWT, verifyBranchOwnership, fetchPickupQr);
// //delete
// router.delete("/deletepickupqr", verifyAdminJWT, verifyBranchOwnership, deletePickupQr);

// // resturant Table QR graphs

// //create
// router.post("/createtableQR", verifyAdminJWT, verifyBranchOwnership, createTableQr);
// //fetch
// router.post("/fetchtableqr", verifyAdminJWT, verifyBranchOwnership, fetchDiningTableQRs);
// //delete
// router.delete("/deletetableqr", verifyAdminJWT, verifyBranchOwnership, deleteTableQr);

// // Food court Table QR graphs

// //create
// router.post("/createFoodCourtTableQr", verifyAdminJWT, createFoodCourtTableQr);
// //fetch
// router.post("/fetchBusinessQr", verifyAdminJWT, fetchBusinessQr);
// //delete
// router.delete("/deleteFoodCourtTableQr", verifyAdminJWT, deleteFoodCourtTableQr);
// //---------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// // this to chnge branch though navbar
// router.get("/allbranches", verifyAdminJWT, dashboardNavbarAllBranches);
// router.post("/setcurrentbranch", verifyAdminJWT, verifyBranchOwnership, dashboardNavbarSetCurrentBranch);

// // handel branch staus (LIVE BREAK CLOSE)

// // admin
// router.get("/admin/getcurrentbranchstatus", verifyAdminJWT, dashboardNavbarGetCurrentBranchStatus);
// router.post("/admin/updatestatus", verifyAdminJWT, verifyBranchOwnership, dashboardNavbarUpdateStatus);

// // branch
// router.get("/staff/getbranchorderstatus", verifyEmployee, getBranchOrderStatus);
// router.post("/api/v1/staff/business/update-status", verifyEmployee, updateBranchOrderStatus);

// export default router;













//---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// import express from "express";

// import { getCustomerBusinesses,getBranchesByBusiness } from "../controller/con-bussiness-fetch.js";
// import { createBusiness,createBranch } from "../controller/con-create-bussiness.js";
// import { editFetchBussiness,editFetchBranch} from "../controller/con-fetch-for edit-bussiness.js";
// import { updateBusiness,updateBranch} from "../controller/con-update-bussiness.js";
// import { deleteBusiness,deleteBranch } from "../controller/con-delete-bussiness.js";
// import { createStaff,getStaffByBranch,deleteStaff } from "../controller/con-staff-management.js";
// import { dashboardNavbarAllBranches,dashboardNavbarSetCurrentBranch ,dashboardNavbarGetCurrentBranchStatus,dashboardNavbarUpdateStatus} from "../controller/con-navbar.js";
// import { getBranchOrderStatus,updateBranchOrderStatus } from "../controller/con-navbar.js";
// import { createPickupQr ,fetchPickupQr,deletePickupQr, deleteTableQr} from "../controller/con-qr-code.js";
// import { createTableQr,fetchDiningTableQRs,createFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { fetchBusinessQr,deleteFoodCourtTableQr } from "../controller/con-qr-code.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import{checkBranchLimit} from "../controller/con-suscription.js"

// import { verifyAdminJWT } from "../middleware/verifyJWT.js"; 
// import { verifyBusinessOwnership,verifyBranchOwnership } from "../middleware/verifyOwnership.js";
// const router = express.Router();
// //////////////
// // Admin
// //////////////

// // bussiness 
// // Create
// router.post("/registerbussiness",verifyAdminJWT,createBusiness);
// //Fetch
// router.get("/getbussinesses",verifyAdminJWT,getCustomerBusinesses);
// // Fetch for edit 
// router.post("/editfetch",verifyAdminJWT,verifyBusinessOwnership,editFetchBussiness);
// // Update
// router.post("/update",updateBusiness);
// //Delete
// router.delete("/deletebusiness",verifyAdminJWT, deleteBusiness);

// // branches

// // Create
// router.post("/registerbranch",verifyAdminJWT,createBranch);
// router.get("/checkbranchsuscounter", verifyAdminJWT, checkBranchLimit);

// //Fetch
// router.post("/getbranches",verifyAdminJWT,verifyBusinessOwnership, getBranchesByBusiness);

// // Fetch for edit 
// router.post("/brancheditfetch",verifyAdminJWT,verifyBranchOwnership,editFetchBranch);

// // Update 
// router.put("/branchupdate",updateBranch );

// //Delete
// router.delete("/deletebranch",verifyAdminJWT, deleteBranch);



// //-----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// //////////////
// // HANDEL STAFF
// //////////////

// //create
// router.post("/createstaff", createStaff);
// // fetch
// router.get("/getstaff/:branchId", getStaffByBranch);
// // Delete
// router.delete("/deletestaff/:staffId", deleteStaff);

// //-----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// //////////////
// // HANDEL QR codes 
// //////////////

// // resturant Pickup branch  QR graphs

// //create
// router.post("/createpickup",verifyAdminJWT ,verifyBranchOwnership ,createPickupQr);
// //fetch
// router.post("/fetchpickupqr", verifyAdminJWT ,verifyBranchOwnership ,fetchPickupQr);
// //delete
// router.delete("/deletepickupqr",verifyAdminJWT,verifyBranchOwnership ,deletePickupQr);

// // resturant Table QR graphs

// //create
// router.post("/createtableQR",verifyAdminJWT ,verifyBranchOwnership , createTableQr);
// //fetch
// router.post("/fetchtableqr" , verifyAdminJWT , verifyBranchOwnership ,fetchDiningTableQRs );
// //delete
// router.delete("/deletetableqr",verifyAdminJWT ,verifyBranchOwnership ,deleteTableQr );

// // Food court Table QR graphs

// //create
// router.post("/createFoodCourtTableQr",verifyAdminJWT , createFoodCourtTableQr);
// //fetch
// router.post("/fetchBusinessQr",verifyAdminJWT , fetchBusinessQr);
// //delete
// router.delete("/deleteFoodCourtTableQr",verifyAdminJWT,deleteFoodCourtTableQr);
// //---------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// // this to chnge branch though navbar
// router.get("/allbranches", verifyAdminJWT, dashboardNavbarAllBranches);
// router.post("/setcurrentbranch", verifyAdminJWT,verifyBranchOwnership, dashboardNavbarSetCurrentBranch);

// // handel branch staus (LIVE BREAK CLOSE)

// // admin
// router.get("/admin/getcurrentbranchstatus", verifyAdminJWT, dashboardNavbarGetCurrentBranchStatus);
// router.post("/admin/updatestatus",verifyAdminJWT ,verifyBranchOwnership, dashboardNavbarUpdateStatus);

// // branch
// router.get("/staff/getbranchorderstatus", verifyEmployee ,getBranchOrderStatus);
// router.post("/api/v1/staff/business/update-status",verifyEmployee , updateBranchOrderStatus);

// export default router;