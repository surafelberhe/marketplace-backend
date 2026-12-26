const express = require("express");
const prisma = require("../config/prisma");
const redis = require("../config/redis");

const router = express.Router();

router.get("/live", (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: "alive",
      timestamp: new Date().toISOString()
    }
  });
});

router.get("/ready", async (req, res, next) => {
  try {
    await Promise.all([
      prisma.$queryRaw`SELECT 1`,
      redis.ping()
    ]);

    res.status(200).json({
      success: true,
      data: {
        status: "ready",
        dependencies: {
          database: "connected",
          redis: "connected"
        }
      }
    });
  } catch (error) {
    error.statusCode = 503;
    error.code = "DEPENDENCY_UNAVAILABLE";
    error.message = "One or more required dependencies are unavailable";
    next(error);
  }
});

module.exports = router;
