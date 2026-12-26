process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://marketplace:marketplace_dev_password@localhost:5432/marketplace?schema=public";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.APP_SECRET = "test-app-secret-that-is-long-enough-32";
process.env.FRONTEND_URL = "https://marketlane.example.test";
process.env.SMTP_HOST = "smtp.example.test";
process.env.SMTP_PORT = "587";
process.env.SMTP_SECURE = "false";
process.env.SMTP_USER = "test-user";
process.env.SMTP_PASS = "test-password";
process.env.EMAIL_FROM = "no-reply@example.test";
process.env.EMAIL_ENCRYPTION_ACTIVE_KEY = "v1";
delete process.env.EMAIL_ENCRYPTION_KEYS;

const mockSendMail = jest.fn();
jest.mock("nodemailer", () => ({
  createTransport: jest.fn(() => ({ sendMail: (...args) => mockSendMail(...args) }))
}));
jest.mock("../src/config/prisma", () => ({ emailOutbox: {
  create: jest.fn(), findMany: jest.fn(), updateMany: jest.fn()
} }));

const prisma = require("../src/config/prisma");
const emailService = require("../src/services/email.service");

function makeRow(overrides = {}) {
  return {
    id: "outbox-1",
    recipient: "customer@example.test",
    encryptedPayload: emailService.encryptPayload({ subject: "Hello", text: "Plain text", html: "<p>Hello</p>" }),
    attempts: 0,
    ...overrides
  };
}

describe("email outbox service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendMail.mockResolvedValue({ messageId: "smtp-message-1" });
  });

  test("encrypts and decrypts payloads with authenticated encryption", () => {
    const payload = { subject: "Subject", text: "Body", html: "<p>Body</p>" };
    const encrypted = emailService.encryptPayload(payload);
    expect(encrypted.split(".")[0]).toBe("v1");
    expect(emailService.decryptPayload(encrypted)).toEqual(payload);
  });

  test("continues to decrypt legacy Phase 14 payloads", () => {
    const crypto = require("node:crypto");
    const iv = crypto.randomBytes(12);
    const key = crypto.createHash("sha256").update(process.env.APP_SECRET).digest();
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ subject: "Legacy" }), "utf8"), cipher.final()]);
    const legacy = [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64")).join(".");
    expect(emailService.decryptPayload(legacy)).toEqual({ subject: "Legacy" });
  });

  test("HTML-escapes untrusted user names", () => {
    expect(emailService.escapeHtml(`<img src=x onerror='x'> & "name"`)).toBe("&lt;img src=x onerror=&#39;x&#39;&gt; &amp; &quot;name&quot;");
  });

  test("sends a claimed message and acknowledges it as SENT", async () => {
    prisma.emailOutbox.findMany.mockResolvedValue([makeRow()]);
    prisma.emailOutbox.updateMany.mockResolvedValue({ count: 1 });
    const result = await emailService.processBatch();
    expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: "no-reply@example.test", to: "customer@example.test", subject: "Hello", text: "Plain text"
    }));
    expect(prisma.emailOutbox.updateMany).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ examined: 1, processed: 1, sent: 1, failed: 0, skipped: 0 });
  });

  test("schedules retry after a temporary SMTP failure", async () => {
    mockSendMail.mockRejectedValue(new Error("temporary SMTP failure"));
    prisma.emailOutbox.findMany.mockResolvedValue([makeRow()]);
    prisma.emailOutbox.updateMany.mockResolvedValue({ count: 1 });
    const result = await emailService.processBatch();
    expect(prisma.emailOutbox.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "PENDING", lastError: "temporary SMTP failure" })
    }));
    expect(result).toEqual({ examined: 1, processed: 1, sent: 0, failed: 1, skipped: 0 });
  });

  test("does not acknowledge a row if its lease was reclaimed by another worker", async () => {
    prisma.emailOutbox.findMany.mockResolvedValue([makeRow()]);
    prisma.emailOutbox.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const result = await emailService.processBatch();
    expect(result).toEqual({ examined: 1, processed: 0, sent: 0, failed: 0, skipped: 1 });
  });
});
