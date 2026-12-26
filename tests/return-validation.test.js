const schemas = require('../src/validation/return.schemas');

describe('return validation', () => {
  const valid = {
    sellerOrderId: '11111111-1111-4111-8111-111111111111',
    reason: 'Item arrived damaged',
    items: [{ orderItemId: '22222222-2222-4222-8222-222222222222', quantity: 1 }]
  };

  test('accepts a valid item-level return request', () => {
    expect(schemas.create.safeParse(valid).success).toBe(true);
  });

  test('rejects zero quantities and empty item lists', () => {
    expect(schemas.create.safeParse({ ...valid, items: [{ ...valid.items[0], quantity: 0 }] }).success).toBe(false);
    expect(schemas.create.safeParse({ ...valid, items: [] }).success).toBe(false);
  });

  test('rejects unknown fields', () => {
    expect(schemas.create.safeParse({ ...valid, refundAmount: '1.00' }).success).toBe(false);
  });

  test('requires an opaque external refund reference', () => {
    expect(schemas.refund.safeParse({ providerRefundReference: 'provider-ref-123' }).success).toBe(true);
    expect(schemas.refund.safeParse({ providerRefundReference: 'account number 123' }).success).toBe(false);
  });
});
