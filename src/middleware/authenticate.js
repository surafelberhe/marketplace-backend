const jwt = require("jsonwebtoken");
const env = require("../config/env");
const prisma = require("../config/prisma");
const AppError = require("../utils/app-error");

async function authenticate(req, res, next) {
  try {
    const header = req.get("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      throw new AppError(401, "AUTHENTICATION_REQUIRED", "Authentication is required");
    }

    const token = header.slice(7).trim();
    if (!token) throw new AppError(401, "INVALID_ACCESS_TOKEN", "Access token is invalid");

    let claims;
    try {
      claims = jwt.verify(token, env.APP_SECRET, { algorithms: ["HS256"], issuer: "marketplace-api", audience: "marketplace-client" });
    } catch {
      throw new AppError(401, "INVALID_ACCESS_TOKEN", "Access token is invalid or expired");
    }

    if (!claims.sub || claims.typ !== "access") {
      throw new AppError(401, "INVALID_ACCESS_TOKEN", "Access token is invalid");
    }

    const user = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: {
        id: true, email: true, firstName: true, lastName: true, status: true, tokenVersion: true,
        userRoles: { select: { role: { select: { name: true } } } }
      }
    });

    if (!user || user.status !== "ACTIVE" || claims.ver !== user.tokenVersion) {
      throw new AppError(401, "ACCOUNT_UNAVAILABLE", "Account is unavailable");
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      roles: user.userRoles.map(({ role }) => role.name)
    };
    req.user = { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName };
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = authenticate;
