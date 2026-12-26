const schemas = require("../src/validation/marketplace.schemas");

describe("Phase 5 request validation", () => {
  test("profile cannot change email, roles, or status", () => {
    expect(schemas.profileSchema.safeParse({ firstName: "Aster", email: "attacker@example.com" }).success).toBe(false);
    expect(schemas.profileSchema.safeParse({ roles: ["ADMIN"] }).success).toBe(false);
    expect(schemas.profileSchema.safeParse({ status: "ACTIVE" }).success).toBe(false);
  });

  test("seller application rejects client-supplied approval or role fields", () => {
    const input = {
      legalName: "Example Trading PLC", displayName: "Example Shop", businessType: "Retail",
      contactPhone: "+251911000000", addressLine: "Main Road 10", city: "Addis Ababa", country: "Ethiopia",
      status: "APPROVED", roles: ["SELLER"]
    };
    expect(schemas.sellerApplicationSchema.safeParse(input).success).toBe(false);
  });

  test("rejection requires an explanatory review note", () => {
    expect(schemas.reviewSchema.safeParse({ decision: "REJECT" }).success).toBe(false);
    expect(schemas.reviewSchema.safeParse({ decision: "APPROVE" }).success).toBe(true);
    expect(schemas.reviewSchema.safeParse({ decision: "REJECT", reviewNote: "Missing business documents" }).success).toBe(true);
  });

  test("store update must contain at least one allowed field", () => {
    expect(schemas.storeUpdateSchema.safeParse({}).success).toBe(false);
    expect(schemas.storeUpdateSchema.safeParse({ name: "My Shop" }).success).toBe(true);
    expect(schemas.storeUpdateSchema.safeParse({ ownerId: "other-user" }).success).toBe(false);
  });
});
