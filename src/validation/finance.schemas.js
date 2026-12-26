const { z } = require('zod');
const { isTransactionCurrencyEnabled, validateAmountPrecision } = require('../config/markets');

const currencyCode = z.string().regex(/^[A-Z]{3}$/).refine(isTransactionCurrencyEnabled, 'Currency is not enabled for transactions in this market');
const moneyAmount = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/).refine((value) => Number(value) > 0, 'Amount must be positive');

module.exports = {
  payoutCreate: z.object({
    amount: moneyAmount,
    currencyCode,
    idempotencyKey: z.string().min(8).max(120).regex(/^[A-Za-z0-9._:-]+$/),
    // This must be an opaque beneficiary token/reference from a payout provider, never raw bank credentials.
    destinationRef: z.string().trim().min(3).max(180).regex(/^[A-Za-z0-9._:-]+$/)
  }).strict().superRefine((value, ctx) => {
    const precision = validateAmountPrecision(value.amount, value.currencyCode);
    if (!precision.valid) ctx.addIssue({ code: 'custom', path: ['amount'], message: `Amount exceeds ${precision.minorUnits ?? 0} minor-unit decimal places for ${value.currencyCode}` });
  }),
  commissionCreate: z.object({
    currencyCode,
    rateBps: z.number().int().min(0).max(10000),
    effectiveFrom: z.string().datetime({ offset: true }).optional()
  }).strict(),
  payoutReview: z.object({
    decision: z.enum(['APPROVE', 'REJECT']),
    reviewNote: z.string().trim().min(3).max(1000)
  }).strict(),
  payoutParams: z.object({ payoutId: z.string().uuid() }).strict(),
  payoutList: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'SUCCEEDED', 'FAILED']).optional()
  }).strict()
};
