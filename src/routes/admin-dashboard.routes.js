const express = require("express");
const authenticate = require("../middleware/authenticate");
const authorize = require("../middleware/authorize");
const validate = require("../middleware/validate");
const schemas = require("../validation/admin-dashboard.schemas");
const controller = require("../controllers/admin-dashboard.controller");

const router = express.Router();
router.use(authenticate, authorize("ADMIN"));

router.get("/dashboard/overview", controller.overview);
router.get("/analytics/sales", validate(schemas.dateRange, "query"), controller.sales);
router.get("/analytics/top-sellers", validate(schemas.topSellersQuery, "query"), controller.topSellers);
router.get("/orders", validate(schemas.ordersQuery, "query"), controller.orders);
router.get("/payments", validate(schemas.paymentsQuery, "query"), controller.payments);
router.get("/refund-requests", validate(schemas.refundsQuery, "query"), controller.refunds);

module.exports = router;
