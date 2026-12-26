const http = require("node:http");
const app = require("./app");
const env = require("./config/env");
const logger = require("./config/logger");
const prisma = require("./config/prisma");
const redis = require("./config/redis");

const server = http.createServer(app);
let shuttingDown = false;

async function start() {
  await Promise.all([prisma.$connect(), redis.connect()]);

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT, environment: env.NODE_ENV }, "Marketplace API started");
  });
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutdown started");

  const forceExit = setTimeout(() => {
    logger.error("Graceful shutdown timed out");
    process.exit(1);
  }, 10000);
  forceExit.unref();

  server.close(async (serverError) => {
    try {
      await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
      if (serverError) throw serverError;
      clearTimeout(forceExit);
      logger.info("Shutdown completed");
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, "Shutdown failed");
      process.exit(1);
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
  shutdown("unhandledRejection");
});

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "Uncaught exception");
  shutdown("uncaughtException");
});

start().catch(async (error) => {
  logger.fatal({ err: error }, "Application startup failed");
  await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
  process.exit(1);
});
