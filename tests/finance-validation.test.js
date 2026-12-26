const schemas = require('../src/validation/finance.schemas');
const { Prisma } = require('@prisma/client');
const { calculateAvailable } = require('../src/services/finance.service');

describe('finance validation', () => {
  test('accepts a positive two-decimal payout and opaque destination reference', () => {
    expect(schemas.payoutCreate.safeParse({
      amount: '125.50', currencyCode: 'ETB', idempotencyKey: 'payout-key-001',
      destinationRef: 'beneficiary:token_001'
    }).success).toBe(true);
  });
  test.each(['0', '-1.00', '1.234', '1e3', '1000000000000.00'])('rejects invalid payout amount %s', amount => {
    expect(schemas.payoutCreate.safeParse({
      amount, currencyCode: 'ETB', idempotencyKey: 'payout-key-001',
      destinationRef: 'beneficiary:token_001'
    }).success).toBe(false);
  });
  test('rejects a raw account-like destination containing spaces or unsupported characters', () => {
    expect(schemas.payoutCreate.safeParse({
      amount: '10.00', currencyCode: 'ETB', idempotencyKey: 'payout-key-001',
      destinationRef: 'Bank account 123456'
    }).success).toBe(false);
  });
  test('bounds commission rate to 100 percent', () => {
    expect(schemas.commissionCreate.safeParse({ currencyCode: 'ETB', rateBps: 10000 }).success).toBe(true);
    expect(schemas.commissionCreate.safeParse({ currencyCode: 'ETB', rateBps: 10001 }).success).toBe(false);
  });
});

describe('seller ledger balance calculation', () => {
  test('subtracts holds, adds releases, and keeps currencies separate using decimal arithmetic', () => {
    const entries = [
      { type: 'SALE_CREDIT', amount: new Prisma.Decimal('100.10'), currencyCode: 'ETB' },
      { type: 'PAYOUT_HOLD', amount: new Prisma.Decimal('40.05'), currencyCode: 'ETB' },
      { type: 'PAYOUT_RELEASE', amount: new Prisma.Decimal('10.00'), currencyCode: 'ETB' },
      { type: 'SALE_CREDIT', amount: new Prisma.Decimal('20.00'), currencyCode: 'USD' },
      { type: 'PAYOUT_PAID', amount: new Prisma.Decimal('30.00'), currencyCode: 'ETB' }
    ];
    expect(calculateAvailable(entries, 'ETB').toFixed(2)).toBe('70.05');
    expect(calculateAvailable(entries, 'USD').toFixed(2)).toBe('20.00');
  });
});
