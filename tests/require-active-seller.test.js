jest.mock("../src/config/prisma", () => ({
  sellerProfile: { findUnique: jest.fn() }
}));
const prisma = require("../src/config/prisma");
const requireActiveSeller = require("../src/middleware/require-active-seller");

describe("requireActiveSeller", () => {
  const req = { auth: { userId: "user-1" } };
  let res; let next;
  beforeEach(() => { jest.clearAllMocks(); res = {}; next = jest.fn(); });

  test("loads seller profile by authenticated user ID and allows active seller", async () => {
    const seller = { id: "seller-1", status: "ACTIVE", store: null };
    prisma.sellerProfile.findUnique.mockResolvedValue(seller);
    await requireActiveSeller(req, res, next);
    expect(prisma.sellerProfile.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-1" } }));
    expect(req.seller).toEqual(seller);
    expect(next).toHaveBeenCalledWith();
  });

  test.each([null, { id: "seller-1", status: "SUSPENDED" }])("blocks missing or inactive seller profiles", async (seller) => {
    prisma.sellerProfile.findUnique.mockResolvedValue(seller);
    await requireActiveSeller(req, res, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: "ACTIVE_SELLER_REQUIRED", statusCode: 403 }));
  });
});
