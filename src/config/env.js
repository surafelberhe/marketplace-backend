const { z } = require("zod");
require("dotenv").config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  CORS_ORIGINS: z.string().default("http://localhost:5173"),
  APP_SECRET: z.string().min(32),
  ORDER_PAYMENT_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  RETURN_WINDOW_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  FRONTEND_URL: z.string().url().default("http://localhost:5173"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.enum(["true", "false"]).default("false"),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().email().default("no-reply@example.com"),
  EMAIL_WORKER_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(20),
  EMAIL_ENCRYPTION_ACTIVE_KEY: z.string().regex(/^v[1-9][0-9]*$/).default("v1"),
  EMAIL_ENCRYPTION_KEYS: z.string().optional(),
  MEDIA_UPLOAD_ENABLED: z.enum(["true", "false"]).default(process.env.NODE_ENV === "production" ? "false" : "true"),
  MEDIA_UPLOAD_DIR: z.string().min(1).default("uploads"),
  MEDIA_PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000")
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid environment configuration:\n${details}`);
}

const env = parsed.data;

module.exports = {
  ...env,
  corsOrigins: env.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
};
