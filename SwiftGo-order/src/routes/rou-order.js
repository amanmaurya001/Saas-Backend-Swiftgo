import express from "express";
import { verifyAdminJWT } from "../middleware/verifyJWT.js";
import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
import { verifyUser } from "../middleware/verifyCreate-Order-Call.js";
import { verifyGuestCart } from "../middleware/verifyGuesttoken.js";
import { getCategoriesForAdminToCreateOrder,getProductsForAdminToCreateOrder,getProductVariantsForAdminToCreateOrder,getCategoriesForemployee,getCategoryForGuest,getProductsforGuest,getCategoriesForBranchToCreateOrder,getProductsForBranchToCreateOrder,getProductVariantsForBranchToCreateOrder} from "../controller/con-fetch-menu.js";
import { addItemToAdminCart,addItemToEmployeeCart,addItemToGuestCartsss } from "../controller/con-add-item-to-cart.js";
import { getAdminCart,getEmployeeCart,fetchGuestCart,getTableCart } from "../controller/con-fecth-cart.js";
import { updateAdminCartQuantity,updateEmployeeCartQuantity,updateGuestCartQuantity,updateTableCartQuantity } from "../controller/con-quanity-update-from-cart.js";
import { removeProductFromAdminCart,removeProductFromEmployeeCart,removeProductFromGuestCart,removeProductFromTableCart } from "../controller/con-delete-from-cart.js";
import { getDataByQrCode } from "../controller/con-qr-finder.js";
import {unwrapGuestPayload } from "../helper-funtion/unwrapper-of-guest-cart.js";
import { getPendingOrders,orderItemComplete } from "../controller/con-live-kitchen-order.js";
import { guestPickupPlaceOrder } from "../controller/con-guestCartInfoMaker.js";
import {getOrderHistory,getOrderById} from "../controller/con-fetch-orderHistory.js"
import{verifyBranchOwnership} from "../middleware/verifyOwnership.js"
import { verifyCSRF } from "../middleware/verifyCSRF.js";
import { downloadBill } from '../controller/con-bill-downloader.js'
import { placeCashOrder } from "../controller/con-createOrder-cash.js";
import { placeOnlineOrder } from "../controller/con-createOrder-online.js";
import { verifyCollabToken } from "../middleware/verifyCollabToken.js";
import { verifyAdminEmployeeToken } from "../middleware/verifyadminEmployeeToken.js";
import { checkPaymentStatus } from "../controller-Payment/con-check-razorpay-status.js";
import { cancelPayment } from "../controller-Payment/con-cancel-razorpay-status.js";
import { getPrintingData } from "../controller-Payment/con-printing-bill-data.js";
 import { getCashOrderStatus,getGuestOrderStatus } from "../controller-Payment/con-cash-order-staus.js";
import { getPaymentSDKData } from "../controller-Payment/con-razorpay-sdk-data.js";
import { fetchDiningTablesStatus } from "../controller/con-fecth-cart.js";
import { addItemToTableCart } from "../controller/con-add-item-to-cart.js";
import { getDeliveryOrders ,getDeliveryCollectInfo,completeDeliveryPayment,deliveryCharge} from "../controller/con-delievry.js";
import  {toggleAvailabilityofproducts} from "../controller/con-avalibility-toogle.js"
import {
  validateAddItemToAdminCart,
  validateAddItemToEmployeeCart,
  validateAddItemToGuestCart,
  validatePlaceCashOrder,
  validatePlaceOnlineOrder,
  validateDownloadBill,
  validateRemoveProductFromAdminCart,
  validateRemoveProductFromEmployeeCart,
  validateGetOrderHistory,
  validateGetOrderById,
  validateGetCategoriesForAdmin,
  validateGetProductsForAdmin,
  validateGetProductVariantsForAdmin,
  validateGetCategoriesForBranch,
  validateGetProductsForBranch,
  validateGetProductVariantsForBranch,
  validateGetCategoriesForGuest,
  validateGetProductsForGuest,
  validateGuestPickupPlaceOrder,
  validateGetDataByQrCode,
  validateGetPendingOrders,
  validateOrderItemComplete,
  validateUpdateAdminCartQuantity,
  validateUpdateEmployeeCartQuantity,
  validateUpdateGuestCartQuantity,
  validateCancelPayment,
  validateGetCashOrderStatus,
  validateCheckPaymentStatus,
  validateGetPrintingData,
  validateGetPaymentSDKData
} from "../Validation/val-order.js";

