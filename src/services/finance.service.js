const { Prisma } = require('@prisma/client');
const prisma = require('../config/prisma');
const AppError = require('../utils/app-error');
const { getCurrency, validateAmountPrecision, isTransactionCurrencyEnabled } = require('../config/markets');

const Decimal = Prisma.Decimal;
const ZERO = new Decimal(0);

function money(value) {
  return value instanceof Decimal ? value : new Decimal(value);
}

function calculateAvailable(entries, currencyCode) {
  return entries
    .filter((entry) => entry.currencyCode === currencyCode)
    .reduce((balance, entry) => {
      const amount = money(entry.amount);
      if (['SALE_CREDIT', 'PAYOUT_RELEASE', 'ADJUSTMENT_CREDIT'].includes(entry.type)) return balance.plus(amount);
      if (['PAYOUT_HOLD', 'ADJUSTMENT_DEBIT'].includes(entry.type)) return balance.minus(amount);
      // PAYOUT_PAID is a reporting marker. The amount was already reserved by PAYOUT_HOLD.
      return balance;
    }, ZERO);
}

async function getSellerBalance(userId) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
  const entries = await prisma.sellerLedgerEntry.findMany({
    where: { sellerId: seller.id },
    select: { type: true, amount: true, currencyCode: true }
  });
  const currencies = [...new Set(entries.map((entry) => entry.currencyCode))].sort();
  return {
    balances: currencies.map((currencyCode) => ({
      currencyCode,
      available: calculateAvailable(entries, currencyCode).toFixed(getCurrency(currencyCode)?.minorUnits ?? 2)
    }))
  };
}

async function requestPayout(userId, input) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
  const requestedAmount = money(input.amount);
  if (!isTransactionCurrencyEnabled(input.currencyCode)) {
    throw new AppError(400, 'CURRENCY_NOT_ENABLED', 'Payout currency is not enabled for the current market');
  }
  const precision = validateAmountPrecision(input.amount, input.currencyCode);
  if (!requestedAmount.isFinite() || requestedAmount.lte(0) || !precision.valid) {
    throw new AppError(400, 'INVALID_PAYOUT_AMOUNT', `Payout amount must be positive and use at most ${precision.minorUnits ?? 0} decimal places`);
  }

  return prisma.$transaction(async (tx) => {
    // A row lock serializes balance checks and reservations for this seller.
    const lockedSeller = await tx.$queryRaw`SELECT id, status FROM seller_profiles WHERE id = ${seller.id}::uuid FOR UPDATE`;
    if (!lockedSeller.length || lockedSeller[0].status !== 'ACTIVE') {
      throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
    }
    const existing = await tx.payoutRequest.findUnique({
      where: { sellerId_idempotencyKey: { sellerId: seller.id, idempotencyKey: input.idempotencyKey } }
    });
    if (existing) {
      if (!money(existing.amount).equals(requestedAmount) || existing.currencyCode !== input.currencyCode ||
          existing.destinationRef !== input.destinationRef) {
        throw new AppError(409, 'PAYOUT_IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used with different payout details');
      }
      return existing;
    }

    const entries = await tx.sellerLedgerEntry.findMany({
      where: { sellerId: seller.id, currencyCode: input.currencyCode },
      select: { type: true, amount: true, currencyCode: true }
    });
    const available = calculateAvailable(entries, input.currencyCode);
    if (available.lt(requestedAmount)) {
      throw new AppError(409, 'INSUFFICIENT_PAYOUT_BALANCE', 'Requested payout exceeds the available seller balance');
    }

    const payout = await tx.payoutRequest.create({ data: {
      sellerId: seller.id, amount: requestedAmount, currencyCode: input.currencyCode,
      idempotencyKey: input.idempotencyKey, destinationRef: input.destinationRef
    } });
    await tx.sellerLedgerEntry.create({ data: {
      sellerId: seller.id, payoutRequestId: payout.id, type: 'PAYOUT_HOLD',
      amount: requestedAmount, currencyCode: input.currencyCode,
      referenceKey: `payout-hold:${payout.id}`, description: `Funds reserved for payout ${payout.id}`
    } });
    return payout;
  }, { isolationLevel: 'Serializable', timeout: 15000 });
}

