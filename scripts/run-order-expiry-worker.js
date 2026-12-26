const prisma = require("../src/config/prisma");
const { expirePendingOrders } = require("../src/services/order-expiry.service");

const POLL_MS = 15000;
let stopping = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`Order expiry worker received ${signal}; it will stop after the current batch.`);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

(async () => {
  while (!stopping) {
    try {
      let result;
      let totalExpired = 0;
      do {
        result = await expirePendingOrders({ batchSize: 100 });
        totalExpired += result.expired;
      } while (!stopping && result.hasMore && result.expired > 0);
      if (totalExpired > 0) console.log(`Expired ${totalExpired} pending order(s).`);
    } catch (error) {
      console.error(`Order expiry batch failed: ${error.message}`);
      await sleep(30000);
    }
    if (!stopping) await sleep(POLL_MS);
  }
})().finally(() => prisma.$disconnect()).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
