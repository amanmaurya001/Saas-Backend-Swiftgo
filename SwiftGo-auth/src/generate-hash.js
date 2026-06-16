import bcrypt from "bcrypt";

const password = "@manMaury@0143";
const hash = await bcrypt.hash(password, 10);
console.log("Hash:", hash);