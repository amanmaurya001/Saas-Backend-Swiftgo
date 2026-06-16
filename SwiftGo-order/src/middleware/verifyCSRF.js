import { log } from "../utility/winston-log-order.js";

export const verifyCSRF = (req, res, next) => {
  const csrfCookie = req.cookies?._csrf;
  const csrfHeader = req.headers["x-csrf-token"];

  // 1. presence check
  if (!csrfCookie || !csrfHeader) {
    log.security("CSRF token missing", { 
      event: "CSRF_MISSING", 
      hasCookie: !!csrfCookie, 
      hasHeader: !!csrfHeader 
    });
    return res.status(403).json({ error: "CSRF missing" });
  }

  // 2. strict match (double-submit)
  if (csrfCookie !== csrfHeader) {
    log.security("CSRF token mismatch", { event: "CSRF_MISMATCH" });
    return res.status(403).json({ error: "CSRF mismatch" });
  }

  // 3. origin guard (prod only)
  if (
    process.env.NODE_ENV === "production" &&
    req.headers.origin !== process.env.FRONTEND_ORIGIN
  ) {
    log.security("Invalid origin", { 
      event: "CSRF_INVALID_ORIGIN", 
      origin: req.headers.origin 
    });
    return res.status(403).json({ error: "Invalid origin" });
  }

  next();
};// // middleware/verify-csrf.js
// export const verifyCSRF = (req, res, next) => {
//   const csrfCookie = req.cookies?._csrf;
//   const csrfHeader = req.headers["x-csrf-token"];

//   // 1. presence check
//   if (!csrfCookie || !csrfHeader) {
//     return res.status(403).json({ error: "CSRF missing" });
//   }

//   // 2. strict match (double-submit)
//   if (csrfCookie !== csrfHeader) {
//     return res.status(403).json({ error: "CSRF mismatch" });
//   }

//   // 3. origin guard (prod only)
//   if (
//     process.env.NODE_ENV === "production" &&
//     req.headers.origin !== process.env.FRONTEND_ORIGIN
//   ) {
//     return res.status(403).json({ error: "Invalid origin" });
//   }

//   next();
// };
