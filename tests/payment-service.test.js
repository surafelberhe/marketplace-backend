jest.mock('../src/config/prisma', () => ({
  paymentAttempt: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
  customerOrder: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
  paymentWebhookEvent: { create: jest.fn() },
  paymentTransaction: { create: jest.fn() },
  sellerOrder: { updateMany: jest.fn() },
  refundRequest: { create: jest.fn() },
  $transaction: jest.fn()
}));
jest.mock('../src/payments/provider-registry', () => ({ getProvider: jest.fn() }));

const { Prisma } = require('@prisma/client');
const prisma = require('../src/config/prisma');
const providers = require('../src/payments/provider-registry');
const service = require('../src/services/payment.service');

const rawBody = Buffer.from('{"event":"payment.succeeded"}');
const paymentAttempt = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  orderId: '123e4567-e89b-42d3-a456-426614174001',
  userId: '123e4567-e89b-42d3-a456-426614174002',
  providerCode: 'testpay', providerReference: 'provider-ref-1',
  status: 'PENDING', amount: new Prisma.Decimal('25.00'), currencyCode: 'ETB'
};

function transactionMocks() {
  return {
    paymentWebhookEvent: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: paymentAttempt.id }]),
    paymentAttempt: { findFirst: jest.fn().mockResolvedValue(paymentAttempt), update: jest.fn().mockResolvedValue({}) },
    paymentTransaction: { create: jest.fn().mockResolvedValue({}) },
    customerOrder: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue({ status: 'PAID' }) },
    sellerOrder: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([{
        id: '123e4567-e89b-42d3-a456-426614174003',
        sellerId: '123e4567-e89b-42d3-a456-426614174004',
        subtotal: new Prisma.Decimal('25.00'), currencyCode: 'ETB'
      }])
    },
    commissionRule: { findFirst: jest.fn().mockResolvedValue({
      id: '123e4567-e89b-42d3-a456-426614174005', rateBps: 1000
    }) },
    sellerSettlement: { create: jest.fn().mockResolvedValue({ id: 'settlement-1' }) },
    sellerLedgerEntry: { create: jest.fn().mockResolvedValue({}) },
    refundRequest: { create: jest.fn().mockResolvedValue({}) }
  };
}
function providerWith(event) {
  return { code: 'testpay', createCheckout: jest.fn(), verifyWebhook: jest.fn().mockResolvedValue(event) };
}
function event(overrides = {}) {
  return { eventId: 'evt-1', providerReference: 'provider-ref-1', type: 'payment.succeeded', amount: '25.00', currencyCode: 'ETB', ...overrides };
}

beforeEach(() => jest.clearAllMocks());

