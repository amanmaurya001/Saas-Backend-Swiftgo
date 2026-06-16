import { body } from "express-validator";

/**
 * Allow only:
 * letters, numbers, space, comma, hyphen, slash
 */
const SAFE_TEXT_REGEX = /^[a-zA-Z0-9\s,\/\-]+$/;

export const validateCreateAddress = [

  body("customer_id")
    .notEmpty()
    .isUUID()
    .withMessage("Invalid customer_id"),

  body("address_type")
    .optional()
    .isIn(["home", "office"])
    .withMessage("Invalid address type"),

  body("house_no")
    .optional()
    .trim()
    .matches(SAFE_TEXT_REGEX)
    .withMessage("Invalid characters in house_no")
    .isLength({ max: 50 }),

  body("building_name")
    .optional()
    .trim()
    .matches(SAFE_TEXT_REGEX)
    .withMessage("Invalid characters in building_name")
    .isLength({ max: 100 }),

  body("street_name")
    .optional()
    .trim()
    .matches(SAFE_TEXT_REGEX)
    .withMessage("Invalid characters in street_name")
    .isLength({ max: 100 }),

  body("area")
    .notEmpty()
    .trim()
    .matches(SAFE_TEXT_REGEX)
    .withMessage("Invalid characters in area")
    .isLength({ min: 2, max: 100 }),

  body("landmark")
    .optional()
    .trim()
    .matches(SAFE_TEXT_REGEX)
    .withMessage("Invalid characters in landmark")
    .isLength({ max: 150 }),

  body("city")
    .notEmpty()
    .trim()
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage("City must contain only letters")
    .isLength({ min: 2, max: 50 }),

  body("state")
    .notEmpty()
    .trim()
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage("State must contain only letters")
    .isLength({ min: 2, max: 50 }),

  body("pincode")
    .notEmpty()
    .matches(/^[0-9]{6}$/)
    .withMessage("Invalid Indian pincode"),

  body("country")
    .optional()
    .equals("India")
    .withMessage("Invalid country"),

  body("is_default")
    .optional()
    .isBoolean()
];
