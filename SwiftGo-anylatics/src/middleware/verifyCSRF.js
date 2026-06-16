// // middleware/verify-csrf.js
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
// middleware/verify-csrf.js
export const verifyCSRF = (req, res, next) => {
  console.log("🔹 verifyCSRF middleware called");

  const csrfCookie = req.cookies?._csrf;
  const csrfHeader = req.headers["x-csrf-token"];

  console.log("🔹 CSRF cookie:", csrfCookie);
  console.log("🔹 CSRF header:", csrfHeader);

  // 1. presence check
  if (!csrfCookie || !csrfHeader) {
    console.warn("⚠️ CSRF token missing");
    return res.status(403).json({ error: "CSRF missing" });
  }

  // 2. strict match (double-submit)
  if (csrfCookie !== csrfHeader) {
    console.warn("⚠️ CSRF token mismatch");
    return res.status(403).json({ error: "CSRF mismatch" });
  }

  // 3. origin guard (prod only)
  if (process.env.NODE_ENV === "production") {
    console.log("🔹 Checking origin in production");
    console.log("🔹 Request origin:", req.headers.origin);
    console.log("🔹 Allowed frontend origin:", process.env.FRONTEND_ORIGIN);

    if (req.headers.origin !== process.env.FRONTEND_ORIGIN) {
      console.warn("⚠️ CSRF origin invalid");
      return res.status(403).json({ error: "Invalid origin" });
    }
  }

  console.log("✅ CSRF verification passed");
  next();
};
