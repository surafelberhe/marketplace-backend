require('../src/config/env');
require('../src/payouts/register-providers');
const prisma = require('../src/config/prisma');
const { processPayoutBatch } = require('../src/services/payout-processing.service');

(async () => {
  try {
    const result = await processPayoutBatch();
    console.log(JSON.stringify(result));
  } finally {
    await prisma.$disconnect();
  }
})().catch((error) => {
  console.error(`Payout processing failed: ${error.message}`);
  process.exitCode = 1;
});
