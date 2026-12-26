const express = require("express");
const { z } = require("zod");
const authenticate = require("../middleware/authenticate");
const authorize = require("../middleware/authorize");
const validate = require("../middleware/validate");
const controller = require("../controllers/marketplace.controller");
const productController = require("../controllers/product.controller");
const productSchemas = require("../validation/product.schemas");
const schemas = require("../validation/marketplace.schemas");
const AppError = require("../utils/app-error");
const router = express.Router();
const uuidParam = (name) => (req, res, next) => {
  const result = z.string().uuid().safeParse(req.params[name]);
  if (!result.success) return next(new AppError(400, "INVALID_RESOURCE_ID", `${name} must be a valid UUID`));
  return next();
};
router.use(authenticate, authorize("ADMIN"));
router.post("/categories", validate(productSchemas.categoryCreateSchema), productController.createCategory);
router.get("/seller-applications", (req, res, next) => {
  if (req.query.status && !["PENDING", "APPROVED", "REJECTED"].includes(req.query.status)) {
    return next(new AppError(400, "INVALID_APPLICATION_STATUS", "status must be PENDING, APPROVED, or REJECTED"));
  }
  next();
}, controller.listApplications);
router.patch("/seller-applications/:applicationId/review", uuidParam("applicationId"), validate(schemas.reviewSchema), controller.reviewApplication);
router.patch("/sellers/:sellerUserId/status", uuidParam("sellerUserId"), validate(schemas.sellerStatusSchema), controller.changeSellerStatus);
module.exports = router;
