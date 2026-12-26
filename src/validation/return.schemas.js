const { z } = require('zod');
const uuid = z.string().uuid();

module.exports = {
  create: z.object({
    sellerOrderId: uuid,
    reason: z.string().trim().min(5).max(1000),
    items: z.array(z.object({
      orderItemId: uuid,
      quantity: z.number().int().min(1).max(100000)
    }).strict()).min(1).max(50)
  }).strict(),
  orderParams: z.object({ orderId: uuid }).strict(),
  returnParams: z.object({ returnId: uuid }).strict(),
  review: z.object({
    decision: z.enum(['APPROVE', 'REJECT']),
    reviewNote: z.string().trim().min(3).max(1000)
  }).strict(),
  receive: z.object({ note: z.string().trim().min(3).max(1000) }).strict(),
  refund: z.object({
    // This is an externally verified provider refund ID, not a bank/card credential.
    providerRefundReference: z.string().trim().min(3).max(180).regex(/^[A-Za-z0-9._:-]+$/)
  }).strict(),
  refundParams: z.object({ refundId: uuid }).strict(),
  refundExceptionList: z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['REQUESTED', 'PROCESSING', 'SUCCEEDED', 'FAILED']).optional()
  }).strict(),
  refundException: z.object({
    providerRefundReference: z.string().trim().min(3).max(180).regex(/^[A-Za-z0-9._:-]+$/)
  }).strict(),
  list: z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED']).optional()
  }).strict()
};
