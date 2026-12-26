const Redis = require("ioredis");
const { REDIS_URL, NODE_ENV } = require("./env");
const logger = require("./logger");

const redis = new Redis(REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: NODE_ENV === "test" ? 1 : 3,
  retryStrategy(times) {
    return Math.min(times * 250, 3000);
  }
});

redis.on("error", (error) => {
  logger.error({ err: error }, "Redis connection error");
});

module.exports = redis;
