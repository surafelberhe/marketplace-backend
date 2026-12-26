require('../src/config/env');
require('../src/payouts/register-providers');
const prisma = require('../src/config/prisma');
const { processPayoutBatch } = require('../src/services/payout-processing.service');

const POLL_MS = 10000;
let stopping = false;

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`Payout worker received ${signal}; stopping after the current batch.`);
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

(async () => {
  try {
    while (!stopping) {
      try {
        const result = await processPayoutBatch();
        if (result.examined || result.unconfigured) console.log(JSON.stringify(result));
      } catch (error) {
        console.error(`Payout worker batch failed: ${error.message}`);
        await sleep(30000);
      }
      if (!stopping) await sleep(POLL_MS);
    }
  } finally {
    await prisma.$disconnect();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
