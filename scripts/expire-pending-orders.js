const { expirePendingOrders } = require('../src/services/order-expiry.service');
const prisma = require('../src/config/prisma');

(async () => {
  try {
    let total = 0;
    let result;
    do {
      result = await expirePendingOrders({ batchSize: 100 });
      total += result.expired;
    } while (result.hasMore && result.expired > 0);
    process.stdout.write(`Expired ${total} pending order(s).\n`);
  } catch (error) {
    process.stderr.write(`Order expiry failed: ${error.message}\n`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
