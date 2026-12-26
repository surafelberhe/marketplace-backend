const express = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const controller = require('../controllers/payment.controller');
const schemas = require('../validation/payment.schemas');
const AppError = require('../utils/app-error');
const router = express.Router();

// Public provider callback. The app mounts express.raw() before express.json() for this path.
router.post('/webhooks/:providerCode', (req, res, next) => {
  const parsed = schemas.webhookParams.safeParse(req.params);
  if (!parsed.success) return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid payment provider code'));
  req.validated = { params: parsed.data };
  return controller.webhook(req, res, next);
});

router.use(authenticate, authorize('CUSTOMER'));
router.post('/orders/:orderId/payments', validate(schemas.orderParams, 'params'), (req, res, next) => {
  const parsed = schemas.idempotencyHeader.safeParse(req.get('Idempotency-Key'));
  if (!parsed.success) return next(new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required'));
  req.validated.idempotencyKey = parsed.data;
  return controller.createIntent(req, res, next);
});
router.get('/orders/:orderId/payments', validate(schemas.orderParams, 'params'), controller.listPayments);
module.exports = router;
