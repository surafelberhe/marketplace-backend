const env = require("../src/config/env");
const prisma = require("../src/config/prisma");
const emailService = require("../src/services/email.service");

const POLL_MS = 5000;
let stopping = false;
let warnedMissingSmtp = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`Email worker received ${signal}; it will stop after the current batch.`);
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

(async () => {
  try {
    if (env.NODE_ENV === "production" && (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS)) {
      throw new Error("SMTP configuration is required for the production email worker");
    }
    while (!stopping) {
      if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
        if (!warnedMissingSmtp) {
          console.warn("Email worker is idle: configure SMTP_HOST, SMTP_USER and SMTP_PASS to deliver queued email.");
          warnedMissingSmtp = true;
        }
        await sleep(30000);
        continue;
      }
      try {
        const result = await emailService.processBatch();
        if (result.examined > 0) console.log(JSON.stringify(result));
      } catch (error) {
        console.error(`Email worker batch failed: ${error.message}`);
        await sleep(Math.min(POLL_MS * 6, 30000));
      }
      if (!stopping) await sleep(POLL_MS);
    }
  } finally {
    await prisma.$disconnect();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