// Import rate limiters
import {
  criticalRateLimiter,
  strictRateLimiter,
  moderateRateLimiter,
  standardRateLimiter,
  relaxedRateLimiter,
  guestRateLimiter
} from "../rateLimiter/rate-orders.js";

const router = express.Router();

/*///////////////////////////////////////////////////////////////////////////////////////                                                                                 
//                 A D M I N   
//////////////////////////////////////////////////////////////////////////////////////// */

// Fetch Menu - relaxed (high frequency reads)
router.post("/admin/getcategory", relaxedRateLimiter,verifyCSRF, verifyAdminJWT,  validateGetCategoriesForAdmin, getCategoriesForAdminToCreateOrder);
router.get("/admin/getproducts/:categoryId", relaxedRateLimiter,  verifyCSRF,verifyAdminJWT, validateGetProductsForAdmin, getProductsForAdminToCreateOrder);
router.get("/admin/getsvarient/:productId", relaxedRateLimiter, verifyCSRF, verifyAdminJWT, validateGetProductVariantsForAdmin, getProductVariantsForAdminToCreateOrder);

// Fetch Cart - relaxed
router.post("/admin/getcart", relaxedRateLimiter,verifyCSRF, verifyAdminJWT,  getAdminCart);
router.post("/admin/gettablecart", relaxedRateLimiter,verifyCSRF, verifyAdminJWT, getTableCart);

// Add Item To Cart - moderate
router.post("/admin/additemtocart", moderateRateLimiter, verifyCSRF,verifyAdminJWT,  validateAddItemToAdminCart, addItemToAdminCart);
router.post("/admin/addItemtotablecart", moderateRateLimiter, verifyCSRF,verifyAdminJWT,   addItemToTableCart);

// Quantity Update from cart - moderate
router.post("/admin/updatequantity", relaxedRateLimiter,verifyCSRF, verifyAdminJWT,  validateUpdateAdminCartQuantity, updateAdminCartQuantity);
router.post("/admin/updatetableitemquantity", relaxedRateLimiter,verifyCSRF, verifyAdminJWT,  updateTableCartQuantity );


// Delete From Cart - strict
router.delete("/admin/deleteproduct", strictRateLimiter,verifyCSRF, verifyAdminJWT,  validateRemoveProductFromAdminCart, removeProductFromAdminCart);
router.delete("/admin/deletetableproduct", strictRateLimiter,verifyCSRF, verifyAdminJWT, removeProductFromTableCart );

//-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Live Kitchen Order - standard
router.get("/kitchen/:branchId", standardRateLimiter, verifyCSRF, verifyAdminJWT, validateGetPendingOrders, getPendingOrders);
router.post("/kitchen/itemcomplete", standardRateLimiter, verifyCSRF, verifyAdminJWT,  orderItemComplete);
//-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// Fetch Order History - standard
router.post("/orderHistory", standardRateLimiter, verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateGetOrderHistory, getOrderHistory);   
router.get("/:orderId", standardRateLimiter, verifyCSRF, verifyAdminJWT, validateGetOrderById, getOrderById); 

//Fetch dining table stauss
router.post("/diningtablestatus", standardRateLimiter, verifyCSRF, verifyAdminJWT,  fetchDiningTablesStatus); 

router.get("/delivery-orders/:branchId",  getDeliveryOrders);
router.post("/delivery-collect-info", getDeliveryCollectInfo);
router.post("/delivery-complete-payment", completeDeliveryPayment);
router.post('/delivery-charge', deliveryCharge);

router.patch("/toggle-availability", toggleAvailabilityofproducts );
/*///////////////////////////////////////////////////////////////////////////////////////                                                                                                                                                                  
//                 S T A F F   
//////////////////////////////////////////////////////////////////////////////////////// */

// Fetch Menu - relaxed
router.post("/employee/getcategory", relaxedRateLimiter, verifyCSRF, verifyEmployee, validateGetCategoriesForBranch, getCategoriesForBranchToCreateOrder);
router.get("/employee/getproducts/:categoryId", relaxedRateLimiter, verifyCSRF, verifyEmployee, validateGetProductsForBranch, getProductsForBranchToCreateOrder);
router.get("/employee/getsvarient/:productId", relaxedRateLimiter, verifyCSRF, verifyEmployee, validateGetProductVariantsForBranch, getProductVariantsForBranchToCreateOrder);

