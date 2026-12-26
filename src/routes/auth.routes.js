const express = require("express");
const { rateLimit } = require("express-rate-limit");
const controller = require("../controllers/auth.controller");
const validate = require("../middleware/validate");
const authenticate = require("../middleware/authenticate");
const schemas = require("../validation/auth.schemas");

const router = express.Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, code: "AUTH_RATE_LIMITED", message: "Too many authentication attempts. Try again later." }
});

router.post("/register", authLimiter, validate(schemas.registerSchema), controller.register);
router.post("/verify-email", authLimiter, validate(schemas.tokenSchema), controller.verifyEmail);
router.post("/login", authLimiter, validate(schemas.loginSchema), controller.login);
router.post("/refresh", authLimiter, controller.refresh);
router.post("/logout", controller.logout);
router.post("/logout-all", authenticate, controller.logoutAll);
router.get("/me", authenticate, controller.me);
router.post("/password/forgot", authLimiter, validate(schemas.requestResetSchema), controller.requestPasswordReset);
router.post("/password/reset", authLimiter, validate(schemas.resetPasswordSchema), controller.resetPassword);

module.exports = router;
