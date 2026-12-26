const pino = require("pino");
const { NODE_ENV, LOG_LEVEL } = require("./env");

const logger = pino({
  level: LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "passwordHash",
      "token",
      "refreshToken",
      "*.password",
      "*.token"
    ],
    censor: "[REDACTED]"
  },
  ...(NODE_ENV === "development"
    ? { transport: { target: "pino-pretty", options: { colorize: true } } }
    : {})
});

module.exports = logger;