// Fetch Cart - relaxed
router.get("/employee/getcart", relaxedRateLimiter, verifyCSRF, verifyEmployee, getEmployeeCart);

// Add Item To Cart - moderate
router.post("/employee/additemtocart", moderateRateLimiter, verifyCSRF, verifyEmployee, validateAddItemToEmployeeCart, addItemToEmployeeCart);

// Quantity Update from cart - moderate
router.post("/employee/updatequantity", moderateRateLimiter,  verifyEmployee, validateUpdateEmployeeCartQuantity, updateEmployeeCartQuantity);

// Delete From Cart - strict
router.delete("/employee/deleteproduct", strictRateLimiter, verifyCSRF, verifyEmployee, validateRemoveProductFromEmployeeCart, removeProductFromEmployeeCart);

//-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Live Kitchen Order - standard
router.get("/employee/kitchen/:branchId",verifyCSRF, standardRateLimiter, verifyAdminEmployeeToken, validateGetPendingOrders, getPendingOrders);
router.post("/employee/kitchen/itemcomplete", verifyCSRF,standardRateLimiter, verifyAdminEmployeeToken, validateOrderItemComplete, orderItemComplete);
//-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
//           G U E S T  
//////////////////////////////////////////////////////////////////////////////////////// */

// QR Finder - guest rate limiter
router.post("/getDataByQrCode", guestRateLimiter, validateGetDataByQrCode, getDataByQrCode);

// Fetch Menu - guest rate limiter
router.post("/guest/getcategory", guestRateLimiter, validateGetCategoriesForGuest, getCategoryForGuest);
router.get("/guest/getProducts/:categoryId", guestRateLimiter, validateGetProductsForGuest, getProductsforGuest);

// Fetch Cart - guest rate limiter
router.get("/guest/getcart", guestRateLimiter, fetchGuestCart);

// Add Item To Cart - guest rate limiter
router.post("/guest/addtocart", guestRateLimiter, validateAddItemToGuestCart, addItemToGuestCartsss);

// Quantity Update from cart - guest rate limiter
router.post("/guest/updatequantity", guestRateLimiter, verifyGuestCart, validateUpdateGuestCartQuantity, updateGuestCartQuantity);

// Delete From Cart - guest rate limiter
router.delete("/guest/deleteproduct", guestRateLimiter, verifyGuestCart, removeProductFromGuestCart);

/*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
//         C O M M O N 
//////////////////////////////////////////////////////////////////////////////////////// */

// SDK & Payment operations - critical (lowest rate limit)
router.post("/getsdk", criticalRateLimiter, verifyCollabToken, validateGetPaymentSDKData, getPaymentSDKData);
router.post("/onlineorderstatus", criticalRateLimiter, verifyCollabToken, validateCheckPaymentStatus, checkPaymentStatus);
router.post("/cancel", criticalRateLimiter, verifyCollabToken, validateCancelPayment, cancelPayment);

// Cash order status - standard
router.get("/cashorderstatus/:orderId", standardRateLimiter, verifyAdminEmployeeToken, validateGetCashOrderStatus, getCashOrderStatus);
router.get("/guestOrderStatus/:orderId", standardRateLimiter, verifyGuestCart, validateGetCashOrderStatus, getGuestOrderStatus);

// Printing data - standard
router.post("/printingdata", standardRateLimiter,verifyCSRF, verifyAdminEmployeeToken, validateGetPrintingData, getPrintingData);

/*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
//         U N I V E R S A L
//////////////////////////////////////////////////////////////////////////////////////// */

// Order placement - critical (most important to protect)
router.post("/placeorder/cash", criticalRateLimiter, verifyUser, validatePlaceCashOrder, placeCashOrder);
router.post("/placeorder/online", criticalRateLimiter, unwrapGuestPayload, verifyUser, validatePlaceOnlineOrder, placeOnlineOrder);

// Guest order placement - critical
router.post("/guest/Placeorder", criticalRateLimiter, verifyGuestCart, validateGuestPickupPlaceOrder, guestPickupPlaceOrder);

// Bill download - standard
router.get('/download-bill/:id', standardRateLimiter, validateDownloadBill, downloadBill);

export default router;





