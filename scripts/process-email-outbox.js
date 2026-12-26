const env = require("../src/config/env");
const prisma = require("../src/config/prisma");
const emailService = require("../src/services/email.service");
(async () => {
  try {
    if (env.NODE_ENV === "production" && (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS)) throw new Error("SMTP configuration is required in production");
    const result = await emailService.processBatch();
    console.log(JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { await prisma.$disconnect(); }
})();
