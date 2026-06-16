import express from "express";
import { loginAdmin, staffLogin, updateReduxAdmin, changePassword, updateReduxBranch, staffLogout, logoutAdmin } from "../controller/con-auth.js";
import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
import { verifyAdminJWT } from "../middleware/verifyJWT.js";
import { verifyBranchStaff } from "../middleware/verifyBranchStaff.js";
import { getAdminUserProfile, getAdminPersonalInfo, updateAdminPersonalInfo, getAdminAddresses, createAdminAddress } from "../controller/con-profile.js";
import { changeStaffPassword, getStaffPersonalInfo, updateStaffPersonalInfo, getStaffAddress, createStaffAddress, updateStaffAddress } from "../controller/con-profile.js";
import { registerNewuser, verifyOtp, resendOtp } from "../controller/con-register.js";
import { verifyCSRF } from "../middleware/verifyCSRF.js";

// ─── Rate Limiters ────────────────────────────────────────────────
import {
  registrationLimiter,
  otpVerifyLimiter,
  otpResendLimiter,
  rateLimitLogin,
  staffLoginLimiter,
  changePasswordLimiter,
  profileReadLimiter,
  profileWriteLimiter,
  reduxRefreshLimiter,
} from "../rateLimiter/rate-authh.js";

// ─── Validators ───────────────────────────────────────────────────
import {
  validateRegisterNewUser,
  validateVerifyOtp,
  validateResendOtp,
  validateLoginAdmin,
  validateStaffLogin,
  validateChangePassword,
  validateChangeStaffPassword,
  validateUpdatePersonalInfo,
  validateCreateAddress,
  validateUpdateAddress,
  validateCreateStaffAddress,
  validateUpdateStaffAddress,
} from "../Validation/val-authh.js";

const router = express.Router();

//////////////////////////////////
// Role - Admin
/////////////////////////////////

// Register
router.post("/register",   registrationLimiter, validateRegisterNewUser,  registerNewuser);
router.post("/verify-otp", otpVerifyLimiter,    validateVerifyOtp,        verifyOtp);
router.post("/resend-otp", otpResendLimiter,    validateResendOtp,        resendOtp);

// Auth
router.post("/admin/login",           rateLimitLogin,                            validateLoginAdmin,   loginAdmin);
router.post("/admin/logout",                                  verifyAdminJWT,                           logoutAdmin);
router.get( "/admin/updateReduxAdmin", reduxRefreshLimiter, verifyAdminJWT,       updateReduxAdmin);

// Profile
router.get( "/admin/getuserprofile",    profileReadLimiter,  verifyAdminJWT, verifyCSRF,                          getAdminUserProfile);
router.get( "/admin/getPersonalInfo",   profileReadLimiter,  verifyAdminJWT, verifyCSRF,                          getAdminPersonalInfo);
router.put( "/admin/update-PersonalInfo",profileWriteLimiter,verifyAdminJWT, verifyCSRF, validateUpdatePersonalInfo, updateAdminPersonalInfo);
router.get( "/admin/getAddresses",      profileReadLimiter,  verifyAdminJWT, verifyCSRF,                          getAdminAddresses);
router.post("/admin/create-addresses",  profileWriteLimiter, verifyAdminJWT, verifyCSRF, validateCreateAddress,     createAdminAddress);
router.post("/admin/changePassword",    changePasswordLimiter,verifyAdminJWT,verifyCSRF,            validateChangePassword,    changePassword);

//////////////////////////////////
// Role - Staff / Branch
/////////////////////////////////

// Auth
router.post("/staff/login",              staffLoginLimiter,                               validateStaffLogin,          staffLogin);
router.post("/staff/logout",                                  verifyEmployee,                                   staffLogout);
router.get( "/staff/updateReduxBranch",  reduxRefreshLimiter, verifyBranchStaff,            updateReduxBranch);

// Profile
router.get( "/staff/getPersonalInfo",    profileReadLimiter,  verifyEmployee,                                      getStaffPersonalInfo);
router.put( "/staff/update-PersonalInfo",profileWriteLimiter, verifyEmployee,               validateUpdatePersonalInfo, updateStaffPersonalInfo);
router.get( "/staff/getAddresses",       profileReadLimiter,  verifyEmployee,                                      getStaffAddress);
router.post("/staff/create-address",     profileWriteLimiter, verifyEmployee,               validateCreateStaffAddress, createStaffAddress);
router.put( "/staff/update-address",     profileWriteLimiter, verifyEmployee,               validateUpdateStaffAddress, updateStaffAddress);
router.post("/staff/changePassword",     changePasswordLimiter,verifyEmployee,              validateChangeStaffPassword,changeStaffPassword);