// import express from "express";
// import { verifyAdminJWT } from "../middleware/verifyJWT.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import { verifyUser } from "../middleware/verifyCreate-Order-Call.js";
// import { verifyGuestCart } from "../middleware/verifyGuesttoken.js";
// import { getCategoriesForAdminToCreateOrder,getProductsForAdminToCreateOrder,getProductVariantsForAdminToCreateOrder,getCategoriesForemployee,getCategoryForGuest,getProductsforGuest,getCategoriesForBranchToCreateOrder,getProductsForBranchToCreateOrder,getProductVariantsForBranchToCreateOrder} from "../controller/con-fetch-menu.js";
// import { addItemToAdminCart,addItemToEmployeeCart,addItemToGuestCartsss } from "../controller/con-add-item-to-cart.js";
// import { getAdminCart,getEmployeeCart,fetchGuestCart } from "../controller/con-fecth-cart.js";
// import { updateAdminCartQuantity,updateEmployeeCartQuantity,updateGuestCartQuantity } from "../controller/con-quanity-update-from-cart.js";
// import { removeProductFromAdminCart,removeProductFromEmployeeCart,removeProductFromGuestCart } from "../controller/con-delete-from-cart.js";
// import { getDataByQrCode } from "../controller/con-qr-finder.js";
// import{unwrapGuestPayload } from "../helper-funtion/unwrapper-of-guest-cart.js";
// import { getPendingOrders,orderItemComplete } from "../controller/con-live-kitchen-order.js";
// import { guestPickupPlaceOrder } from "../controller/con-guestCartInfoMaker.js";
// import {getOrderHistory,getOrderById} from "../controller/con-fetch-orderHistory.js"
// import{verifyBranchOwnership} from "../middleware/verifyOwnership.js"
// import { verifyCSRF } from "../middleware/verifyCSRF.js";
// import { downloadBill } from '../controller/con-bill-downloader.js'
// import { placeCashOrder } from "../controller/con-createOrder-cash.js";
// import { placeOnlineOrder } from "../controller/con-createOrder-online.js";
// import { verifyCollabToken } from "../middleware/verifyCollabToken.js";
// import { verifyAdminEmployeeToken } from "../middleware/verifyadminEmployeeToken.js";
// import { checkPaymentStatus } from "../controller-Payment/con-check-razorpay-status.js";
// import { cancelPayment } from "../controller-Payment/con-cancel-razorpay-status.js";
// import { getPrintingData } from "../controller-Payment/con-printing-bill-data.js";
// import { getCashOrderStatus } from "../controller-Payment/con-cash-order-staus.js";
// import { getPaymentSDKData } from "../controller-Payment/con-razorpay-sdk-data.js";
// import {
//   validateAddItemToAdminCart,
//   validateAddItemToEmployeeCart,
//   validateAddItemToGuestCart,
//   validatePlaceCashOrder,
//   validatePlaceOnlineOrder,
//   validateDownloadBill,
//   validateRemoveProductFromAdminCart,
//   validateRemoveProductFromEmployeeCart,
//   validateGetOrderHistory,
//   validateGetOrderById,
//   validateGetCategoriesForAdmin,
//   validateGetProductsForAdmin,
//   validateGetProductVariantsForAdmin,
//   validateGetCategoriesForBranch,
//   validateGetProductsForBranch,
//   validateGetProductVariantsForBranch,
//   validateGetCategoriesForGuest,
//   validateGetProductsForGuest,
//   validateGuestPickupPlaceOrder,
//   validateGetDataByQrCode,
//   validateGetPendingOrders,
//   validateOrderItemComplete,
//   validateUpdateAdminCartQuantity,
//   validateUpdateEmployeeCartQuantity,
//   validateUpdateGuestCartQuantity,
//   validateCancelPayment,
//   validateGetCashOrderStatus,
//   validateCheckPaymentStatus,
//   validateGetPrintingData,
//   validateGetPaymentSDKData
// } from "../Validation/val-order.js";
// const router = express.Router();
// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                 
// //                 A D M I N   
// //////////////////////////////////////////////////////////////////////////////////////// */

// // Fetch Menu
// router.post( "/admin/getcategory",verifyAdminJWT,verifyCSRF, validateGetCategoriesForAdmin, getCategoriesForAdminToCreateOrder);
// router.get("/admin/getproducts/:categoryId",verifyAdminJWT,verifyCSRF, validateGetProductsForAdmin, getProductsForAdminToCreateOrder);
// router.get("/admin/getsvarient/:productId",verifyAdminJWT,verifyCSRF, validateGetProductVariantsForAdmin, getProductVariantsForAdminToCreateOrder);

