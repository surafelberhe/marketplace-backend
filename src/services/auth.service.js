const argon2 = require("argon2");
const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const env = require("../config/env");
const authConfig = require("../config/auth");
const AppError = require("../utils/app-error");
const { createOpaqueToken, hashToken } = require("../utils/crypto");
const emailService = require("./email.service");

const passwordHashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
};

function createAccessToken(user) {
  return jwt.sign({ typ: "access", ver: user.tokenVersion || 0 }, env.APP_SECRET, {
    subject: user.id,
    issuer: "marketplace-api",
    audience: "marketplace-client",
    algorithm: "HS256",
    expiresIn: authConfig.accessTokenTtl
  });
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    status: user.status,
    roles: (user.userRoles || []).map(({ role }) => role.name)
  };
}

async function register(input) {
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw new AppError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists");

  const passwordHash = await argon2.hash(input.password, passwordHashOptions);
  const rawToken = createOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + authConfig.emailTokenTtlMs);

  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          status: "PENDING_VERIFICATION",
          userRoles: {
            create: { role: { connectOrCreate: {
              where: { name: "CUSTOMER" },
              create: { name: "CUSTOMER", description: "Marketplace customer" }
            } } }
          }
        },
        include: { userRoles: { include: { role: true } } }
      });
      await tx.emailVerificationToken.create({ data: { userId: created.id, tokenHash, expiresAt } });
      const link = `${env.FRONTEND_URL.replace(/\/$/, "")}/verify-email#token=${encodeURIComponent(rawToken)}`;
      await tx.emailOutbox.create({ data: emailService.createOutboxData({ recipient: created.email, subject: "Verify your Marketlane email", text: `Hello ${created.firstName}, verify your email: ${link}`, html: `<p>Hello ${emailService.escapeHtml(created.firstName)},</p><p><a href="${link}">Verify your email</a></p>` }) });
      return created;
    });
    return {
      user: publicUser(user),
      ...(env.NODE_ENV === "development" || env.NODE_ENV === "test" ? { developmentVerificationToken: rawToken } : {})
    };
  } catch (error) {
    if (error.code === "P2002") throw new AppError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists");
    throw error;
  }
}

async function verifyEmail(rawToken) {
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const token = await tx.emailVerificationToken.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!token || token.usedAt || token.expiresAt <= now || token.user.status !== "PENDING_VERIFICATION") return null;
    await tx.emailVerificationToken.update({ where: { id: token.id }, data: { usedAt: now } });
    const user = await tx.user.update({
      where: { id: token.userId },
      data: { status: "ACTIVE", emailVerifiedAt: now },
      include: { userRoles: { include: { role: true } } }
    });
    return user;
  });
  if (!result) throw new AppError(400, "INVALID_VERIFICATION_TOKEN", "Verification token is invalid or expired");
  return publicUser(result);
}

async function login(input) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: { userRoles: { include: { role: true } } }
  });
  const validPassword = user ? await argon2.verify(user.passwordHash, input.password) : false;
  if (!user || !validPassword) throw new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  if (user.status === "PENDING_VERIFICATION") throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email before signing in");
  if (user.status !== "ACTIVE") throw new AppError(403, "ACCOUNT_UNAVAILABLE", "This account is not available for sign in");

  const rawRefreshToken = createOpaqueToken();
  const refreshSession = await prisma.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawRefreshToken),
      familyId: require("node:crypto").randomUUID(),
      expiresAt: new Date(Date.now() + authConfig.refreshTokenTtlMs)
    }
  });
  return { user: publicUser(user), accessToken: createAccessToken(user), refreshToken: rawRefreshToken, sessionId: refreshSession.id };
}

