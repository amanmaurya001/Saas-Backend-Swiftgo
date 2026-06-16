import express from "express";
import { getCategoriesByBranch, getProductsByCategory, getProductVariants, variantCreateDisableApi } from "../controller/con-product-fetch.js";
import { createCategory, createProduct, createProductVariant } from "../controller/con-create-product.js";
import { editFetchCategory, editFetchProduct } from "../controller/con-fetch-for-edit-product.js";
import { updateCategory, updateProduct } from "../controller/con-update-product.js";
import { deleteCategory, deleteProduct, deleteProductVariant } from "../controller/con-delete-product.js";
import { getAdminDashboardMenuCategories, getProductsForMenu } from "../controller/con-menu-fetch.js";
import { verifyAdminJWT } from "../middleware/verifyJWT.js";
import { verifyCSRF } from "../middleware/verifyCSRF.js";
import { verifyBranchOwnership, verifyCategoryOwnership, verifyProductOwnership, verifyVariantOwnership } from "../middleware/verifyOwnership.js";
import { 
  validateCreateCategory,
  validateCreateProduct,
  validateCreateProductVariant,
  validateUpdateCategory,
  validateUpdateProduct,
  validateDeleteCategory,
  validateDeleteProduct,
  validateDeleteProductVariant,
  validateGetCategoriesByBranch,
  validateGetProductsByCategory,
  validateGetProductVariants,
  validateEditFetchCategory,
  validateEditFetchProduct,
  validateVariantCreateDisableApi
} from "../Validation/val-product.js";

const router = express.Router();

// Rate Limiters - Import your rate limiting middleware
import { 
  relaxedRateLimiter,    // 60 req/min - for fetch operations
  standardRateLimiter,   // 30 req/min - for update operations
  moderateRateLimiter,   // 20 req/min - for create operations
  strictRateLimiter      // 10 req/min - for delete operations
} from "../rateLimiter/rate-product.js";

/********************************************************************
 *                 PRODUCT FETCH ROUTES
 ********************************************************************/

// Get Categories by Branch
router.post("/getcategory", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateGetCategoriesByBranch, verifyBranchOwnership, getCategoriesByBranch);

// Get Products by Category
router.post("/getproduct", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateGetProductsByCategory, verifyCategoryOwnership, getProductsByCategory);

// Get Product Variants
router.post("/getvarient", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateGetProductVariants, verifyProductOwnership, getProductVariants);



/********************************************************************
 *                 CREATE PRODUCT ROUTES
 ********************************************************************/

// Create Category
router.post("/registercategory", moderateRateLimiter, verifyCSRF, verifyAdminJWT, validateCreateCategory, createCategory);

// Create Product
router.post("/registerproduct", moderateRateLimiter, verifyCSRF, verifyAdminJWT, validateCreateProduct, createProduct);

// Get Variants to Disable
router.post("/get-varient-to-disable", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateVariantCreateDisableApi, verifyProductOwnership, variantCreateDisableApi);
// Create Product Variant
router.post("/registerproductvarient", moderateRateLimiter, verifyCSRF, verifyAdminJWT, validateCreateProductVariant, createProductVariant);

/********************************************************************
 *                 DELETE PRODUCT ROUTES
 ********************************************************************/

// Delete Category
router.delete("/delete-categories", strictRateLimiter, verifyCSRF, verifyAdminJWT, validateDeleteCategory, deleteCategory);

// Delete Product
router.delete("/delete-products", strictRateLimiter, verifyCSRF, verifyAdminJWT, validateDeleteProduct, deleteProduct);

// Delete Product Variant
router.delete("/delete-products-varient", strictRateLimiter, verifyCSRF, verifyAdminJWT, validateDeleteProductVariant, deleteProductVariant);

/********************************************************************
 *                 FETCH FOR EDIT ROUTES
 ********************************************************************/

// Fetch Category for Edit
router.post("/editcategoryfetch", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateEditFetchCategory, verifyCategoryOwnership, editFetchCategory);

