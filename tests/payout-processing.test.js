jest.mock('../src/config/prisma', () => ({
  payoutRequest: { findMany: jest.fn(), updateMany: jest.fn() },
  $transaction: jest.fn()
}));
jest.mock('../src/payouts/provider-registry', () => ({ getPayoutProvider: jest.fn() }));

const prisma = require('../src/config/prisma');
const { getPayoutProvider } = require('../src/payouts/provider-registry');
const { processPayoutBatch } = require('../src/services/payout-processing.service');

const payout = {
  id: 'payout-1', sellerId: 'seller-1', amount: { toString: () => '125.00' },
  currencyCode: 'ETB', destinationRef: 'beneficiary-token-1', status: 'APPROVED',
  providerCode: null, providerReference: null, providerAttemptCount: 0
};

function setupTransaction() {
  let claimedLockToken;
  prisma.payoutRequest.updateMany.mockImplementation(async (args) => {
    if (args.data.providerLockToken) claimedLockToken = args.data.providerLockToken;
    return { count: 1 };
  });
  const tx = {
    payoutRequest: {
      findUnique: jest.fn().mockImplementation(async () => ({ id: payout.id, status: 'PROCESSING', providerLockToken: claimedLockToken })),
      update: jest.fn().mockResolvedValue({})
    },
    sellerLedgerEntry: { create: jest.fn().mockResolvedValue({}) }
  };
  prisma.$transaction.mockImplementation((callback) => callback(tx));
  return tx;
}

describe('payout provider processing', () => {
  beforeEach(() => jest.clearAllMocks());

  test('leaves approved payouts untouched when no provider is registered', async () => {
    prisma.payoutRequest.findMany.mockResolvedValue([payout]);
    getPayoutProvider.mockReturnValue(null);
    const result = await processPayoutBatch();
    expect(result.unconfigured).toBe(1);
    expect(prisma.payoutRequest.updateMany).not.toHaveBeenCalled();
  });

  test('records a provider-confirmed success and an append-only paid marker', async () => {
    prisma.payoutRequest.findMany.mockResolvedValue([payout]);
    prisma.payoutRequest.updateMany.mockResolvedValue({ count: 1 });
    const tx = setupTransaction();
    const provider = {
      code: 'test-bank',
      createTransfer: jest.fn().mockResolvedValue({ status: 'SUCCEEDED', reference: 'bank-ref-1' }),
      getTransferStatus: jest.fn()
    };
    getPayoutProvider.mockReturnValue(provider);

    const result = await processPayoutBatch();

    expect(result.succeeded).toBe(1);
    expect(provider.createTransfer).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: 'marketplace-payout-payout-1', amount: '125.00', currencyCode: 'ETB'
    }));
    expect(tx.sellerLedgerEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      type: 'PAYOUT_PAID', referenceKey: 'payout-paid:payout-1'
    }) });
  });

  test('keeps funds reserved while the provider reports pending', async () => {
    prisma.payoutRequest.findMany.mockResolvedValue([payout]);
    prisma.payoutRequest.updateMany.mockResolvedValue({ count: 1 });
    const tx = setupTransaction();
    getPayoutProvider.mockReturnValue({
      code: 'test-bank',
      createTransfer: jest.fn().mockResolvedValue({ status: 'PENDING', reference: 'bank-ref-2' }),
      getTransferStatus: jest.fn()
    });

    const result = await processPayoutBatch();

    expect(result.pending).toBe(1);
    expect(tx.payoutRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ providerStatus: 'PENDING', providerReference: 'bank-ref-2' })
    }));
    expect(tx.sellerLedgerEntry.create).not.toHaveBeenCalled();
  });

  test('does not release funds when provider request has an ambiguous error', async () => {
    prisma.payoutRequest.findMany.mockResolvedValue([payout]);
    prisma.payoutRequest.updateMany.mockResolvedValue({ count: 1 });
    const provider = {
      code: 'test-bank',
      createTransfer: jest.fn().mockRejectedValue(new Error('socket timeout')),
      getTransferStatus: jest.fn()
    };
    getPayoutProvider.mockReturnValue(provider);

    const result = await processPayoutBatch();

    expect(result.retried).toBe(1);
    expect(prisma.payoutRequest.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'PROCESSING' }),
      data: expect.objectContaining({ providerLastError: 'socket timeout', providerLockToken: null })
    }));
  });

  test('releases the reservation only after a definitive provider failure', async () => {
    prisma.payoutRequest.findMany.mockResolvedValue([payout]);
    prisma.payoutRequest.updateMany.mockResolvedValue({ count: 1 });
    const tx = setupTransaction();
    getPayoutProvider.mockReturnValue({
      code: 'test-bank',
      createTransfer: jest.fn().mockResolvedValue({ status: 'FAILED', message: 'Beneficiary rejected' }),
      getTransferStatus: jest.fn()
    });

    const result = await processPayoutBatch();

    expect(result.failed).toBe(1);
    expect(tx.sellerLedgerEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      type: 'PAYOUT_RELEASE', referenceKey: 'payout-release:payout-1'
    }) });
  });
});
