const env = require("./env");

module.exports = {
  accessTokenTtl: "10m",
  refreshTokenTtlMs: 30 * 24 * 60 * 60 * 1000,
  emailTokenTtlMs: 24 * 60 * 60 * 1000,
  passwordResetTokenTtlMs: 60 * 60 * 1000,
  refreshCookieName: "marketplace_refresh",
  refreshCookieOptions: {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/v1/auth",
    maxAge: 30 * 24 * 60 * 60 * 1000
  }
};
