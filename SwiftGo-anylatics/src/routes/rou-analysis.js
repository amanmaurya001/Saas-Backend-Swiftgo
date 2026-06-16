import express from "express";
import { verifyBranchOwnership } from "../middleware/verifyOwnership.js";
import { verifyAdminJWT } from "../middleware/verifyJWT.js";
import { verifyCSRF } from "../middleware/verifyCSRF.js";
import { getTodayStatsByCustomer } from "../controller/con-analysis.js";
import { getOrdersPerCategory,getAllAboutProducts,getAllAboutVariants,getOverviewAnalytics,getTop20Combos } from "../controller/con-analysis.js";
import {
  validateTodayStats,
  validateOrdersPerCategory,
  validateAllAboutProducts,
  validateAllAboutVariants,
  validateOverviewAnalytics,
  validateTop20Combos
} from '../Validation/val-analysis.js';
import {
  rateLimitTodayStats,
  rateLimitOrdersPerCategory,
  rateLimitAllAboutProducts,
  rateLimitAllAboutVariants,
  rateLimitOverviewAnalytics,
  rateLimitTop20Combos,
  globalAnalyticsRateLimit,
  ipBasedRateLimit
} from '../rateLimiter/rate-analytics.js';
const router = express.Router();
router.use(ipBasedRateLimit);

router.post("/analytics/getTodayStatsByCustomer", rateLimitTodayStats,        verifyAdminJWT, validateTodayStats,        verifyBranchOwnership, verifyCSRF, getTodayStatsByCustomer);
router.post("/analytics/get-branch-overview",     rateLimitOverviewAnalytics, verifyAdminJWT, validateOverviewAnalytics, verifyBranchOwnership, verifyCSRF, getOverviewAnalytics);
router.post("/analytics/get-order-per-category",  rateLimitOrdersPerCategory, verifyAdminJWT, validateOrdersPerCategory, verifyBranchOwnership, verifyCSRF, getOrdersPerCategory);
router.post("/analytics/getAllAboutproducts",     rateLimitAllAboutProducts,  verifyAdminJWT, validateAllAboutProducts,  verifyBranchOwnership, verifyCSRF ,getAllAboutProducts);
router.post("/analytics/getAllAboutVariants",     rateLimitAllAboutVariants,  verifyAdminJWT, validateAllAboutVariants,  verifyBranchOwnership, verifyCSRF, getAllAboutVariants);
router.post("/analytics/get-top-combos",          rateLimitTop20Combos,       verifyAdminJWT, validateTop20Combos,       verifyBranchOwnership, verifyCSRF, getTop20Combos);

export default router;