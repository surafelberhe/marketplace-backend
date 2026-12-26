const { randomUUID } = require('crypto');
const prisma = require('../config/prisma');
const { getPayoutProvider } = require('../payouts/provider-registry');

const DEFAULT_BATCH_SIZE = 10;
const LOCK_SECONDS = 300;
const POLL_SECONDS = 60;
const RETRY_BASE_SECONDS = 30;
const RETRY_MAX_SECONDS = 3600;

function retryDelaySeconds(attempt) {
  return Math.min(RETRY_BASE_SECONDS * (2 ** Math.max(0, attempt - 1)), RETRY_MAX_SECONDS);
}

function normalizeProviderResult(result) {
  if (!result || !['PENDING', 'SUCCEEDED', 'FAILED'].includes(result.status)) {
    throw new Error('Payout provider returned an invalid transfer status');
  }
  if (result.status !== 'FAILED' && (typeof result.reference !== 'string' || !result.reference.trim())) {
    throw new Error('Payout provider must return a transfer reference for non-failed transfers');
  }
  return { status: result.status, reference: result.reference || null, message: result.message || null };
}

async function claimPayout(candidate, provider, now) {
  const lockToken = randomUUID();
  const staleBefore = new Date(now.getTime() - LOCK_SECONDS * 1000);
  const claimed = await prisma.payoutRequest.updateMany({
    where: {
      id: candidate.id,
      status: { in: ['APPROVED', 'PROCESSING'] },
      providerNextAttemptAt: { lte: now },
      OR: [{ providerLockedAt: null }, { providerLockedAt: { lt: staleBefore } }]
    },
    data: {
      status: 'PROCESSING',
      providerCode: provider.code,
      providerLockedAt: now,
      providerLockToken: lockToken,
      providerAttemptCount: { increment: 1 }
    }
  });
  return claimed.count === 1 ? lockToken : null;
}

async function updateAfterProviderError(payoutId, lockToken, attempt, error) {
  const now = new Date();
  await prisma.payoutRequest.updateMany({
    where: { id: payoutId, status: 'PROCESSING', providerLockToken: lockToken },
    data: {
      providerLastError: String(error && error.message ? error.message : error).slice(0, 1000),
      providerNextAttemptAt: new Date(now.getTime() + retryDelaySeconds(attempt) * 1000),
      providerLockedAt: null,
      providerLockToken: null
    }
  });
}

async function finalizeProviderResult(payout, lockToken, result) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const current = await tx.payoutRequest.findUnique({ where: { id: payout.id } });
    if (!current || current.status !== 'PROCESSING' || current.providerLockToken !== lockToken) {
      return { outcome: 'LOCK_LOST' };
    }

    if (result.status === 'PENDING') {
      await tx.payoutRequest.update({
        where: { id: payout.id },
        data: {
          providerReference: result.reference,
          providerStatus: 'PENDING',
          providerLastError: null,
          providerNextAttemptAt: new Date(now.getTime() + POLL_SECONDS * 1000),
          providerLockedAt: null,
          providerLockToken: null
        }
      });
      return { outcome: 'PENDING' };
    }

    if (result.status === 'SUCCEEDED') {
      await tx.payoutRequest.update({
        where: { id: payout.id },
        data: {
          status: 'SUCCEEDED',
          providerReference: result.reference,
          providerStatus: 'SUCCEEDED',
          providerLastError: null,
          providerLockedAt: null,
          providerLockToken: null
        }
      });
      await tx.sellerLedgerEntry.create({ data: {
        sellerId: payout.sellerId,
        payoutRequestId: payout.id,
        type: 'PAYOUT_PAID',
        amount: payout.amount,
        currencyCode: payout.currencyCode,
        referenceKey: `payout-paid:${payout.id}`,
        description: `Provider confirmed payout ${payout.id}`
      } });
      return { outcome: 'SUCCEEDED' };
    }

    // Only a provider's definitive terminal FAILED status releases reserved funds.
    await tx.payoutRequest.update({
      where: { id: payout.id },
      data: {
        status: 'FAILED',
        providerReference: result.reference || payout.providerReference || null,
        providerStatus: 'FAILED',
        providerLastError: result.message ? result.message.slice(0, 1000) : null,
        providerLockedAt: null,
        providerLockToken: null
      }
    });
    await tx.sellerLedgerEntry.create({ data: {
      sellerId: payout.sellerId,
      payoutRequestId: payout.id,
      type: 'PAYOUT_RELEASE',
      amount: payout.amount,
      currencyCode: payout.currencyCode,
      referenceKey: `payout-release:${payout.id}`,
      description: `Reserved funds released after provider confirmed payout failure ${payout.id}`
    } });
    return { outcome: 'FAILED' };
  }, { isolationLevel: 'Serializable', timeout: 15000 });
}

async function processPayoutBatch({ batchSize = DEFAULT_BATCH_SIZE } = {}) {
  const now = new Date();
  const candidates = await prisma.payoutRequest.findMany({
    where: {
      status: { in: ['APPROVED', 'PROCESSING'] },
      providerNextAttemptAt: { lte: now },
      OR: [{ providerLockedAt: null }, { providerLockedAt: { lt: new Date(now.getTime() - LOCK_SECONDS * 1000) } }]
    },
    orderBy: [{ providerNextAttemptAt: 'asc' }, { createdAt: 'asc' }],
    take: Math.max(1, Math.min(100, batchSize)),
    select: {
      id: true, sellerId: true, amount: true, currencyCode: true, destinationRef: true,
      status: true, providerCode: true, providerReference: true, providerAttemptCount: true
    }
  });

  const result = { examined: candidates.length, claimed: 0, succeeded: 0, failed: 0, pending: 0, retried: 0, unconfigured: 0 };
  for (const candidate of candidates) {
    const provider = getPayoutProvider(candidate.providerCode);
    if (!provider) {
      result.unconfigured += 1;
      continue;
    }
    const lockToken = await claimPayout(candidate, provider, now);
    if (!lockToken) continue;
    result.claimed += 1;
    const attempt = (candidate.providerAttemptCount || 0) + 1;

    try {
      const idempotencyKey = `marketplace-payout-${candidate.id}`;
      const providerResult = candidate.providerReference
        ? await provider.getTransferStatus({ reference: candidate.providerReference, idempotencyKey })
        : await provider.createTransfer({
          idempotencyKey,
          amount: candidate.amount.toString(),
          currencyCode: candidate.currencyCode,
          destinationRef: candidate.destinationRef,
          metadata: { payoutId: candidate.id, sellerId: candidate.sellerId }
        });
      const normalized = normalizeProviderResult(providerResult);
      const finalized = await finalizeProviderResult(candidate, lockToken, normalized);
      if (finalized.outcome === 'SUCCEEDED') result.succeeded += 1;
      else if (finalized.outcome === 'FAILED') result.failed += 1;
      else if (finalized.outcome === 'PENDING') result.pending += 1;
    } catch (error) {
      // A timeout is ambiguous: keep the funds reserved and retry with the same idempotency key.
      await updateAfterProviderError(candidate.id, lockToken, attempt, error);
      result.retried += 1;
    }
  }
  return result;
}

module.exports = { processPayoutBatch, retryDelaySeconds, normalizeProviderResult };
