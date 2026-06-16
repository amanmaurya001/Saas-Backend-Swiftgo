import jwt from "jsonwebtoken";
import dotenv from "dotenv";

dotenv.config();

// Generate 50 customer IDs matching your database pattern
const generateCustomerIds = () => {
  const customerIds = [];
  const baseUuid = 'ecc7f9e0-8e07-4aa5-a16b-86e5037875';
  
  for (let i = 1; i <= 50; i++) {
    const paddedNumber = i.toString().padStart(2, '0');
    customerIds.push(`${baseUuid}${paddedNumber}`);
  }
  
  return customerIds;
};

// Generate JWT tokens for all customer IDs
const generateTokens = () => {
  const customerIds = generateCustomerIds();
  const tokens = [];
  
  customerIds.forEach((customerId, index) => {
    const token = jwt.sign(
      { customer_id: customerId },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );
    
    tokens.push({
      customer_id: customerId,
      username: `testuser${index + 1}`,
      token: token
    });
  });
  
  return tokens;
};

// Main execution
const tokens = generateTokens();

console.log('✅ Generated 50 JWT tokens\n');
console.log('='.repeat(80));
console.log(JSON.stringify(tokens, null, 2));
console.log('='.repeat(80));
console.log(`\n📊 Total tokens: ${tokens.length}`);