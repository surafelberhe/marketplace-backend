const {
  productCreateSchema, inventoryAdjustmentSchema, catalogQuerySchema
} = require("../src/validation/product.schemas");

describe("product and inventory validation", () => {
  const validProduct = {
    name: "Coffee Beans",
    sku: "COFFEE-001",
    price: "125.50",
    currencyCode: "etb",
    initialStock: 12,
    images: [{ url: "https://cdn.example.com/coffee.jpg" }]
  };

  test("accepts decimal string prices and normalizes currency code", () => {
    const result = productCreateSchema.parse(validProduct);
    expect(result.price).toBe("125.50");
    expect(result.currencyCode).toBe("ETB");
  });

  test("rejects floating point prices, excess currency precision, and non-HTTPS image URLs", () => {
    expect(productCreateSchema.safeParse({ ...validProduct, price: 1.25 }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, price: "125.501" }).success).toBe(false);
    expect(productCreateSchema.safeParse({
      ...validProduct, images: [{ url: "http://example.com/image.jpg" }]
    }).success).toBe(false);
  });

  test("enforces quantity direction for restock and damage movements", () => {
    const cases = [
      { quantityDelta: 2, type: "RESTOCK", expected: true },
      { quantityDelta: -2, type: "RESTOCK", expected: false },
      { quantityDelta: -2, type: "DAMAGE", expected: true },
      { quantityDelta: 2, type: "DAMAGE", expected: false }
    ];

    for (const { quantityDelta, type, expected } of cases) {
      const result = inventoryAdjustmentSchema.safeParse({
        quantityDelta,
        type,
        note: "Inventory movement"
      });

      expect(result.success).toBe(expected);
    }
  });

  test("bounds catalog pagination", () => {
    expect(catalogQuerySchema.safeParse({ page: "1", limit: "20" }).success).toBe(true);
    expect(catalogQuerySchema.safeParse({ page: "0", limit: "1000" }).success).toBe(false);
  });
});