describe('payment service', () => {
  test('does not create a payment when no provider is configured', async () => {
    prisma.paymentAttempt.findUnique.mockResolvedValue(null);
    providers.getProvider.mockReturnValue(null);
    await expect(service.createPaymentIntent(paymentAttempt.userId, paymentAttempt.orderId, 'checkout-key-001'))
      .rejects.toMatchObject({ statusCode: 503, code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
    expect(prisma.paymentAttempt.create).not.toHaveBeenCalled();
  });

  test('returns the existing attempt for a repeated customer idempotency key', async () => {
    prisma.paymentAttempt.findUnique.mockResolvedValue({ ...paymentAttempt, checkoutUrl: 'https://pay.example/checkout', expiresAt: null, createdAt: new Date(), updatedAt: new Date() });
    const result = await service.createPaymentIntent(paymentAttempt.userId, paymentAttempt.orderId, 'checkout-key-001');
    expect(result.id).toBe(paymentAttempt.id);
    expect(providers.getProvider).not.toHaveBeenCalled();
  });

  test('rejects reuse of an idempotency key for a different order', async () => {
    prisma.paymentAttempt.findUnique.mockResolvedValue({
      ...paymentAttempt, orderId: '123e4567-e89b-42d3-a456-426614174099',
      checkoutUrl: 'https://pay.example/checkout', expiresAt: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    await expect(service.createPaymentIntent(paymentAttempt.userId, paymentAttempt.orderId, 'checkout-key-001'))
      .rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(providers.getProvider).not.toHaveBeenCalled();
    expect(prisma.paymentAttempt.create).not.toHaveBeenCalled();
  });

  test('successful webhook captures funds and atomically marks customer and seller orders paid', async () => {
    const tx = transactionMocks();
    prisma.$transaction.mockImplementation(callback => callback(tx));
    providers.getProvider.mockReturnValue(providerWith(event()));
    const result = await service.processWebhook('testpay', rawBody, {});
    expect(result.status).toBe('SUCCEEDED');
    expect(tx.paymentTransaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'CAPTURE', idempotencyKey: `capture:${paymentAttempt.id}` }) }));
    expect(tx.customerOrder.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: paymentAttempt.orderId, status: 'PENDING_PAYMENT' }, data: { status: 'PAID' } }));
    expect(tx.sellerOrder.updateMany).toHaveBeenCalled();
    expect(tx.sellerSettlement.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        grossAmount: new Prisma.Decimal('25.00'),
        commissionAmount: new Prisma.Decimal('2.50'),
        netAmount: new Prisma.Decimal('22.50'),
        rateBps: 1000
      })
    }));
    expect(tx.sellerLedgerEntry.create).not.toHaveBeenCalled();
  });

  test('late successful payment for a cancelled order creates a refund review request', async () => {
    const tx = transactionMocks();
    tx.customerOrder.updateMany.mockResolvedValue({ count: 0 });
    tx.customerOrder.findUnique.mockResolvedValue({ status: 'CANCELLED' });
    prisma.$transaction.mockImplementation(callback => callback(tx));
    providers.getProvider.mockReturnValue(providerWith(event()));
    await service.processWebhook('testpay', rawBody, {});
    expect(tx.refundRequest.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ amount: new Prisma.Decimal('25.00'), reason: expect.stringContaining('cancelled') }) }));
    expect(tx.sellerOrder.updateMany).not.toHaveBeenCalled();
  });

  test.each(['FAILED', 'CANCELLED'])(
    'accepts a late successful capture after an earlier %s event', async previousStatus => {
      const tx = transactionMocks();
      tx.paymentAttempt.findFirst.mockResolvedValue({ ...paymentAttempt, status: previousStatus });
      prisma.$transaction.mockImplementation(callback => callback(tx));
      providers.getProvider.mockReturnValue(providerWith(event()));
      const result = await service.processWebhook('testpay', rawBody, {});
      expect(result.status).toBe('SUCCEEDED');
      expect(tx.paymentAttempt.update).toHaveBeenCalledWith({ where: { id: paymentAttempt.id }, data: { status: 'SUCCEEDED' } });
      expect(tx.paymentTransaction.create).toHaveBeenCalled();
      expect(tx.customerOrder.updateMany).toHaveBeenCalled();
    }
  );

  test('requests refund review when a second payment attempt succeeds after the order is already paid', async () => {
    const tx = transactionMocks();
    tx.customerOrder.updateMany.mockResolvedValue({ count: 0 });
    tx.customerOrder.findUnique.mockResolvedValue({ status: 'PAID' });
    prisma.$transaction.mockImplementation(callback => callback(tx));
    providers.getProvider.mockReturnValue(providerWith(event()));
    await service.processWebhook('testpay', rawBody, {});
    expect(tx.refundRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ reason: expect.stringContaining('duplicate charge') })
    }));
    expect(tx.sellerOrder.updateMany).not.toHaveBeenCalled();
  });

  test('failed payment webhook changes the attempt to FAILED without a capture', async () => {
    const tx = transactionMocks();
    prisma.$transaction.mockImplementation(callback => callback(tx));
    providers.getProvider.mockReturnValue(providerWith(event({ type: 'payment.failed' })));
    const result = await service.processWebhook('testpay', rawBody, {});
    expect(result.status).toBe('FAILED');
    expect(tx.paymentAttempt.update).toHaveBeenCalledWith({ where: { id: paymentAttempt.id }, data: { status: 'FAILED' } });
    expect(tx.paymentTransaction.create).not.toHaveBeenCalled();
  });

  test('rejects invalid webhook signatures', async () => {
    const provider = providerWith(event());
    provider.verifyWebhook.mockRejectedValue(new Error('bad signature'));
    providers.getProvider.mockReturnValue(provider);
    await expect(service.processWebhook('testpay', rawBody, {})).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_WEBHOOK_SIGNATURE' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test('does not acknowledge a webhook whose payment reference has not been persisted', async () => {
    const tx = transactionMocks();
    tx.paymentAttempt.findFirst.mockResolvedValue(null);
    prisma.$transaction.mockImplementation(callback => callback(tx));
    providers.getProvider.mockReturnValue(providerWith(event()));
    await expect(service.processWebhook('testpay', rawBody, {})).rejects.toMatchObject({ statusCode: 404, code: 'PAYMENT_ATTEMPT_NOT_FOUND' });
  });
});
