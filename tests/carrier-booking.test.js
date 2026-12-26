
jest.mock('../src/config/prisma', () => ({
  $transaction: jest.fn(),
  sellerProfile: { findUnique: jest.fn() },
  shipment: { findFirst: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn() }
}));
const prisma = require('../src/config/prisma');
const service = require('../src/services/shipping.service');
const registry = require('../src/shipping/carrier-registry');

const order = {
  id: 'seller-order-1', status: 'PAID', fulfillmentStatus: 'UNFULFILLED',
  customerOrder: {
    shippingRecipientName: 'Test Customer', shippingPhone: '+251911000000',
    shippingAddressLine1: 'Main Road', shippingAddressLine2: null,
    shippingCity: 'Addis Ababa', shippingRegion: 'Addis Ababa',
    shippingPostalCode: null, shippingCountry: 'Ethiopia'
  }, items: []
};
const input = { carrierCode: 'test_carrier', idempotencyKey: 'request-key-1234567890' };

function setup(adapter) {
  registry.clearCarriersForTests();
  registry.registerCarrier(adapter);
  const tx = {
    sellerProfile: { findUnique: jest.fn().mockResolvedValue({ id: 'seller-1', status: 'ACTIVE' }) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    sellerOrder: {
      findFirst: jest.fn().mockResolvedValue(order),
      update: jest.fn().mockResolvedValue({})
    },
    shipment: {
      create: jest.fn().mockResolvedValue({ id: 'shipment-1', sellerOrderId: 'seller-order-1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue({ id: 'shipment-1', bookingStatus: 'BOOKED', trackingNumber: 'TRACK-1' })
    }
  };
  prisma.$transaction.mockImplementation(async fn => fn(tx));
  prisma.shipment.findFirst.mockResolvedValue(null);
  prisma.shipment.updateMany.mockResolvedValue({ count: 1 });
  prisma.shipment.findUnique.mockResolvedValue({ id: 'shipment-1', bookingStatus: 'BOOKED', trackingNumber: 'TRACK-1' });
  return tx;
}
describe('carrier booking lifecycle', () => {
  beforeEach(() => { jest.clearAllMocks(); registry.clearCarriersForTests(); });
  afterEach(() => registry.clearCarriersForTests());

  test('commits a pending shipment before calling carrier and persists normalized booking result', async () => {
    const adapter = {
      code: 'test_carrier', createShipment: jest.fn().mockResolvedValue({ providerShipmentId: 'remote-1', trackingNumber: 'TRACK-1' }),
      getTracking: jest.fn()
    };
    const tx = setup(adapter);
    const result = await service.bookCarrierShipment('user-1', 'seller-order-1', input);
    expect(tx.shipment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ bookingStatus: 'PENDING', bookingIdempotencyKey: input.idempotencyKey })
    }));
    expect(adapter.createShipment).toHaveBeenCalledWith(expect.objectContaining({
      shipmentId: 'shipment-1', idempotencyKey: input.idempotencyKey,
      destination: expect.objectContaining({ country: 'Ethiopia' })
    }));
    expect(tx.shipment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'shipment-1', bookingStatus: 'PENDING' },
      data: expect.objectContaining({ bookingStatus: 'BOOKED', trackingNumber: 'TRACK-1' })
    }));
    expect(result.bookingStatus).toBe('BOOKED');
  });

  test('marks ambiguous network failures UNKNOWN rather than inviting duplicate booking', async () => {
    const adapter = { code: 'test_carrier', createShipment: jest.fn().mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), getTracking: jest.fn() };
    const tx = setup(adapter);
    await expect(service.bookCarrierShipment('user-1', 'seller-order-1', input)).rejects.toMatchObject({ code: 'CARRIER_BOOKING_OUTCOME_UNKNOWN' });
    expect(tx.shipment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ bookingStatus: 'UNKNOWN', bookingErrorCode: 'ETIMEDOUT' })
    }));
  });

  test('marks only explicitly definitive provider rejections FAILED', async () => {
    const adapter = { code: 'test_carrier', createShipment: jest.fn().mockRejectedValue(Object.assign(new Error('rejected'), { definitive: true, code: 'INVALID_DESTINATION' })), getTracking: jest.fn() };
    const tx = setup(adapter);
    await expect(service.bookCarrierShipment('user-1', 'seller-order-1', input)).rejects.toMatchObject({ code: 'CARRIER_BOOKING_REJECTED' });
    expect(tx.shipment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'shipment-1', bookingStatus: 'PENDING' },
      data: expect.objectContaining({ bookingStatus: 'FAILED', bookingErrorCode: 'INVALID_DESTINATION' })
    }));
    expect(tx.sellerOrder.update).toHaveBeenLastCalledWith({
      where: { id: 'seller-order-1' }, data: { fulfillmentStatus: 'UNFULFILLED' }
    });
  });


  test('rejects reuse of the same idempotency key for a different seller order', async () => {
    const adapter = { code: 'test_carrier', createShipment: jest.fn(), getTracking: jest.fn() };
    setup(adapter);
    prisma.$transaction.mockRejectedValueOnce({ code: 'P2002' });
    prisma.shipment.findFirst.mockResolvedValue({
      id: 'shipment-existing', sellerOrderId: 'another-order', carrier: 'test_carrier',
      bookingStatus: 'BOOKED', events: []
    });
    await expect(service.bookCarrierShipment('user-1', 'seller-order-1', input))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(adapter.createShipment).not.toHaveBeenCalled();
  });

  test('returns the existing shipment for a true same-order idempotent replay', async () => {
    const adapter = { code: 'test_carrier', createShipment: jest.fn(), getTracking: jest.fn() };
    setup(adapter);
    const existing = {
      id: 'shipment-existing', sellerOrderId: 'seller-order-1', carrier: 'test_carrier',
      bookingStatus: 'BOOKED', events: []
    };
    prisma.$transaction.mockRejectedValueOnce({ code: 'P2002' });
    prisma.shipment.findFirst.mockResolvedValue(existing);
    await expect(service.bookCarrierShipment('user-1', 'seller-order-1', input)).resolves.toBe(existing);
    expect(adapter.createShipment).not.toHaveBeenCalled();
  });

  test('rejects malformed tracking URLs from carrier booking responses as unknown outcomes', async () => {
    const adapter = {
      code: 'test_carrier',
      createShipment: jest.fn().mockResolvedValue({ trackingNumber: 'TRACK-1', trackingUrl: 'https://user:pass@example.com/track' }),
      getTracking: jest.fn()
    };
    const tx = setup(adapter);
    await expect(service.bookCarrierShipment('user-1', 'seller-order-1', input))
      .rejects.toMatchObject({ code: 'CARRIER_BOOKING_OUTCOME_UNKNOWN' });
    expect(tx.shipment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ bookingStatus: 'UNKNOWN', bookingErrorCode: 'INVALID_PROVIDER_RESPONSE' })
    }));
  });

  test('reconciles an ambiguous booking only from authoritative carrier evidence', async () => {
    const adapter = {
      code: 'test_carrier', createShipment: jest.fn(), getTracking: jest.fn(),
      reconcileShipment: jest.fn().mockResolvedValue({ outcome: 'FOUND', shipment: { trackingNumber: 'TRACK-RECOVERED' } })
    };
    registry.registerCarrier(adapter);
    prisma.sellerProfile.findUnique.mockResolvedValue({ id: 'seller-1', status: 'ACTIVE' });
    prisma.shipment.findFirst.mockResolvedValue({
      id: 'shipment-1', carrier: 'test_carrier', bookingStatus: 'UNKNOWN',
      bookingIdempotencyKey: input.idempotencyKey, sellerOrder: { sellerId: 'seller-1' }
    });
    prisma.shipment.updateMany.mockResolvedValue({ count: 1 });
    prisma.shipment.findUnique.mockResolvedValue({ id: 'shipment-1', bookingStatus: 'BOOKED', trackingNumber: 'TRACK-RECOVERED' });
    const result = await service.reconcileCarrierBooking('user-1', 'shipment-1');
    expect(adapter.reconcileShipment).toHaveBeenCalledWith({ idempotencyKey: input.idempotencyKey, providerShipmentId: undefined });
    expect(prisma.shipment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'shipment-1', bookingStatus: 'UNKNOWN' },
      data: expect.objectContaining({ bookingStatus: 'BOOKED', trackingNumber: 'TRACK-RECOVERED' })
    }));
    expect(result.bookingStatus).toBe('BOOKED');
  });


  test('marks an unknown booking failed only after authoritative not-found evidence', async () => {
    const adapter = {
      code: 'test_carrier', createShipment: jest.fn(), getTracking: jest.fn(),
      reconcileShipment: jest.fn().mockResolvedValue({ outcome: 'NOT_FOUND', definitive: true })
    };
    const tx = setup(adapter);
    prisma.sellerProfile.findUnique.mockResolvedValue({ id: 'seller-1', status: 'ACTIVE' });
    prisma.shipment.findFirst.mockResolvedValue({
      id: 'shipment-1', sellerOrderId: 'seller-order-1', carrier: 'test_carrier',
      bookingStatus: 'UNKNOWN', bookingIdempotencyKey: input.idempotencyKey
    });
    prisma.shipment.findUnique.mockResolvedValue({ id: 'shipment-1', bookingStatus: 'FAILED' });
    const result = await service.reconcileCarrierBooking('user-1', 'shipment-1');
    expect(tx.shipment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'shipment-1', bookingStatus: 'UNKNOWN' },
      data: { bookingStatus: 'FAILED', bookingErrorCode: 'PROVIDER_CONFIRMED_NOT_CREATED' }
    }));
    expect(tx.sellerOrder.update).toHaveBeenCalledWith({
      where: { id: 'seller-order-1' }, data: { fulfillmentStatus: 'UNFULFILLED' }
    });
    expect(result.bookingStatus).toBe('FAILED');
  });

  test('keeps an inconclusive carrier lookup in UNKNOWN state', async () => {
    const adapter = { code: 'test_carrier', createShipment: jest.fn(), getTracking: jest.fn(), reconcileShipment: jest.fn().mockResolvedValue({ outcome: 'PENDING' }) };
    registry.registerCarrier(adapter);
    prisma.sellerProfile.findUnique.mockResolvedValue({ id: 'seller-1', status: 'ACTIVE' });
    prisma.shipment.findFirst.mockResolvedValue({
      id: 'shipment-1', carrier: 'test_carrier', bookingStatus: 'UNKNOWN',
      bookingIdempotencyKey: input.idempotencyKey
    });
    prisma.shipment.findUnique.mockResolvedValue({ id: 'shipment-1', bookingStatus: 'UNKNOWN' });
    const result = await service.reconcileCarrierBooking('user-1', 'shipment-1');
    expect(prisma.shipment.updateMany).not.toHaveBeenCalled();
    expect(result.bookingStatus).toBe('UNKNOWN');
  });

});