async function listSellerPayouts(userId, page = 1, limit = 20) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
  const where = { sellerId: seller.id };
  const [items, total] = await prisma.$transaction([
    prisma.payoutRequest.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
      select: { id: true, amount: true, currencyCode: true, status: true, reviewNote: true, reviewedAt: true, createdAt: true, updatedAt: true }
    }),
    prisma.payoutRequest.count({ where })
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

async function createCommissionRule(adminId, input) {
  const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom) : new Date();
  if (!Number.isFinite(effectiveFrom.getTime()) || effectiveFrom > new Date()) {
    throw new AppError(400, 'INVALID_COMMISSION_EFFECTIVE_DATE', 'Commission rules cannot be scheduled in the future');
  }
  return prisma.$transaction(async (tx) => {
    await tx.commissionRule.updateMany({
      where: { currencyCode: input.currencyCode, isActive: true },
      data: { isActive: false }
    });
    return tx.commissionRule.create({ data: {
      currencyCode: input.currencyCode, rateBps: input.rateBps,
      effectiveFrom,
      createdById: adminId
    } });
  }, { isolationLevel: 'Serializable' });
}

async function listCommissionRules() {
  return prisma.commissionRule.findMany({
    orderBy: [{ currencyCode: 'asc' }, { effectiveFrom: 'desc' }],
    select: { id: true, currencyCode: true, rateBps: true, isActive: true, effectiveFrom: true, createdAt: true }
  });
}

async function listAdminPayouts(input) {
  const where = input.status ? { status: input.status } : {};
  const [items, total] = await Promise.all([
    prisma.payoutRequest.findMany({
      where, orderBy: { createdAt: 'asc' }, skip: (input.page - 1) * input.limit, take: input.limit,
      select: {
        id: true, amount: true, currencyCode: true, status: true, destinationRef: true,
        providerCode: true, providerReference: true, providerStatus: true,
        providerAttemptCount: true, providerLastError: true,
        reviewNote: true, reviewedAt: true, createdAt: true,
        seller: { select: { id: true, user: { select: { id: true, email: true } }, store: { select: { name: true, slug: true } } } }
      }
    }),
    prisma.payoutRequest.count({ where })
  ]);
  return { items, pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) } };
}

async function reviewPayout(adminId, payoutId, input) {
  return prisma.$transaction(async (tx) => {
    const payout = await tx.payoutRequest.findUnique({ where: { id: payoutId } });
    if (!payout) throw new AppError(404, 'PAYOUT_NOT_FOUND', 'Payout request was not found');
    if (payout.status !== 'REQUESTED') throw new AppError(409, 'PAYOUT_ALREADY_REVIEWED', 'Only requested payouts can be reviewed');
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${payout.sellerId}::uuid FOR UPDATE`;

    if (input.decision === 'REJECT') {
      const changed = await tx.payoutRequest.updateMany({
        where: { id: payoutId, status: 'REQUESTED' },
        data: { status: 'REJECTED', reviewNote: input.reviewNote, reviewedById: adminId, reviewedAt: new Date() }
      });
      if (changed.count !== 1) throw new AppError(409, 'PAYOUT_STATE_CONFLICT', 'Payout state changed; reload and retry');
      await tx.sellerLedgerEntry.create({ data: {
        sellerId: payout.sellerId, payoutRequestId: payout.id, type: 'PAYOUT_RELEASE',
        amount: payout.amount, currencyCode: payout.currencyCode,
        referenceKey: `payout-release:${payout.id}`, description: `Reservation released for rejected payout ${payout.id}`
      } });
    } else {
      const changed = await tx.payoutRequest.updateMany({
        where: { id: payoutId, status: 'REQUESTED' },
        data: { status: 'APPROVED', reviewNote: input.reviewNote, reviewedById: adminId, reviewedAt: new Date() }
      });
      if (changed.count !== 1) throw new AppError(409, 'PAYOUT_STATE_CONFLICT', 'Payout state changed; reload and retry');
    }
    return tx.payoutRequest.findUnique({
      where: { id: payoutId },
      select: { id: true, amount: true, currencyCode: true, status: true, reviewNote: true, reviewedAt: true, createdAt: true }
    });
  }, { isolationLevel: 'Serializable' });
}

module.exports = {
  calculateAvailable, getSellerBalance, requestPayout, listSellerPayouts,
  createCommissionRule, listCommissionRules, listAdminPayouts, reviewPayout
};