// // Fetch Cart
// router.get("/admin/getcart", verifyAdminJWT,verifyCSRF , getAdminCart);

// // Add Item To Cart
// router.post("/admin/additemtocart",verifyAdminJWT,verifyCSRF, validateAddItemToAdminCart, addItemToAdminCart);

// // Quanatity Update from cart 
// router.post( "/admin/updatequantity",verifyAdminJWT,verifyCSRF, validateUpdateAdminCartQuantity, updateAdminCartQuantity);

// // Delete Form Cart
// router.delete( "/admin/deleteproduct",verifyAdminJWT,verifyCSRF, validateRemoveProductFromAdminCart, removeProductFromAdminCart);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// // Live Kitchen Order
// router.get ("/kitchen/:branchId",verifyCSRF,verifyAdminJWT, validateGetPendingOrders, getPendingOrders);
// router.post("/kitchen/itemcomplete",verifyCSRF,verifyAdminJWT, validateOrderItemComplete, orderItemComplete);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// // Fetch Order History
// router.post("/orderHistory",verifyCSRF, verifyAdminJWT, verifyBranchOwnership, validateGetOrderHistory, getOrderHistory);   
// router.get("/:orderId",verifyCSRF, verifyAdminJWT, validateGetOrderById, getOrderById); 


// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                                                                                                  
// //                 S T A F F   
// //////////////////////////////////////////////////////////////////////////////////////// */

// // Fetch Menu
// router.post( "/employee/getcategory",verifyCSRF,verifyEmployee, validateGetCategoriesForBranch, getCategoriesForBranchToCreateOrder);
// router.get("/employee/getproducts/:categoryId",verifyCSRF,verifyEmployee, validateGetProductsForBranch, getProductsForBranchToCreateOrder);
// router.get("/employee/getsvarient/:productId",verifyCSRF,verifyEmployee, validateGetProductVariantsForBranch, getProductVariantsForBranchToCreateOrder);

// // Fetch Cart
// router.get("/employee/getcart",verifyCSRF , verifyEmployee, getEmployeeCart );

// // Add Item To Cart
// router.post("/employee/additemtocart",verifyCSRF, verifyEmployee, validateAddItemToEmployeeCart, addItemToEmployeeCart);

// // Quanatity Update from cart 
// router.post( "/employee/updatequantity",verifyCSRF, verifyEmployee, validateUpdateEmployeeCartQuantity, updateEmployeeCartQuantity);

// // Delete Form Cart
// router.delete( "/employee/deleteproduct",verifyCSRF, verifyEmployee, validateRemoveProductFromEmployeeCart, removeProductFromEmployeeCart);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// // Live Kitchen Order
// router.get ("/employee/kitchen/:branchId",verifyAdminEmployeeToken, validateGetPendingOrders, getPendingOrders);
// router.post("/employee/kitchen/itemcomplete",verifyAdminEmployeeToken, validateOrderItemComplete, orderItemComplete);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
// //           G U E S T  
// //////////////////////////////////////////////////////////////////////////////////////// */

// // Qr Finder
// router.post("/getDataByQrCode", validateGetDataByQrCode, getDataByQrCode);

// // Fetch Menu
// router.post( "/guest/getcategory", validateGetCategoriesForGuest, getCategoryForGuest);
// router.get("/guest/getProducts/:categoryId", validateGetProductsForGuest, getProductsforGuest);

// // Fetch Cart
// router.get("/guest/getcart", fetchGuestCart);

// // Add Item To Cart
// router.post( "/guest/addtocart", validateAddItemToGuestCart, addItemToGuestCartsss);

// // Quanatity Update from cart 
// router.post("/guest/updatequantity",verifyGuestCart, validateUpdateGuestCartQuantity, updateGuestCartQuantity);
// // Delete Form Cart
// router.delete( "/guest/deleteproduct", verifyGuestCart,validateRemoveProductFromEmployeeCart,  removeProductFromGuestCart);
// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
// //         C O M M O N 
// //////////////////////////////////////////////////////////////////////////////////////// */

// // to get sdk open data
// router.post("/getsdk",verifyCollabToken, validateGetPaymentSDKData, getPaymentSDKData );
// // online ka order save hua ya nhi 
// router.post("/onlineorderstatus",verifyCollabToken, validateCheckPaymentStatus, checkPaymentStatus);
// // agar request cancel hua
// router.post("/paymentcancel",verifyCollabToken, validateCancelPayment, cancelPayment);

