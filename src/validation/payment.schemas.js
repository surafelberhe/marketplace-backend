const { z } = require('zod');
const uuid = z.string().uuid();
const idempotencyKey = z.string().min(8).max(120).regex(/^[A-Za-z0-9._:-]+$/);
module.exports = {
  orderParams: z.object({ orderId: uuid }).strict(),
  idempotencyHeader: z.string().min(8).max(120).regex(/^[A-Za-z0-9._:-]+$/),
  webhookParams: z.object({ providerCode: z.string().regex(/^[a-z0-9_-]{2,50}$/) }).strict()
};
