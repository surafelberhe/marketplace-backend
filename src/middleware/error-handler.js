const logger = require("../config/logger");
const { NODE_ENV } = require("../config/env");

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  const safeStatus = statusCode >= 400 && statusCode < 600 ? statusCode : 500;
  const code = error.code || (safeStatus === 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR");

  if (safeStatus >= 500) {
    logger.error({ err: error, requestId: req.id }, "Request failed");
  } else {
    logger.warn({ code, statusCode: safeStatus, requestId: req.id }, "Request rejected");
  }

  res.status(safeStatus).json({
    success: false,
    message: safeStatus >= 500 && NODE_ENV === "production"
      ? "An unexpected error occurred"
      : error.message || "An unexpected error occurred",
    code,
    ...(error.details && safeStatus < 500 ? { details: error.details } : {}),
    requestId: req.id,
    ...(NODE_ENV !== "production" && safeStatus >= 500 ? { stack: error.stack } : {})
  });
}

module.exports = errorHandler;
