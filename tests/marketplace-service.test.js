jest.mock("../src/config/prisma", () => ({
  sellerProfile: { findUnique: jest.fn() },
  store: { update: jest.fn() }
}));
const prisma = require("../src/config/prisma");
const service = require("../src/services/marketplace.service");

describe("seller store isolation", () => {
  beforeEach(() => jest.clearAllMocks());

  test("reads only the store associated with the authenticated seller profile", async () => {
    prisma.sellerProfile.findUnique.mockResolvedValue({ userId: "seller-user-1", status: "ACTIVE", store: { id: "store-1" } });
    await expect(service.getMyStore("seller-user-1")).resolves.toEqual({ id: "store-1" });
    expect(prisma.sellerProfile.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "seller-user-1" } }));
  });

  test("updates the store discovered through the authenticated seller, not a client-supplied store ID", async () => {
    prisma.sellerProfile.findUnique.mockResolvedValue({
      userId: "seller-user-1", status: "ACTIVE", store: { id: "owned-store" }
    });
    prisma.store.update.mockResolvedValue({ id: "owned-store", name: "New Name" });
    await service.updateMyStore("seller-user-1", { name: "New Name" });
    expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "owned-store" } }));
    expect(prisma.store.update.mock.calls[0][0].where).not.toHaveProperty("id", "attacker-store");
  });

  test("does not allow suspended sellers to update stores", async () => {
    prisma.sellerProfile.findUnique.mockResolvedValue({ userId: "seller-user-1", status: "SUSPENDED", store: { id: "store-1" } });
    await expect(service.updateMyStore("seller-user-1", { name: "Blocked" })).rejects.toMatchObject({ statusCode: 403 });
    expect(prisma.store.update).not.toHaveBeenCalled();
  });
});