// // cash ka order save hua ya nhi 
// router.get("/cashorderstatus/:orderId",verifyAdminEmployeeToken, validateGetCashOrderStatus, getCashOrderStatus);

// //  request  to get data k bill print kar sake
// router.post("/printingdata",verifyAdminEmployeeToken, validateGetPrintingData, getPrintingData);

// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
// //         U N I V E R S A L
// //////////////////////////////////////////////////////////////////////////////////////// */


// router.post("/placeorder/cash", verifyUser, validatePlaceCashOrder, placeCashOrder);
// router.post("/placeorder/online", verifyUser, validatePlaceOnlineOrder, placeOnlineOrder);
// // Guest Cart Info Maker( to place order via universal place order)
// router.post("/guest/Placeorder",verifyGuestCart, validateGuestPickupPlaceOrder, guestPickupPlaceOrder);

// // ye to universal h bill download akrne k liye
// router.get('/download-bill/:id', validateDownloadBill, downloadBill);







// export default router;






























// import express from "express";
// import { verifyAdminJWT } from "../middleware/verifyJWT.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import { verifyUser } from "../middleware/verifyCreate-Order-Call.js";
// import { verifyGuestCart } from "../middleware/verifyGuesttoken.js";
// import { getCategoriesForAdminToCreateOrder,getProductsForAdminToCreateOrder,getProductVariantsForAdminToCreateOrder,getCategoriesForemployee,getCategoryForGuest,getProductsforGuest,getCategoriesForBranchToCreateOrder,getProductsForBranchToCreateOrder,getProductVariantsForBranchToCreateOrder} from "../controller/con-fetch-menu.js";
// import { addItemToAdminCart,addItemToEmployeeCart,addItemToGuestCartsss } from "../controller/con-add-item-to-cart.js";
// import { getAdminCart,getEmployeeCart,fetchGuestCart } from "../controller/con-fecth-cart.js";
// import { updateAdminCartQuantity,updateEmployeeCartQuantity,updateGuestCartQuantity } from "../controller/con-quanity-update-from-cart.js";
// import { removeProductFromAdminCart,removeProductFromEmployeeCart } from "../controller/con-delete-from-cart.js";
// import { getDataByQrCode } from "../controller/con-qr-finder.js";

// import { getPendingOrders,orderItemComplete } from "../controller/con-live-kitchen-order.js";
// import { guestPickupPlaceOrder } from "../controller/con-guestCartInfoMaker.js";
// import {getOrderHistory,getOrderById} from "../controller/con-fetch-orderHistory.js"
// import{verifyBranchOwnership} from "../middleware/verifyOwnership.js"
// import { verifyCSRF } from "../middleware/verifyCSRF.js";
// import { downloadBill } from '../controller/con-bill-downloader.js'
// import { placeCashOrder } from "../controller/con-createOrder-cash.js";
// import { placeOnlineOrder } from "../controller/con-createOrder-online.js";
// import { verifyCollabToken } from "../middleware/verifyCollabToken.js";
// import { verifyAdminEmployeeToken } from "../middleware/verifyadminEmployeeToken.js";
// import { checkPaymentStatus } from "../controller-Payment/con-check-razorpay-status.js";
// import { cancelPayment } from "../controller-Payment/con-cancel-razorpay-status.js";
// import { getPrintingData } from "../controller-Payment/con-printing-bill-data.js";
// import { getCashOrderStatus } from "../controller-Payment/con-cash-order-staus.js";
// import { getPaymentSDKData } from "../controller-Payment/con-razorpay-sdk-data.js";
// const router = express.Router();
// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                 
// //                 A D M I N   
// //////////////////////////////////////////////////////////////////////////////////////// */

// // Fetch Menu
// router.post( "/admin/getcategory",verifyAdminJWT,verifyCSRF , getCategoriesForAdminToCreateOrder);
// router.get("/admin/getproducts/:categoryId",verifyAdminJWT,verifyCSRF , getProductsForAdminToCreateOrder);
// router.get("/admin/getsvarient/:productId",verifyAdminJWT,verifyCSRF ,getProductVariantsForAdminToCreateOrder);

// // Fetch Cart
// router.get("/admin/getcart", verifyAdminJWT,verifyCSRF , getAdminCart);

