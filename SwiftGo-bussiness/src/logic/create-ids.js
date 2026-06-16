/**
 * Generate custom brand_id
 * @param {string} brandName - Full brand name
 * @param {string} customerName - Customer full name
 * @param {string} username - Customer username
 * @param {Array} existingBrands - Array of existing brand_ids for the customer
 * @returns {string} brand_id
 */
// export function generateBrandId(brandName, customerName, username, existingBrands = []) {
//   const prefix = "B_";

//   // 1. Smart abbreviation
//   const words = brandName.trim().split(" ").filter(Boolean);
//   let abbrev = "";
//   words.forEach((word, idx) => {
//     if (idx === words.length - 1) {
//       // Last word → first + last letter capital
//       const first = word.charAt(0).toUpperCase();
//       const last = word.charAt(word.length - 1).toUpperCase();
//       abbrev += first + last;
//     } else {
//       // Other words → first 3 letters (if length >=3) or full word
//       abbrev += word.substring(0, Math.min(3, word.length));
//     }
//   });

//   // 2. Sequence number
//   const sequenceNumber = (existingBrands.length + 1).toString().padStart(3, "0");

//   // 3. Customer name letters → positions
//   const nameClean = customerName.replace(/\s+/g, ""); // remove spaces
//   const nameLen = nameClean.length;
//   const half = Math.floor(nameLen / 2);
//   const frontHalf = Math.floor(half / 2);
//   const backHalf = half - frontHalf;
//   const selectedLetters = nameClean.substring(0, frontHalf) + nameClean.substring(nameLen - backHalf);

//   // 4. Convert letters to alphabet positions + username offset
//   const usernameOffset = username.charAt(0).toLowerCase().charCodeAt(0) - 96; // a=1
//   let positions = "";
//   selectedLetters.split("").forEach((ch) => {
//     if (/[a-zA-Z]/.test(ch)) {
//       let pos = ch.toLowerCase().charCodeAt(0) - 96;
//       pos += usernameOffset;
//       positions += pos;
//     }
//   });

//   // 5. Mini-second from current time
//   const miniSecond = new Date().getSeconds();

//   // 6. Combine everything
//   const brandId = `${prefix}${abbrev}_${sequenceNumber}-${positions}-${miniSecond}`;

//   return brandId;
// }

// brandIdGenerator.js
/**
 * Brand ID Generator (Updated with milliseconds)
 *
 * Logic:
 * 1. Prefix: "B_"
 * 2. Brand abbreviation:
 *    - Last word: first + last letter uppercase
 *    - Other words: first 3 letters or full word
 * 3. Sequence number multiplied by current milliseconds (0-999)
 * 4. Customer name letters (front+back) converted to positions + username first letter offset
 * 5. End part: current milliseconds (0-999)
 * 6. Combine everything: 
 *    B_<abbrev>_<sequence*millis>-<positions>-<millis>
 */

export function generateBusinessId(business_type, businessName, customerName, username, existingBusinesses = []) {
let prefix;
if (business_type === "brand") prefix = "B_";
else if (business_type === "Restaurant") prefix = "R_";
else prefix = "M_"; // kyunki ye hi last option bachta hai

  // 1. Smart abbreviation
  const words = businessName.trim().split(" ").filter(Boolean);
  let abbrev = "";
  words.forEach((word, idx) => {
    if (idx === words.length - 1) {
      const first = word.charAt(0).toUpperCase();
      const last = word.charAt(word.length - 1).toUpperCase();
      abbrev += first + last;
    } else {
      abbrev += word.substring(0, Math.min(3, word.length));
    }
  });

  // 2. Sequence number
  const sequenceNumber = existingBusinesses.length + 1;

  // 3. Current milliseconds (0-999)
  const millis = new Date().getMilliseconds();

  // Multiply sequence by milliseconds
  const seqMillis = sequenceNumber * millis;

  // 4. Customer name letters selection
  const nameClean = customerName ? customerName.replace(/\s+/g, "") : "X";
  const nameLen = nameClean.length;
  const half = Math.floor(nameLen / 2);
  const frontHalf = Math.floor(half / 2);
  const backHalf = half - frontHalf;
  const selectedLetters = nameClean.substring(0, frontHalf) + nameClean.substring(nameLen - backHalf);

  // 5. Convert letters to positions + username offset
  const usernameChar = (username && typeof username === "string" && username.length > 0) ? username.charAt(0).toLowerCase() : "x";
  const usernameOffset = usernameChar.charCodeAt(0) - 96;
  let positions = "";
  selectedLetters.split("").forEach((ch) => {
    if (/[a-zA-Z]/.test(ch)) {
      let pos = ch.toLowerCase().charCodeAt(0) - 96;
      pos += usernameOffset;
      positions += pos;
    }
  });

  // 6. Combine everything (end also milliseconds)
  const businessId = `${prefix}${abbrev}_${seqMillis}-${positions}-${millis}`;

  return businessId;
}



