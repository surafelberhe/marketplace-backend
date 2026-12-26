const schemas = require("../src/validation/order.schemas");

describe("order request validation", () => {
  test("accepts positive bounded quantities", () => {
    expect(schemas.addItem.safeParse({quantity:2}).success).toBe(true);
    expect(schemas.addItem.safeParse({quantity:0}).success).toBe(false);
    expect(schemas.addItem.safeParse({quantity:100001}).success).toBe(false);
  });
  test("allows zero only for quantity replacement (remove)", () => {
    expect(schemas.updateItem.safeParse({quantity:0}).success).toBe(true);
    expect(schemas.updateItem.safeParse({quantity:-1}).success).toBe(false);
  });
  test("rejects unexpected fields", () => {
    expect(schemas.addItem.safeParse({quantity:1,price:"0.01"}).success).toBe(false);
  });
  test("requires UUID resource identifiers", () => {
    expect(schemas.productParams.safeParse({productId:"not-a-uuid"}).success).toBe(false);
  });
});