// // Add Item To Cart
// router.post("/admin/additemtocart",verifyAdminJWT,verifyCSRF , addItemToAdminCart);

// // Quanatity Update from cart 
// router.post( "/admin/updatequantity",verifyAdminJWT,verifyCSRF , updateAdminCartQuantity);

// // Delete Form Cart
// router.delete( "/admin/deleteproduct",verifyAdminJWT,verifyCSRF , removeProductFromAdminCart);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// // Live Kitchen Order
// router.get ("/kitchen/:branchId",verifyCSRF ,verifyAdminJWT, getPendingOrders);
// router.post("/kitchen/itemcomplete",verifyCSRF ,verifyAdminJWT, orderItemComplete);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// // Fetch Order History
// router.post("/orderHistory",verifyCSRF , verifyAdminJWT ,verifyBranchOwnership,getOrderHistory);   
// router.get("/:orderId",verifyCSRF , verifyAdminJWT,getOrderById); 


// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                                                                                                  
// //                 S T A F F   
// //////////////////////////////////////////////////////////////////////////////////////// */

// // Fetch Menu
// router.post( "/employee/getcategory",verifyCSRF ,verifyEmployee,getCategoriesForBranchToCreateOrder);
// router.get("/employee/getproducts/:categoryId",verifyCSRF ,verifyEmployee,getProductsForBranchToCreateOrder);
// router.get("/employee/getsvarient/:productId",verifyCSRF ,verifyEmployee,getProductVariantsForBranchToCreateOrder);

// // Fetch Cart
// router.get("/employee/getcart",verifyCSRF , verifyEmployee, getEmployeeCart );

// // Add Item To Cart
// router.post("/employee/additemtocart",verifyCSRF , verifyEmployee,addItemToEmployeeCart);

// // Quanatity Update from cart 
// router.post( "/employee/updatequantity",verifyCSRF , verifyEmployee,updateEmployeeCartQuantity);

// // Delete Form Cart
// router.delete( "/employee/deleteproduct",verifyCSRF , verifyEmployee,removeProductFromEmployeeCart);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// // Live Kitchen Order
// router.get ("/employee/kitchen/:branchId",verifyAdminEmployeeToken, getPendingOrders);
// router.post("/employee/kitchen/itemcomplete",verifyAdminEmployeeToken , orderItemComplete);
// //-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
// //           G U E S T  
// //////////////////////////////////////////////////////////////////////////////////////// */

// // Qr Finder
// router.post("/getDataByQrCode", getDataByQrCode);

// // Fetch Menu
// router.post( "/guest/getcategory",getCategoryForGuest);
// router.get("/guest/getProducts/:categoryId", getProductsforGuest);

// // Fetch Cart
// router.get("/guest/getcart", fetchGuestCart);

// // Add Item To Cart
// router.post( "/guest/addtocart",addItemToGuestCartsss);

// // Quanatity Update from cart 
// router.post("/guest/updatequantity",verifyGuestCart, updateGuestCartQuantity);
// // Delete Form Cart

// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
// //         C O M M O N 
// //////////////////////////////////////////////////////////////////////////////////////// */

// // to get sdk open data
// router.post("/getsdk",verifyCollabToken, getPaymentSDKData );
// // online ka order save hua ya nhi 
// router.post("/onlineorderstatus",verifyCollabToken, checkPaymentStatus);
// // agar request cancel hua
// router.post("/paymentcancel",verifyCollabToken, cancelPayment);

// // cash ka order save hua ya nhi 
// router.get("/cashorderstatus/:orderId",verifyAdminEmployeeToken, getCashOrderStatus);

// //  request  to get data k bill print kar sake
// router.post("/swift-go/admin/printing-data",verifyAdminEmployeeToken, getPrintingData);

// /*///////////////////////////////////////////////////////////////////////////////////////                                                                                  
// //         U N I V E R S A L
// //////////////////////////////////////////////////////////////////////////////////////// */


// router.post("/placeorder/cash", verifyUser, placeCashOrder);
// router.post("/placeorder/online", verifyUser, placeOnlineOrder );
// // Guest Cart Info Maker( to place order via universal place order)
// router.post("/guest/Placeorder",verifyGuestCart, guestPickupPlaceOrder );

// // ye to universal h bill download akrne k liye
// router.get('/download-bill/:id', downloadBill);







// export default router;
