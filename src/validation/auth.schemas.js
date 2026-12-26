const { z } = require("zod");

const email = z.string().trim().email().max(320).transform((value) => value.toLowerCase());
const password = z.string().min(12).max(128).regex(/[a-z]/, "Password must include a lowercase letter")
  .regex(/[A-Z]/, "Password must include an uppercase letter")
  .regex(/[0-9]/, "Password must include a number")
  .regex(/[^A-Za-z0-9]/, "Password must include a symbol");

const registerSchema = z.object({
  email,
  password,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100)
}).strict();

const loginSchema = z.object({ email, password: z.string().min(1).max(128) }).strict();
const tokenSchema = z.object({ token: z.string().min(32).max(256) }).strict();
const resetPasswordSchema = z.object({
  token: z.string().min(32).max(256),
  password
}).strict();
const requestResetSchema = z.object({ email }).strict();

module.exports = { registerSchema, loginSchema, tokenSchema, resetPasswordSchema, requestResetSchema };
