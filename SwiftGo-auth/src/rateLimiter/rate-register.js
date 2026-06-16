import rateLimit from "express-rate-limit";
import logger from "../utility/winston-log-auth.js";

// Registration rate limit - 5 attempts per 15 minutes per IP
export const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: {
    success: false,
    message: "Too many registration attempts. Please try again after 15 minutes."
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Registration rate limit exceeded', {
      ip: req.ip,
      route: req.originalUrl
    });
    res.status(429).json({
      success: false,
      message: "Too many registration attempts. Please try again after 15 minutes."
    });
  }
});

// OTP verification rate limit - 5 attempts per 5 minutes per IP
export const otpVerificationLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 5,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    logger.warn('OTP verification rate limit exceeded', {
      ip: req.ip,
      route: req.originalUrl
    });
    res.status(429).json({
      success: false,
      message: "Too many OTP verification attempts. Please try again after 5 minutes."
    });
  }
});

// OTP resend rate limit - 3 attempts per 10 minutes per IP
export const otpResendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 3,
  handler: (req, res) => {
    logger.warn('OTP resend rate limit exceeded', {
      ip: req.ip,
      route: req.originalUrl
    });
    res.status(429).json({
      success: false,
      message: "Too many OTP resend requests. Please try again after 10 minutes."
    });
  }
});