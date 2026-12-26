const { PrismaClient } = require("@prisma/client");
const logger = require("./logger");

const prisma = new PrismaClient({
  log: process.env.NODE_ENV === "development"
    ? [{ emit: "event", level: "warn" }, { emit: "event", level: "error" }]
    : [{ emit: "event", level: "error" }]
});

prisma.$on("error", (event) => {
  logger.error({ prismaMessage: event.message }, "Prisma client error");
});

module.exports = prisma;
