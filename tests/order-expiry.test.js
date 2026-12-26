jest.mock('../src/config/prisma', () => ({
  customerOrder: { findMany: jest.fn() },
  $transaction: jest.fn()
}));

const prisma = require('../src/config/prisma');
const { expirePendingOrders } = require('../src/services/order-expiry.service');

describe('pending order expiry', () => {
  beforeEach(() => jest.clearAllMocks());

  test('returns zero work when no pending orders have expired', async () => {
    prisma.customerOrder.findMany.mockResolvedValue([]);
    const result = await expirePendingOrders({ now: new Date('2026-12-05T12:00:00Z') });
    expect(result).toEqual({ examined: 0, expired: 0, skipped: 0, hasMore: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test('expires an unpaid order and releases its reserved inventory atomically', async () => {
    const now = new Date('2026-12-05T12:00:00Z');
    prisma.customerOrder.findMany.mockResolvedValue([{ id: 'order-1' }]);
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'order-1' }]),
      customerOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1', status: 'PENDING_PAYMENT', expiresAt: new Date('2026-12-05T11:00:00Z'),
          sellerOrders: [{ id: 'seller-order-1', items: [{ productId: 'product-1', quantity: 2 }] }]
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 })
      },
      sellerOrder: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      inventory: {
        findUnique: jest.fn().mockResolvedValue({ productId: 'product-1', onHand: 8, reserved: 2, version: 4 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 })
      }
    };
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    const result = await expirePendingOrders({ now });
    expect(result.expired).toBe(1);
    expect(tx.customerOrder.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'PENDING_PAYMENT' }),
      data: expect.objectContaining({ status: 'CANCELLED', expiredAt: now })
    }));
    expect(tx.inventory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { reserved: { decrement: 2 }, version: { increment: 1 } }
    }));
  });

  test('rejects invalid batch sizes', async () => {
    await expect(expirePendingOrders({ batchSize: 0 })).rejects.toThrow('batchSize must be between 1 and 500');
  });
});
