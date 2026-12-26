const service = require("../services/marketplace.service");

async function getProfile(req, res, next) {
  try { res.json({ success: true, data: { profile: await service.getProfile(req.auth.userId) } }); }
  catch (error) { next(error); }
}
async function updateProfile(req, res, next) {
  try { res.json({ success: true, message: "Profile updated", data: { profile: await service.updateProfile(req.auth.userId, req.validated.body) } }); }
  catch (error) { next(error); }
}
async function submitApplication(req, res, next) {
  try { res.status(201).json({ success: true, message: "Seller application submitted for review", data: { application: await service.submitSellerApplication(req.auth.userId, req.validated.body) } }); }
  catch (error) { next(error); }
}
async function listMyApplications(req, res, next) {
  try { res.json({ success: true, data: { applications: await service.listMyApplications(req.auth.userId) } }); }
  catch (error) { next(error); }
}
async function listApplications(req, res, next) {
  try { res.json({ success: true, data: { applications: await service.listApplications(req.query.status || "PENDING") } }); }
  catch (error) { next(error); }
}
async function reviewApplication(req, res, next) {
  try {
    const application = await service.reviewSellerApplication(req.params.applicationId, req.auth.userId, req.validated.body);
    res.json({ success: true, message: `Seller application ${application.status.toLowerCase()}`, data: { application } });
  } catch (error) { next(error); }
}
async function changeSellerStatus(req, res, next) {
  try {
    const seller = await service.changeSellerStatus(req.params.sellerUserId, req.auth.userId, req.validated.body);
    res.json({ success: true, message: "Seller status updated", data: { seller } });
  } catch (error) { next(error); }
}
async function getStore(req, res, next) {
  try { res.json({ success: true, data: { store: await service.getMyStore(req.auth.userId) } }); }
  catch (error) { next(error); }
}
async function createStore(req, res, next) {
  try { res.status(201).json({ success: true, message: "Store created", data: { store: await service.createStore(req.auth.userId, req.validated.body) } }); }
  catch (error) { next(error); }
}
async function updateStore(req, res, next) {
  try { res.json({ success: true, message: "Store updated", data: { store: await service.updateMyStore(req.auth.userId, req.validated.body) } }); }
  catch (error) { next(error); }
}
module.exports = { getProfile, updateProfile, submitApplication, listMyApplications, listApplications, reviewApplication, changeSellerStatus, getStore, createStore, updateStore };
