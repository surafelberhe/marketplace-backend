const { z } = require("zod");

const optionalUrl = z.string().trim().url().max(2048).nullable().optional();
const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  phoneNumber: z.string().trim().min(5).max(30).nullable().optional(),
  avatarUrl: optionalUrl
}).strict().refine((value) => Object.keys(value).length > 0, "At least one profile field is required");

const sellerApplicationSchema = z.object({
  legalName: z.string().trim().min(2).max(180),
  displayName: z.string().trim().min(2).max(120),
  businessType: z.string().trim().min(2).max(80),
  registrationNumber: z.string().trim().max(100).optional(),
  taxId: z.string().trim().max(100).optional(),
  contactPhone: z.string().trim().min(5).max(30),
  addressLine: z.string().trim().min(4).max(255),
  city: z.string().trim().min(2).max(100),
  region: z.string().trim().max(100).optional(),
  country: z.string().trim().min(2).max(100)
}).strict();

const reviewSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewNote: z.string().trim().max(1000).optional()
}).strict().refine((v) => v.decision !== "REJECT" || Boolean(v.reviewNote), {
  message: "A review note is required when rejecting an application",
  path: ["reviewNote"]
});

const storeCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).optional(),
  logoUrl: optionalUrl
}).strict();
const storeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  logoUrl: optionalUrl
}).strict().refine((v) => Object.keys(v).length > 0, "At least one store field is required");
const sellerStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "DEACTIVATED"]),
  reason: z.string().trim().min(5).max(1000)
}).strict();

module.exports = { profileSchema, sellerApplicationSchema, reviewSchema, storeCreateSchema, storeUpdateSchema, sellerStatusSchema };
