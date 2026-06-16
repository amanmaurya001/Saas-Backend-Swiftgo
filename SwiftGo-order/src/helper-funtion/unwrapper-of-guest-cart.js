export const unwrapGuestPayload = (req, res, next) => {
  console.log("🔍 UNWRAPPER HIT - Before:", JSON.stringify(req.body, null, 2));
  
  if (req.body?.body && req.body?.user) {
    req.user = req.body.user;
    req.body = req.body.body;
    console.log("✅ UNWRAPPED - After:", JSON.stringify(req.body, null, 2));
  } else {
    console.log("⏭️ SKIPPED - No nested structure");
  }
  
  next();
};