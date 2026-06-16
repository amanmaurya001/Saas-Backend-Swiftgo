import rateLimit from 'express-rate-limit';
import logger from '../utility/winston-log-auth.js';

/********************************************************************
 *                 RATE LIMITERS FOR AUTH ROUTES
 ********************************************************************/

// ─── REGISTRATION ───────────────────────────────────────────────
// POST /api/v1/guest/auth/register
// Strict: prevent spam account creation
export const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Registration', {
      event: 'rate_limit_registration',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many registration attempts. Please wait 15 minutes before trying again.',
      retryAfter: '15 minutes',
    });
  },
});

// ─── OTP VERIFY ──────────────────────────────────────────────────
// POST /api/v1/guest/auth/verify-otp
// Strict: prevent OTP brute-force
export const otpVerifyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - OTP Verify', {
      event: 'rate_limit_otp_verify',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many OTP attempts. Please wait 5 minutes before trying again.',
      retryAfter: '5 minutes',
    });
  },
});

// ─── OTP RESEND ───────────────────────────────────────────────────
// POST /api/v1/guest/auth/resend-otp
// Moderate: prevent OTP resend spam
export const otpResendLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - OTP Resend', {
      event: 'rate_limit_otp_resend',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many OTP resend attempts. Please wait 5 minutes.',
      retryAfter: '5 minutes',
    });
  },
});

// ─── ADMIN LOGIN ─────────────────────────────────────────────────
// POST /api/v1/admin/auth/login
// Strict: prevent brute-force on admin credentials
export const rateLimitLogin = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Admin Login', {
      event: 'rate_limit_admin_login',
      ip: req.ip,
      path: req.path,
      method: req.method,
      username: req.body?.username,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many login attempts. Please wait 15 minutes before trying again.',
      retryAfter: '15 minutes',
    });
  },
});

// ─── STAFF LOGIN ──────────────────────────────────────────────────
// POST /api/v1/staff/auth/login
// Strict: prevent brute-force on staff credentials
export const staffLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Staff Login', {
      event: 'rate_limit_staff_login',
      ip: req.ip,
      path: req.path,
      method: req.method,
      username: req.body?.username,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many login attempts. Please wait 15 minutes before trying again.',
      retryAfter: '15 minutes',
    });
  },
});

// ─── CHANGE PASSWORD ─────────────────────────────────────────────
// POST /api/v1/admin/auth/changePassword
// POST /api/v1/staff/auth/changePassword
// Strict: prevent password brute-force even for authenticated users
export const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Change Password', {
      event: 'rate_limit_change_password',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many password change attempts. Please wait 15 minutes.',
      retryAfter: '15 minutes',
    });
  },
});

// ─── PROFILE READ ─────────────────────────────────────────────────
// GET /api/v1/admin/auth/getuserprofile
// GET /api/v1/admin/auth/getPersonalInfo
// GET /api/v1/admin/auth/getAddresses
// GET /api/v1/staff/auth/getPersonalInfo
// GET /api/v1/staff/auth/getAddresses
// Relaxed: read-only fetch operations
export const profileReadLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Profile Read', {
      event: 'rate_limit_profile_read',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests. Please slow down.',
      retryAfter: '1 minute',
    });
  },
});

// ─── PROFILE WRITE ────────────────────────────────────────────────
// PUT /api/v1/admin/auth/update-PersonalInfo
// POST /api/v1/admin/auth/create-addresses
// PUT /api/v1/staff/auth/update-PersonalInfo
// POST /api/v1/staff/auth/create-address
// PUT /api/v1/staff/auth/update-address
// Moderate: write/update operations
export const profileWriteLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Profile Write', {
      event: 'rate_limit_profile_write',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many update requests. Please slow down.',
      retryAfter: '1 minute',
    });
  },
});

// ─── REDUX STATE REFRESH ──────────────────────────────────────────
// GET /api/v1/admin/auth/updateReduxAdmin
// GET /api/v1/staff/auth/updateReduxBranch
// Standard: called on page load/refresh
export const reduxRefreshLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded - Redux Refresh', {
      event: 'rate_limit_redux_refresh',
      ip: req.ip,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      success: false,
      message: 'Too many requests. Please try again shortly.',
      retryAfter: '1 minute',
    });
  },
});

export default {
  registrationLimiter,
  otpVerifyLimiter,
  otpResendLimiter,
  rateLimitLogin,
  staffLoginLimiter,
  changePasswordLimiter,
  profileReadLimiter,
  profileWriteLimiter,
  reduxRefreshLimiter,
};