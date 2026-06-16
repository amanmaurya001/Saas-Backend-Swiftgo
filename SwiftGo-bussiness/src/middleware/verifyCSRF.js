// middleware/verify-csrf.js
import { log } from '../utility/winston-log-bussiness.js';

export const verifyCSRF = (req, res, next) => {
  const csrfCookie = req.cookies?._csrf;
  const csrfHeader = req.headers["x-csrf-token"];

  // 1. presence check
  if (!csrfCookie || !csrfHeader) {
    log.security('CSRF token missing', { 
      ip: req.ip,
      path: req.path,
      hasCookie: !!csrfCookie,
      hasHeader: !!csrfHeader
    });
    return res.status(403).json({ error: "CSRF missing" });
  }

  // 2. strict match (double-submit)
  if (csrfCookie !== csrfHeader) {
    log.security('CSRF token mismatch', { 
      ip: req.ip,
      path: req.path
    });
    return res.status(403).json({ error: "CSRF mismatch" });
  }

  // 3. origin guard (prod only)
  if (
    process.env.NODE_ENV === "production" &&
    req.headers.origin !== process.env.FRONTEND_ORIGIN
  ) {
    log.security('Invalid origin', { 
      ip: req.ip,
      path: req.path,
      origin: req.headers.origin,
      expected: process.env.FRONTEND_ORIGIN
    });
    return res.status(403).json({ error: "Invalid origin" });
  }

  next();
};