const AppError = require("../utils/app-error");

// Use on routes whose target resource is identified by a user ID parameter.
function authorizeSelfOrRole({ param = "userId", roles = [] } = {}) {
  return (req, res, next) => {
    if (!req.auth) return next(new AppError(401, "AUTHENTICATION_REQUIRED", "Authentication is required"));
    const isOwner = req.params[param] === req.auth.userId;
    const hasOverrideRole = roles.some((role) => req.auth.roles.includes(role));
    if (!isOwner && !hasOverrideRole) {
      return next(new AppError(403, "FORBIDDEN", "You cannot access this resource"));
    }
    return next();
  };
}

module.exports = authorizeSelfOrRole;
