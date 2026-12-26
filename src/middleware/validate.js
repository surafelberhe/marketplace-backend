const AppError = require("../utils/app-error");

function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message
      }));
      const error = new AppError(400, "VALIDATION_ERROR", "Request validation failed");
      error.details = details;
      return next(error);
    }
    req.validated = { ...(req.validated || {}), [source]: result.data };
    return next();
  };
}

module.exports = validate;