async function refresh(rawToken) {
  if (!rawToken || typeof rawToken !== "string" || rawToken.length > 256) {
    throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired");
  }
  const now = new Date();
  const oldHash = hashToken(rawToken);
  const outcome = await prisma.$transaction(async (tx) => {
    const current = await tx.refreshSession.findUnique({ where: { tokenHash: oldHash }, include: { user: { include: { userRoles: { include: { role: true } } } } } });
    if (!current) return { kind: "invalid" };

    if (current.revokedAt) {
      await tx.refreshSession.updateMany({ where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: now } });
      return { kind: "reuse" };
    }
    if (current.expiresAt <= now || current.user.status !== "ACTIVE") {
      await tx.refreshSession.updateMany({ where: { id: current.id, revokedAt: null }, data: { revokedAt: now } });
      return { kind: "invalid" };
    }

    const nextRaw = createOpaqueToken();
    const nextId = require("node:crypto").randomUUID();
    const claimed = await tx.refreshSession.updateMany({
      where: { id: current.id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now, replacedById: nextId }
    });
    if (claimed.count !== 1) {
      await tx.refreshSession.updateMany({ where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: now } });
      return { kind: "reuse" };
    }
    await tx.refreshSession.create({
      data: {
        id: nextId,
        userId: current.userId,
        tokenHash: hashToken(nextRaw),
        familyId: current.familyId,
        expiresAt: new Date(Date.now() + authConfig.refreshTokenTtlMs)
      }
    });
    return { kind: "success", user: current.user, refreshToken: nextRaw };
  }, { isolationLevel: "Serializable" });

  if (outcome.kind !== "success") {
    const code = outcome.kind === "reuse" ? "REFRESH_TOKEN_REUSE_DETECTED" : "INVALID_REFRESH_TOKEN";
    throw new AppError(401, code, "Refresh token is invalid or expired; sign in again");
  }
  return { user: publicUser(outcome.user), accessToken: createAccessToken(outcome.user), refreshToken: outcome.refreshToken };
}

async function logout(rawToken) {
  if (!rawToken || typeof rawToken !== "string") return;
  await prisma.refreshSession.updateMany({
    where: { tokenHash: hashToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() }
  });
}

async function logoutAll(userId) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
    await tx.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  });
}

async function getCurrentUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true, lastName: true, status: true, userRoles: { select: { role: { select: { name: true } } } } }
  });
  if (!user || user.status !== "ACTIVE") throw new AppError(401, "ACCOUNT_UNAVAILABLE", "Account is unavailable");
  return publicUser(user);
}

async function requestPasswordReset(email) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true } });
  if (!user || user.status !== "ACTIVE") return null;
  const rawToken = createOpaqueToken();
  const link = `${env.FRONTEND_URL.replace(/\/$/, "")}/password/reset#token=${encodeURIComponent(rawToken)}`;
  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + authConfig.passwordResetTokenTtlMs) } });
    await tx.emailOutbox.create({ data: emailService.createOutboxData({ recipient: email, subject: "Reset your Marketlane password", text: `Reset your password: ${link}`, html: `<p>A password reset was requested.</p><p><a href="${link}">Reset password</a></p>` }) });
  });
  return env.NODE_ENV === "development" || env.NODE_ENV === "test" ? rawToken : null;
}

async function resetPassword(rawToken, newPassword) {
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const passwordHash = await argon2.hash(newPassword, passwordHashOptions);
  const changed = await prisma.$transaction(async (tx) => {
    const token = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!token || token.usedAt || token.expiresAt <= now) return false;
    await tx.passwordResetToken.updateMany({ where: { userId: token.userId, usedAt: null }, data: { usedAt: now } });
    await tx.user.update({ where: { id: token.userId }, data: { passwordHash, tokenVersion: { increment: 1 } } });
    await tx.refreshSession.updateMany({ where: { userId: token.userId, revokedAt: null }, data: { revokedAt: now } });
    return true;
  }, { isolationLevel: "Serializable" });
  if (!changed) throw new AppError(400, "INVALID_RESET_TOKEN", "Password reset token is invalid or expired");
}

module.exports = { register, verifyEmail, login, refresh, logout, logoutAll, getCurrentUser, requestPasswordReset, resetPassword };
