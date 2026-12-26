const AppBootstrapError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AdminBootstrapError";
    this.code = code;
  }
};

/**
 * Promote one existing, verified, active account to the first administrator.
 * The PostgreSQL transaction-scoped advisory lock serializes bootstrap attempts
 * so two operators cannot concurrently create separate first administrators.
 */
async function bootstrapAdmin(prisma, rawEmail) {
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppBootstrapError("INVALID_ADMIN_EMAIL", "Set ADMIN_BOOTSTRAP_EMAIL to a valid account email address.");
  }

  return prisma.$transaction(async (tx) => {
    // A fixed, application-specific advisory lock protects the global first-admin check.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261204, 1)`;

    const adminRole = await tx.role.findUnique({ where: { name: "ADMIN" }, select: { id: true } });
    if (!adminRole) {
      throw new AppBootstrapError("ADMIN_ROLE_MISSING", "ADMIN role is missing. Run npm run db:seed first.");
    }

    const existingAdminCount = await tx.userRole.count({ where: { roleId: adminRole.id } });
    if (existingAdminCount > 0) {
      throw new AppBootstrapError("ADMIN_ALREADY_EXISTS", "An administrator already exists. Bootstrap is one-time and will not change existing administrators.");
    }

    const user = await tx.user.findUnique({
      where: { email },
      select: { id: true, email: true, status: true, emailVerifiedAt: true }
    });

    if (!user) {
      throw new AppBootstrapError("ADMIN_USER_NOT_FOUND", "No account exists for that email. Register the account and verify its email first.");
    }
    if (user.status !== "ACTIVE" || !user.emailVerifiedAt) {
      throw new AppBootstrapError("ADMIN_USER_NOT_VERIFIED", "The account must be ACTIVE and have a verified email before it can become an administrator.");
    }

    await tx.userRole.create({ data: { userId: user.id, roleId: adminRole.id } });
    return { userId: user.id, email: user.email };
  }, { isolationLevel: "ReadCommitted" });
}

async function main() {
  require("dotenv").config();
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  if (!email) {
    throw new AppBootstrapError("ADMIN_EMAIL_REQUIRED", "ADMIN_BOOTSTRAP_EMAIL is required. Supply the email of an existing, verified, active account.");
  }

  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const admin = await bootstrapAdmin(prisma, email);
    console.info(`First administrator successfully provisioned for ${admin.email} (${admin.userId}).`);
    console.info("Sign in again to obtain an access token containing the ADMIN role.");
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[${error.code || "ADMIN_BOOTSTRAP_FAILED"}] ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { bootstrapAdmin, AppBootstrapError };
