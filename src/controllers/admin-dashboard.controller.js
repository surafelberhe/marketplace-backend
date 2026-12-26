const service = require("../services/admin-dashboard.service");

async function overview(req, res, next) {
  try { res.json({ success: true, data: await service.getOverview() }); }
  catch (error) { next(error); }
}
async function sales(req, res, next) {
  try { res.json({ success: true, data: await service.getSalesAnalytics(req.validated.query) }); }
  catch (error) { next(error); }
}
async function topSellers(req, res, next) {
  try { res.json({ success: true, data: await service.getTopSellers(req.validated.query) }); }
  catch (error) { next(error); }
}
async function orders(req, res, next) {
  try { res.json({ success: true, data: await service.listOrders(req.validated.query) }); }
  catch (error) { next(error); }
}
async function payments(req, res, next) {
  try { res.json({ success: true, data: await service.listPayments(req.validated.query) }); }
  catch (error) { next(error); }
}
async function refunds(req, res, next) {
  try { res.json({ success: true, data: await service.listRefundRequests(req.validated.query) }); }
  catch (error) { next(error); }
}
module.exports = { overview, sales, topSellers, orders, payments, refunds };
