const { z } = require("zod");
const uuid = z.string().uuid();
const quantity = z.number().int().min(1).max(100000);
const quantityUpdate = z.number().int().min(0).max(100000);
const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
}).strict();
module.exports = {
  productParams: z.object({productId:uuid}).strict(),
  orderParams: z.object({orderId:uuid}).strict(),
  addItem: z.object({quantity}).strict(),
  updateItem: z.object({quantity:quantityUpdate}).strict(),
  pageQuery
};
