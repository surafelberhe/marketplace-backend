const service = require('../services/return.service');

async function create(req, res, next) {
  try {
    const request = await service.createReturnRequest(req.auth.userId, req.validated.params.orderId, req.validated.body);
    res.status(201).json({ success: true, message: 'Return request submitted', data: { returnRequest: request } });
  } catch (error) { next(error); }
}
async function customerList(req, res, next) {
  try {
    const requests = await service.listCustomerReturns(req.auth.userId, req.validated.params.orderId);
    res.json({ success: true, data: { returnRequests: requests } });
  } catch (error) { next(error); }
}
async function adminList(req, res, next) {
  try { res.json({ success: true, data: await service.listAdminReturns(req.validated.query) }); }
  catch (error) { next(error); }
}
async function review(req, res, next) {
  try {
    const result = await service.reviewReturnRequest(req.auth.userId, req.validated.params.returnId, req.validated.body);
    res.json({ success: true, message: 'Return request reviewed', data: { returnRequest: result } });
  } catch (error) { next(error); }
}
async function received(req, res, next) {
  try {
    const result = await service.markReturnReceived(req.auth.userId, req.validated.params.returnId, req.validated.body.note);
    res.json({ success: true, message: 'Returned goods marked as received', data: { returnRequest: result } });
  } catch (error) { next(error); }
}
async function refund(req, res, next) {
  try {
    const result = await service.recordVerifiedRefund(req.auth.userId, req.validated.params.returnId, req.validated.body);
    res.json({ success: true, message: 'Externally verified refund recorded', data: { returnRequest: result } });
  } catch (error) { next(error); }
}
async function refundExceptionList(req, res, next) {
  try { res.json({ success: true, data: await service.listRefundExceptions(req.validated.query) }); }
  catch (error) { next(error); }
}
async function confirmExceptionRefund(req, res, next) {
  try {
    const result = await service.recordVerifiedExceptionRefund(
      req.auth.userId, req.validated.params.refundId, req.validated.body.providerRefundReference
    );
    res.json({ success: true, message: 'Externally verified exceptional refund recorded', data: { refundRequest: result } });
  } catch (error) { next(error); }
}
module.exports = { create, customerList, adminList, review, received, refund, refundExceptionList, confirmExceptionRefund };
