jest.mock('../src/config/prisma', () => ({ $transaction: jest.fn() }));
const prisma = require('../src/config/prisma');
const service = require('../src/services/shipping.service');

function txFor(statuses, settlement = {
  id: 'settlement-1', sellerId: 'seller-1', netAmount: '90.00', currencyCode: 'ETB'
}) {
  return {
    sellerProfile: { findUnique: jest.fn().mockResolvedValue({ id: 'seller-1', status: 'ACTIVE' }) },
    shipment: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'shipment-1', sellerOrderId: 'seller-order-1', status: 'OUT_FOR_DELIVERY'
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue(statuses),
      findUnique: jest.fn().mockResolvedValue({ id: 'shipment-1', status: 'DELIVERED' })
    },
    shipmentEvent: { create: jest.fn().mockResolvedValue({}) },
    sellerOrder: { update: jest.fn().mockResolvedValue({}) },
    sellerSettlement: { findUnique: jest.fn().mockResolvedValue(settlement) },
    sellerLedgerEntry: { upsert: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'seller-1' }])
  };
}
describe('shipping settlement release', () => {
  beforeEach(() => jest.clearAllMocks());
  test('credits seller only after every parcel is delivered', async () => {
    const tx = txFor([{ status: 'DELIVERED' }, { status: 'DELIVERED' }]);
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    await service.updateShipmentStatus('seller-user-1', 'shipment-1', { status: 'DELIVERED' });
    expect(tx.sellerLedgerEntry.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { referenceKey: 'sale:settlement-1' },
      create: expect.objectContaining({
        type: 'SALE_CREDIT', amount: '90.00', referenceKey: 'sale:settlement-1'
      }),
      update: {}
    }));
  });
  test('does not credit while any parcel remains undelivered', async () => {
    const tx = txFor([{ status: 'DELIVERED' }, { status: 'IN_TRANSIT' }]);
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    await service.updateShipmentStatus('seller-user-1', 'shipment-1', { status: 'DELIVERED' });
    expect(tx.sellerLedgerEntry.upsert).not.toHaveBeenCalled();
  });
  test('does not release funds for returned parcels', async () => {
    const tx = txFor([{ status: 'RETURNED' }]);
    tx.shipment.findFirst.mockResolvedValue({
      id: 'shipment-1', sellerOrderId: 'seller-order-1', status: 'IN_TRANSIT'
    });
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    await service.updateShipmentStatus('seller-user-1', 'shipment-1', { status: 'RETURNED' });
    expect(tx.sellerLedgerEntry.upsert).not.toHaveBeenCalled();
  });
});
