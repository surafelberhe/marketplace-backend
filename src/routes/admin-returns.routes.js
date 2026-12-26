const express = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const schemas = require('../validation/return.schemas');
const controller = require('../controllers/return.controller');

const router = express.Router();
router.use(authenticate, authorize('ADMIN'));
router.get('/', validate(schemas.list, 'query'), controller.adminList);
router.patch('/:returnId/review', validate(schemas.returnParams, 'params'), validate(schemas.review), controller.review);
router.patch('/:returnId/received', validate(schemas.returnParams, 'params'), validate(schemas.receive), controller.received);
router.post('/:returnId/refund', validate(schemas.returnParams, 'params'), validate(schemas.refund), controller.refund);
router.get('/refund-exceptions', validate(schemas.refundExceptionList, 'query'), controller.refundExceptionList);
router.post('/refund-exceptions/:refundId/confirm', validate(schemas.refundParams, 'params'), validate(schemas.refundException), controller.confirmExceptionRefund);
module.exports = router;
