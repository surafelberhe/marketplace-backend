const service = require('../services/payment.service');
async function createIntent(req, res, next) {
  try {
    const attempt = await service.createPaymentIntent(req.auth.userId, req.validated.params.orderId, req.validated.idempotencyKey);
    res.status(201).json({ success: true, message: 'Payment attempt initialized', data: { payment: attempt } });
  } catch (error) { next(error); }
}
async function listPayments(req, res, next) {
  try { res.json({ success: true, data: { payments: await service.listOrderPayments(req.auth.userId, req.validated.params.orderId) } }); }
  catch (error) { next(error); }
}
async function webhook(req, res, next) {
  try {
    const result = await service.processWebhook(req.validated.params.providerCode, req.body, req.headers);
    res.status(200).json({ success: true, data: result });
  } catch (error) { next(error); }
}
module.exports = { createIntent, listPayments, webhook };
