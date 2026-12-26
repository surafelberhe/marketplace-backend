const service = require("../services/product.service");
async function listProducts(req, res, next) {
  try { res.json({ success: true, data: await service.listPublicProducts(req.validated.query) }); }
  catch (error) { next(error); }
}
async function getProduct(req, res, next) {
  try { res.json({ success: true, data: { product: await service.getPublicProduct(req.params.productId) } }); }
  catch (error) { next(error); }
}
async function listCategories(req, res, next) {
  try { res.json({ success: true, data: { categories: await service.listCategories() } }); }
  catch (error) { next(error); }
}
module.exports = { listProducts, getProduct, listCategories };