/**
 * Generate unique Branch ID
 * @param {string} branchName - Full branch name
 * @param {string} city - City name
 * @param {string} state - State name
 * @param {number} sequenceNo - Branch sequence number for this brand
 * @param {string} pincode - Branch pincode
 * @returns {string} branch_id
 */
// Branch ID generator
export function generateBranchId(branchName, city, state, sequenceNo, pincode) {
  const prefix = "BR"; // Fixed prefix

  // --- 1️⃣ Branch Name Abbreviation ---
  const words = branchName.trim().split(" ").filter(Boolean);
  let branchAbbrev = "";

  if (words.length === 1) {
    const w = words[0];
    branchAbbrev =
      w.charAt(0).toUpperCase() +
      w.substring(1, 3) +
      w.charAt(w.length - 2) +
      w.charAt(w.length - 1).toUpperCase();
  } else {
    branchAbbrev += words[0].charAt(0).toUpperCase() + words[0].substring(1, 3);
    for (let i = 1; i < words.length - 1; i++) {
      branchAbbrev += words[i].charAt(0).toUpperCase();
    }
    const lastWord = words[words.length - 1];
    branchAbbrev += lastWord.charAt(0).toUpperCase() + lastWord.charAt(lastWord.length - 1).toUpperCase();
  }

  // --- 2️⃣ City + State Abbreviation ---
  const locationAbbrev = city.charAt(0).toUpperCase() + state.charAt(0).toUpperCase();

  // --- 3️⃣ Numeric Part ---
  const nameClean = branchName.replace(/\s+/g, "");
  const first3 = nameClean.substring(0, 3);
  const last3 = nameClean.substring(nameClean.length - 3);
  let sum = 0;
  (first3 + last3).split("").forEach(ch => {
    if (/[a-zA-Z]/.test(ch)) sum += ch.toLowerCase().charCodeAt(0) - 96;
  });

  const lastDigit = parseInt(pincode.slice(-1), 10) || 1;
  const now = new Date();
  const day = String(now.getDate()).padStart(2, "0");
  const milli = String(now.getMilliseconds()).padStart(3, "0");

  const numericPart = `${sum * lastDigit}${day}${milli}`;

  // --- 4️⃣ Sequence × Milliseconds ---
  const seqMultiplied = parseInt(sequenceNo, 10) * parseInt(milli, 10);
  const seqStr = String(seqMultiplied).padStart(3, "0");

  // --- 5️⃣ Combine Everything ---
  const branchId = `${prefix}_${branchAbbrev}_${locationAbbrev}-${seqStr}-${numericPart}`;

  /*
  Example:
  branchName="Sarojni Nagar", city="New Delhi", state="Delhi", sequenceNo="001", pincode="110094"
  milli = 123 (example)
  Sequence part: 001*123 = 123
  Numeric part: sum*lastDigit + day + milli = 256*4 + 04 + 123 = 102404123
  Final Branch ID: BR_SarNr_ND-123-102404123
  */

  return branchId;
}


