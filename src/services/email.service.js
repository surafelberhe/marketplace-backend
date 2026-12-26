const nodemailer = require("nodemailer");
const crypto = require("node:crypto");
const prisma = require("../config/prisma");
const env = require("../config/env");

let transporter;
const LOCK_LEASE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

function getTransporter() {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    throw new Error("SMTP is not configured");
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE === "true",
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      requireTLS: env.SMTP_SECURE !== "true",
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
  }
  return transporter;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

function getEncryptionKeys() {
  let configured = {};
  if (env.EMAIL_ENCRYPTION_KEYS) {
    try {
      configured = JSON.parse(env.EMAIL_ENCRYPTION_KEYS);
    } catch {
      throw new Error("EMAIL_ENCRYPTION_KEYS must be a JSON object mapping key versions to secrets");
    }
    if (!configured || typeof configured !== "object" || Array.isArray(configured)) {
      throw new Error("EMAIL_ENCRYPTION_KEYS must be a JSON object mapping key versions to secrets");
    }
  }
  // v1 falls back to APP_SECRET for backwards compatibility with existing queued messages.
  return { v1: env.APP_SECRET, ...configured };
}

function deriveEncryptionKey(secret) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("Email encryption keys must contain at least 32 characters");
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

function encryptPayload(payload) {
  const version = env.EMAIL_ENCRYPTION_ACTIVE_KEY || "v1";
  const secret = getEncryptionKeys()[version];
  if (!secret) throw new Error(`Email encryption key ${version} is not configured`);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveEncryptionKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return [version, iv, cipher.getAuthTag(), ciphertext].map((part) =>
    Buffer.isBuffer(part) ? part.toString("base64") : part
  ).join(".");
}

function decryptPayload(value) {
  const parts = String(value).split(".");
  // Older Phase 14 rows used iv.tag.ciphertext and APP_SECRET (implicit v1).
  const legacy = parts.length === 3;
  const [version, ivPart, tagPart, ciphertextPart] = legacy
    ? ["v1", ...parts]
    : parts;
  if (!version || !ivPart || !tagPart || !ciphertextPart || (!legacy && parts.length !== 4)) {
    throw new Error("Email outbox payload has an unsupported encryption format");
  }
  const secret = getEncryptionKeys()[version];
  if (!secret) throw new Error(`Email encryption key ${version} is not configured`);
  const iv = Buffer.from(ivPart, "base64");
  const tag = Buffer.from(tagPart, "base64");
  const ciphertext = Buffer.from(ciphertextPart, "base64");
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Email outbox payload is malformed");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveEncryptionKey(secret), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"));
}

function createOutboxData({ recipient, subject, text, html }) {
  return { recipient, encryptedPayload: encryptPayload({ subject, text, html }) };
}

async function enqueueVerification({ recipient, firstName, token }) {
  const link = `${env.FRONTEND_URL.replace(/\/$/, "")}/verify-email#token=${encodeURIComponent(token)}`;
  const name = escapeHtml(firstName || "there");
  return prisma.emailOutbox.create({ data: createOutboxData({
    recipient,
    subject: "Verify your Marketlane email",
    text: `Hello ${firstName || "there"}, verify your email: ${link}`,
    html: `<p>Hello ${name},</p><p>Verify your email address to activate your Marketlane account.</p><p><a href="${link}">Verify email</a></p><p>This link expires soon. If you did not create this account, ignore this message.</p>`
  }) });
}

async function enqueuePasswordReset({ recipient, token }) {
  const link = `${env.FRONTEND_URL.replace(/\/$/, "")}/password/reset#token=${encodeURIComponent(token)}`;
  return prisma.emailOutbox.create({ data: createOutboxData({
    recipient,
    subject: "Reset your Marketlane password",
    text: `Reset your password: ${link}`,
    html: `<p>A password reset was requested for your Marketlane account.</p><p><a href="${link}">Reset password</a></p><p>If you did not request this, ignore this message. The link expires soon.</p>`
  }) });
}

async function processBatch() {
  const transport = getTransporter();
  const now = new Date();
  const stale = new Date(now.getTime() - LOCK_LEASE_MS);
  const rows = await prisma.emailOutbox.findMany({
    where: {
      availableAt: { lte: now },
      OR: [
        { status: "PENDING" },
        { status: "PROCESSING", lockedAt: { lt: stale } }
      ]
    },
    orderBy: { createdAt: "asc" },
    take: env.EMAIL_WORKER_BATCH_SIZE
  });

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of rows) {
    const claim = await prisma.emailOutbox.updateMany({
      where: {
        id: row.id,
        OR: [
          { status: "PENDING" },
          { status: "PROCESSING", lockedAt: { lt: stale } }
        ]
      },
      data: { status: "PROCESSING", lockedAt: now, attempts: { increment: 1 } }
    });
    if (claim.count !== 1) {
      skipped += 1;
      continue;
    }

    try {
      const message = decryptPayload(row.encryptedPayload);
      await transport.sendMail({ from: env.EMAIL_FROM, to: row.recipient, ...message });
      const acknowledged = await prisma.emailOutbox.updateMany({
        where: { id: row.id, status: "PROCESSING", lockedAt: now },
        data: { status: "SENT", sentAt: new Date(), lockedAt: null, lastError: null }
      });
      if (acknowledged.count === 1) sent += 1;
      else skipped += 1;
    } catch (error) {
      const attempts = row.attempts + 1;
      const terminal = attempts >= MAX_ATTEMPTS;
      const delayMs = Math.min(60 * 60 * 1000, 30_000 * (2 ** Math.min(attempts - 1, 7)));
      const updated = await prisma.emailOutbox.updateMany({
        where: { id: row.id, status: "PROCESSING", lockedAt: now },
        data: {
          status: terminal ? "FAILED" : "PENDING",
          lockedAt: null,
          availableAt: new Date(Date.now() + delayMs),
          lastError: String(error.message || "Delivery failed").slice(0, 1000)
        }
      });
      if (updated.count === 1) failed += 1;
      else skipped += 1;
    }
  }
  return { examined: rows.length, processed: sent + failed, sent, failed, skipped };
}

module.exports = {
  enqueueVerification,
  enqueuePasswordReset,
  createOutboxData,
  processBatch,
  escapeHtml,
  encryptPayload,
  decryptPayload
};