export default router;



// import express from "express";
// import {  loginAdmin,staffLogin,updateReduxAdmin,changePassword,updateReduxBranch ,staffLogout,logoutAdmin} from "../controller/con-auth.js";
// import { verifyEmployee } from "../middleware/verifyEmplyeeToken.js";
// import { verifyAdminJWT } from "../middleware/verifyJWT.js";
// import { verifyBranchStaff } from "../middleware/verifyBranchStaff.js";
// import { getAdminUserProfile ,getAdminPersonalInfo,updateAdminPersonalInfo,getAdminAddresses,createAdminAddress} from "../controller/con-profile.js";
// import { validateCreateAddress } from "../Validation/val-create-address.js";
// import { changeStaffPassword } from "../controller/con-profile.js";


// import { registerNewuser,verifyOtp} from "../controller/con-register.js";
// import { registrationLimiter } from "../rateLimiter/rate-register.js";
// import { validateRegistration, validateOtpVerification, } from "../Validation/val-registration.js";

// import { rateLimitLogin } from "../rateLimiter/rate-auth.js";
// import { validateLoginRequest } from "../Validation/val-auth.js";
// import { getStaffPersonalInfo ,updateStaffPersonalInfo,getStaffAddress,createStaffAddress,updateStaffAddress} from "../controller/con-profile.js";
// import { verifyCSRF } from "../middleware/verifyCSRF.js";

// import{validateAdminPersonalInfoUpdate,
//     validateAddressCreate,
//     validateStaffUsernameUpdate,
//     validatePasswordChange ,
    
// } from "../Validation/val-profile.js";
// const router = express.Router();

// //////////////////////////////////

// // Role -Admin

// /////////////////////////////////


// //File Name - register
// router.post("/api/v1/guest/auth/register",registrationLimiter,validateRegistration,registerNewuser);
// router.post("/api/v1/guest/auth/verify-otp",  validateOtpVerification, verifyOtp);


// //File Name - auth
// router.post("/api/v1/admin/auth/login",rateLimitLogin ,validateLoginRequest,loginAdmin);
// router.post("/api/v1/admin/auth/logout", verifyAdminJWT , logoutAdmin);
// router.get("/api/v1/admin/auth/updateReduxAdmin",verifyAdminJWT , updateReduxAdmin);


// //File Name - profile
// router.get("/api/v1/admin/auth/getuserprofile",verifyAdminJWT,verifyCSRF , getAdminUserProfile);
// router.get("/api/v1/admin/auth/getPersonalInfo",verifyAdminJWT,verifyCSRF ,getAdminPersonalInfo);

// router.put("/api/v1/admin/auth/update-PersonalInfo",verifyAdminJWT,verifyCSRF ,validateAdminPersonalInfoUpdate,updateAdminPersonalInfo);

// router.get("/api/v1/admin/auth/getAddresses",verifyAdminJWT,verifyCSRF ,getAdminAddresses);

// router.post("/api/v1/admin/auth/create-addresses",verifyAdminJWT,verifyCSRF ,validateAddressCreate,createAdminAddress);
// router.post("/api/v1/admin/auth/changePassword",verifyAdminJWT, validatePasswordChange,changePassword);


// //////////////////////////////////

// // Role -Staff/Branch

// /////////////////////////////////


// //File Name - auth
// router.post("/api/v1/staff/auth/login", staffLogin);
// router.post("/api/v1/staff/auth/logout", verifyEmployee, staffLogout);
// router.get("/api/v1/staff/auth/updateReduxBranch",verifyBranchStaff ,updateReduxBranch);



// //File Name - Profile
// router.get("/api/v1/staff/auth/getPersonalInfo",verifyEmployee ,  getStaffPersonalInfo);
// router.put("/api/v1/staff/auth/update-PersonalInfo",verifyEmployee,  validateStaffUsernameUpdate,updateStaffPersonalInfo);
// router.get("/api/v1/staff/auth/getAddresses",verifyEmployee,getStaffAddress);
// router.post("/api/v1/staff/auth/create-address",verifyEmployee, createStaffAddress);
// router.put("/api/v1/staff/auth/update-address",verifyEmployee, updateStaffAddress);
// router.post("/api/v1/staff/auth/changePassword",verifyEmployee ,changeStaffPassword);






// export default router;