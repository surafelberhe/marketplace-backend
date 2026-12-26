const { z } = require("zod");

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Date must be a real calendar date");

const dateRangeBase = z.object({
  from: dateOnly.optional(),
  to: dateOnly.optional()
}).strict();

const dateRange = dateRangeBase.superRefine((value, ctx) => {
  if (value.from && value.to) {
    const from = Date.parse(`${value.from}T00:00:00.000Z`);
    const to = Date.parse(`${value.to}T00:00:00.000Z`);
    if (from > to) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["from"], message: "from must be on or before to" });
    if (to - from > 365 * 24 * 60 * 60 * 1000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["to"], message: "Date range cannot exceed 366 calendar days" });
    }
  }
});

const pagination = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
}).strict();

const ordersQuery = pagination.extend({
  status: z.enum(["PENDING_PAYMENT", "PAID", "CANCELLED"]).optional()
}).strict();

const paymentsQuery = pagination.extend({
  status: z.enum(["INITIATED", "PENDING", "SUCCEEDED", "FAILED", "CANCELLED"]).optional(),
  providerCode: z.string().trim().min(1).max(50).optional()
}).strict();

const refundsQuery = pagination.extend({
  status: z.enum(["REQUESTED", "PROCESSING", "SUCCEEDED", "FAILED"]).optional()
}).strict();

const topSellersQuery = dateRangeBase.extend({
  limit: z.coerce.number().int().min(1).max(20).default(10)
}).strict().superRefine((value, ctx) => {
  if (value.from && value.to) {
    const from = Date.parse(`${value.from}T00:00:00.000Z`);
    const to = Date.parse(`${value.to}T00:00:00.000Z`);
    if (from > to) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["from"], message: "from must be on or before to" });
    if (to - from > 365 * 24 * 60 * 60 * 1000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["to"], message: "Date range cannot exceed 366 calendar days" });
    }
  }
});

module.exports = { dateRange, topSellersQuery, ordersQuery, paymentsQuery, refundsQuery };
