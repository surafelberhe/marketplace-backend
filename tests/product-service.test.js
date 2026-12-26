jest.mock("../src/config/prisma", () => ({
  sellerProfile: { findUnique: jest.fn() },
  product: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  category: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
  inventory: { updateMany: jest.fn(), findUnique: jest.fn() },
  inventoryMovement: {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  productImage: { deleteMany: jest.fn() },
  $transaction: jest.fn(),
}));
const prisma = require("../src/config/prisma");
const service = require("../src/services/product.service");

describe("seller product isolation", () => {
  beforeEach(() => jest.clearAllMocks());

  test("scopes product lookup to the authenticated seller's active store", async () => {
    prisma.sellerProfile.findUnique.mockResolvedValue({
      id: "seller-profile-1",
      status: "ACTIVE",
      store: { id: "owned-store-1", status: "ACTIVE" },
    });
    prisma.product.findFirst.mockResolvedValue(null);
    await expect(
      service.getProduct("seller-user-1", "product-1"),
    ).rejects.toMatchObject({ statusCode: 404, code: "PRODUCT_NOT_FOUND" });
    expect(prisma.product.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "product-1", storeId: "owned-store-1" },
      }),
    );
  });

  test("blocks product management when the seller's store is paused", async () => {
    prisma.sellerProfile.findUnique.mockResolvedValue({
      id: "seller-profile-1",
      status: "ACTIVE",
      store: { id: "store-1", status: "PAUSED" },
    });
    await expect(
      service.listProducts("seller-user-1", {}),
    ).rejects.toMatchObject({ statusCode: 403, code: "ACTIVE_STORE_REQUIRED" });
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });
});

describe("inventory adjustment", () => {
  function setupTx({
    onHand = 10,
    reserved = 3,
    version = 2,
    updateCount = 1,
  } = {}) {
    prisma.sellerProfile.findUnique.mockResolvedValue({
      id: "seller-profile-1",
      status: "ACTIVE",
      store: { id: "store-1", status: "ACTIVE" },
    });
    const tx = {
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: "product-1",
          inventory: { productId: "product-1", onHand, reserved, version },
        }),
      },
      inventory: {
        updateMany: jest.fn().mockResolvedValue({ count: updateCount }),
        findUnique: jest.fn().mockResolvedValue({
          productId: "product-1",
          onHand: onHand - 2,
          reserved,
          version: version + 1,
        }),
      },
      inventoryMovement: {
        create: jest.fn().mockResolvedValue({ id: "movement-1" }),
      },
    };
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    return tx;
  }

  test("updates stock with a version check and writes an audit movement", async () => {
    const tx = setupTx();
    const result = await service.adjustInventory("seller-user-1", "product-1", {
      quantityDelta: -2,
      type: "ADJUSTMENT",
      note: "Damaged packaging",
    });
    expect(tx.inventory.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productId: "product-1", version: 2, onHand: 10, reserved: 3 },
        data: { onHand: 8, version: { increment: 1 } },
      }),
    );
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productId: "product-1",
          actorId: "seller-user-1",
          quantityDelta: -2,
        }),
      }),
    );
    expect(result.available).toBe(5);
  });

  test("does not allow stock to fall below reserved inventory", async () => {
    const tx = setupTx();
    await expect(
      service.adjustInventory("seller-user-1", "product-1", {
        quantityDelta: -8,
        type: "ADJUSTMENT",
        note: "Incorrect count",
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "INSUFFICIENT_UNRESERVED_STOCK",
    });
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  test("rejects a stale concurrent inventory update", async () => {
    const tx = setupTx({ updateCount: 0 });
    await expect(
      service.adjustInventory("seller-user-1", "product-1", {
        quantityDelta: 1,
        type: "RESTOCK",
        note: "New delivery",
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "INVENTORY_CONFLICT" });
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });
});