// Fetch Product for Edit
router.post("/admin/bussiness/branch/category/product/edit-fetch", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateEditFetchProduct, verifyProductOwnership, editFetchProduct);

/********************************************************************
 *                 UPDATE PRODUCT ROUTES
 ********************************************************************/

// Update Category
router.put("/updatecategory", standardRateLimiter, verifyCSRF, verifyAdminJWT, updateCategory);

// Update Product
router.put("/updateproduct", standardRateLimiter, verifyCSRF, verifyAdminJWT,  updateProduct);

/********************************************************************
 *                 MENU FETCH ROUTES
 ********************************************************************/

// Get Admin Dashboard Menu Categories
router.post("/menu/category", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateGetCategoriesByBranch, verifyBranchOwnership, getAdminDashboardMenuCategories);

// Get Products for Menu
router.post("/menu/Varaientsandproduct", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateGetProductsByCategory, verifyCategoryOwnership, getProductsForMenu);

export default router;


// import express from "express";

// import {  getCategoriesByBranch,getProductsByCategory,getProductVariants,variantCreateDisableApi } from "../controller/con-product-fetch.js";
// import { createCategory,createProduct,createProductVariant } from "../controller/con-create-product.js";
// import { editFetchCategory ,editFetchProduct} from "../controller/con-fetch-for-edit-product.js";
// import { updateCategory,updateProduct} from "../controller/con-update-product.js";
// import { deleteCategory,deleteProduct,deleteProductVariant } from "../controller/con-delete-product.js";
// import { getAdminDashboardMenuCategories,getProductsForMenu } from "../controller/con-menu-fetch.js";
// import { verifyAdminJWT } from "../middleware/verifyJWT.js"; 
// import { verifyCSRF } from "../middleware/verifyCSRF.js";
// import { verifyBranchOwnership,verifyCategoryOwnership,verifyProductOwnership  } from "../middleware/verifyOwnership.js";
// const router = express.Router();



// // Product Fetch
// router.post("/admin/outlet/bussiness/branches/category/get-category",verifyAdminJWT,verifyBranchOwnership, getCategoriesByBranch);
// router.post("/admin/outlet/bussiness/branches/category/product/get-product",verifyAdminJWT,verifyCategoryOwnership , getProductsByCategory);
// router.post("/admin/outlet/bussiness/branches/category/product/varient/gey-varient",verifyAdminJWT,verifyProductOwnership, getProductVariants);
// router.post("/admin/outlet/bussiness/branches/category/get-varient-to-disable",verifyAdminJWT,verifyProductOwnership,variantCreateDisableApi);


// // Create Product
// router.post("/register-category",verifyAdminJWT,createCategory);
// router.post("/register-product",verifyAdminJWT,createProduct);
// router.post("/register-productvarient",createProductVariant);

// // Delete Product
// router.delete("/delete-categories",verifyAdminJWT, deleteCategory);
// router.delete("/delete-products",verifyAdminJWT, deleteProduct);
// router.delete("/delete-products-varient",verifyAdminJWT, deleteProductVariant);

// // Fetch For Edit Product
// router.post("/admin/bussiness/branch/category/edit-fetch",verifyAdminJWT,verifyCategoryOwnership ,editFetchCategory);
// router.post("/admin/bussiness/branch/category/product/edit-fetch",verifyAdminJWT,verifyProductOwnership,editFetchProduct);

// // Update Product
// router.put("/admin/bussiness/branch/category/update",updateCategory);
// router.put("/admin/bussiness/branch/category/product/update",updateProduct);





// // Menu Fetch
// router.post("/admin/dashboard/menu/branch/category",verifyAdminJWT,verifyBranchOwnership ,  getAdminDashboardMenuCategories);
// router.post("/admin/dashboard/menu/branch/category/product",verifyAdminJWT,verifyCategoryOwnership , getProductsForMenu);


// export default router;