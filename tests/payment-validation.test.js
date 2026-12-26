const schemas = require('../src/validation/payment.schemas');
describe('payment validation', () => {
  test('accepts a valid UUID order id', () => {
    expect(schemas.orderParams.safeParse({ orderId: '123e4567-e89b-42d3-a456-426614174000' }).success).toBe(true);
  });
  test('rejects malformed order ids and unexpected keys', () => {
    expect(schemas.orderParams.safeParse({ orderId: 'not-a-uuid' }).success).toBe(false);
    expect(schemas.orderParams.safeParse({ orderId: '123e4567-e89b-42d3-a456-426614174000', userId: 'attacker' }).success).toBe(false);
  });
  test('requires bounded idempotency keys with safe characters', () => {
    expect(schemas.idempotencyHeader.safeParse('checkout:request-0001').success).toBe(true);
    expect(schemas.idempotencyHeader.safeParse('short').success).toBe(false);
    expect(schemas.idempotencyHeader.safeParse('bad key value').success).toBe(false);
    expect(schemas.idempotencyHeader.safeParse('x'.repeat(121)).success).toBe(false);
  });
  test('accepts only normalized provider codes', () => {
    expect(schemas.webhookParams.safeParse({ providerCode: 'provider_1' }).success).toBe(true);
    expect(schemas.webhookParams.safeParse({ providerCode: 'Provider 1' }).success).toBe(false);
  });
});
