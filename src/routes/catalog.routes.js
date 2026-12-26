const express = require("express");
const { z } = require("zod");
const validate = require("../middleware/validate");
const schemas = require("../validation/product.schemas");
const controller = require("../controllers/catalog.controller");
const AppError = require("../utils/app-error");
const router = express.Router();
router.get("/categories", controller.listCategories);
router.get("/products", validate(schemas.catalogQuerySchema, "query"), controller.listProducts);
router.get("/products/:productId", (req, res, next) => {
  const result = z.string().uuid().safeParse(req.params.productId);
  if (!result.success) return next(new AppError(400, "INVALID_RESOURCE_ID", "productId must be a valid UUID"));
  next();
}, controller.getProduct);
module.exports = router;
