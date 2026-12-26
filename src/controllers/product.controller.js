const service = require("../services/product.service");

async function listCategories(req, res, next) {
  try { res.json({ success: true, data: { categories: await service.listCategories() } }); }
  catch (error) { next(error); }
}
async function createCategory(req, res, next) {
  try { res.status(201).json({ success: true, message: "Category created", data: { category: await service.createCategory(req.validated.body) } }); }
  catch (error) { next(error); }
}
async function listProducts(req, res, next) {
  try { res.json({ success: true, data: await service.listProducts(req.auth.userId, req.validated.query) }); }
  catch (error) { next(error); }
}
async function getProduct(req, res, next) {
  try { res.json({ success: true, data: { product: await service.getProduct(req.auth.userId, req.params.productId) } }); }
  catch (error) { next(error); }
}
async function createProduct(req, res, next) {
  try { res.status(201).json({ success: true, message: "Product created", data: { product: await service.createProduct(req.auth.userId, req.validated.body) } }); }
  catch (error) { next(error); }
}
async function updateProduct(req, res, next) {
  try { res.json({ success: true, message: "Product updated", data: { product: await service.updateProduct(req.auth.userId, req.params.productId, req.validated.body) } }); }
  catch (error) { next(error); }
}
async function archiveProduct(req, res, next) {
  try { res.json({ success: true, message: "Product archived", data: { product: await service.archiveProduct(req.auth.userId, req.params.productId) } }); }
  catch (error) { next(error); }
}
async function getInventory(req, res, next) {
  try { res.json({ success: true, data: { inventory: await service.getInventory(req.auth.userId, req.params.productId) } }); }
  catch (error) { next(error); }
}
async function adjustInventory(req, res, next) {
  try { res.json({ success: true, message: "Inventory adjusted", data: { inventory: await service.adjustInventory(req.auth.userId, req.params.productId, req.validated.body) } }); }
  catch (error) { next(error); }
}
async function listInventoryMovements(req, res, next) {
  try { res.json({ success: true, data: await service.listInventoryMovements(req.auth.userId, req.params.productId, req.validated.query) }); }
  catch (error) { next(error); }
}
module.exports = {
  listCategories, createCategory, listProducts, getProduct, createProduct,
  updateProduct, archiveProduct, getInventory, adjustInventory, listInventoryMovements
};
