const { z } = require("zod");
const { isTransactionCurrencyEnabled, validateAmountPrecision } = require("../config/markets");

const imageSchema = z
  .object({
    url: z
      .string()
      .trim()
      .url()
      .max(2048)
      .refine(
        (value) => value.startsWith("https://"),
        "Image URL must use HTTPS",
      ),
    altText: z.string().trim().max(255).optional(),
  })
  .strict();

const productCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(180),
    description: z.string().trim().max(5000).optional(),
    sku: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[A-Za-z0-9._-]+$/),
    price: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,4})?$/),
    currencyCode: z
      .string()
      .trim()
      .length(3)
      .regex(/^[A-Za-z]{3}$/)
      .transform((v) => v.toUpperCase())
      .refine(isTransactionCurrencyEnabled, "Currency is not enabled for transactions in this market"),
    categoryId: z.string().uuid().nullable().optional(),
    initialStock: z.number().int().min(0).max(100000000).default(0),
    images: z.array(imageSchema).max(10).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const precision = validateAmountPrecision(value.price, value.currencyCode);
    if (!precision.valid) ctx.addIssue({ code: "custom", path: ["price"], message: `Price exceeds ${precision.minorUnits ?? 0} minor-unit decimal places for ${value.currencyCode}` });
  });

const productUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(180).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    sku: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[A-Za-z0-9._-]+$/)
      .optional(),
    price: z
      .string()
      .regex(/^(0|[1-9]\d{0,9})(\.\d{1,4})?$/)
      .optional(),
    currencyCode: z
      .string()
      .trim()
      .length(3)
      .regex(/^[A-Za-z]{3}$/)
      .transform((v) => v.toUpperCase())
      .optional(),
    categoryId: z.string().uuid().nullable().optional(),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
    images: z.array(imageSchema).max(10).optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).length > 0,
    "At least one product field is required",
  )
  .superRefine((value, ctx) => {
    if (value.price !== undefined && value.currencyCode !== undefined) {
      const precision = validateAmountPrecision(value.price, value.currencyCode);
      if (!precision.valid) ctx.addIssue({ code: "custom", path: ["price"], message: `Price exceeds ${precision.minorUnits ?? 0} minor-unit decimal places for ${value.currencyCode}` });
    }
  });

const inventoryAdjustmentSchema = z
  .object({
    quantityDelta: z
      .number()
      .int()
      .min(-100000000)
      .max(100000000)
      .refine((v) => v !== 0, "quantityDelta cannot be zero"),
    type: z.enum(["RESTOCK", "ADJUSTMENT", "DAMAGE"]),
    note: z.string().trim().min(3).max(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type === "RESTOCK" && value.quantityDelta <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantityDelta"],
        message: "RESTOCK requires a positive quantityDelta",
      });
    }

    if (value.type === "DAMAGE" && value.quantityDelta >= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantityDelta"],
        message: "DAMAGE requires a negative quantityDelta",
      });
    }
  });
const productQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
    categoryId: z.string().uuid().optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const catalogQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    categoryId: z.string().uuid().optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const movementQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const categoryCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(500).optional(),
    parentId: z.string().uuid().nullable().optional(),
  })
  .strict();

module.exports = {
  productCreateSchema,
  productUpdateSchema,
  inventoryAdjustmentSchema,
  productQuerySchema,
  catalogQuerySchema,
  movementQuerySchema,
  categoryCreateSchema,
};