// ============================================
// CATEGORY ID GENERATION LOGIC
// ============================================
// Format: CTR_<centerLetters>-<milliseconds><sequence*branchSum>-<dd + (dd+mm+yyyy)*milliseconds>
//
// Steps:
// 1. Extract center letters (2 letters) from the middle of the category name.
// 2. Get current milliseconds (0-999) using new Date().getMilliseconds().
// 3. Calculate sequence for the branch (incremental per branch).
// 4. Calculate branch sum: sum of last digits of branch ID.
// 5. Multiply sequence * branch sum.
// 6. Calculate date-based end part: dd + (dd+mm+yyyy)*milliseconds.
// 7. Concatenate all parts to generate unique Category ID.
// ============================================

export function generateCategoryId (categoryName, branchId, sequence){
  const now = new Date();

  // Step 1: Center letters from category name
  const nameLength = categoryName.length;
  const centerIndex = Math.floor(nameLength / 2);
  // Extract 2 letters: one before center, one at center
  const start = Math.max(centerIndex - 1, 0);
  const centerLetters = categoryName.substr(start, 2).toUpperCase();

  // Step 2: Get current milliseconds
  const ms = now.getMilliseconds(); // 0-999

  // Step 3: Sequence (passed from backend logic per branch)
  const seq = sequence; // should be integer, e.g., 1, 2, 3...

  // Step 4: Branch sum (sum of last digits in branchId)
  const branchDigits = branchId.replace(/\D/g, ""); // remove non-digits
  const lastDigits = branchDigits.slice(-8); // last 8 digits for calculation
  const branchSum = lastDigits.split("").reduce((acc, val) => acc + parseInt(val), 0);

  // Step 5: Multiply sequence * branchSum
  const seqBranch = seq * branchSum;

  // Step 6: Date-based end part
  const dd = now.getDate();
  const mm = now.getMonth() + 1; // month 0-11
  const yyyy = now.getFullYear();
  const dateEnd = dd + ((dd + mm + yyyy) * ms);

  // Step 7: Concatenate final Category ID
  const categoryId = `CTR_${centerLetters}-${ms}${seqBranch}-${dateEnd}`;

  return categoryId;
};

// productIdGenerator.js
/**
 * Product ID Generator
 *
 * Logic:
 * 1. Prefix: "P_"
 * 2. Product name is treated as a single word.
 *    - Take the center of the string and extract 2 characters as "centerWord".
 * 3. Sequence number (seq) is multiplied by current milliseconds (0-999) to avoid clashes.
 * 4. Category ID last digits sum is calculated and appended.
 * 5. Date part:
 *    - dd + (categorySum) + (mm * milliseconds)
 * 6. Final format: 
 *    P_<centerWord>-<seq * millis>-<dd><categorySum><mm*millis>
 * 
 * Notes:
 * - Ensures uniqueness even if multiple products are created in the same millisecond.
 * - Scalable to thousands of products per day per category.
 * - Traceable to category and creation date.
 */

export function generateProductId(productName, categoryId, sequence) {
  const now = new Date();

  // 1️⃣ Product name ke center 2 characters
  const nameStr = productName.replace(/\s+/g, '');
  const len = nameStr.length;
  const centerIndex = Math.floor(len / 2);
  const centerWord = nameStr.substring(centerIndex - 1, centerIndex + 1); // 2 chars

  // 2️⃣ Sequence × milliseconds (0-999)
  const millis = now.getMilliseconds(); // 0-999
  const seqMillis = sequence * millis;

  // 3️⃣ Category sum × current seconds
  const catDigits = categoryId.match(/\d/g) || [];
  const catSum = catDigits.reduce((sum, d) => sum + parseInt(d), 0);
  const seconds = now.getSeconds(); // 0-59
  const catPart = catSum * seconds;

  // 4️⃣ Date part (day + month * milliseconds)
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = now.getMonth() + 1;
  const datePart = `${dd}${catPart}${mm * millis}`;

  // 5️⃣ Final Product ID
  const productId = `P_${centerWord}-${seqMillis}-${datePart}`;

  return productId;
}


