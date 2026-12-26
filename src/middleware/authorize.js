const AppError = require("../utils/app-error");

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth) return next(new AppError(401, "AUTHENTICATION_REQUIRED", "Authentication is required"));
    if (!allowedRoles.some((role) => req.auth.roles.includes(role))) {
      return next(new AppError(403, "FORBIDDEN", "You do not have permission to perform this action"));
    }
    return next();
  };
}

module.exports = authorize;
