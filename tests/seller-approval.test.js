jest.mock("../src/config/prisma", () => ({ $transaction: jest.fn() }));
const prisma = require("../src/config/prisma");
const service = require("../src/services/marketplace.service");

function transactionMocks(status = "PENDING") {
  return {
    sellerApplication: {
      findUnique: jest.fn().mockResolvedValue({ id: "application-1", applicantId: "applicant-1", status }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 })
    },
    sellerProfile: { create: jest.fn().mockResolvedValue({ id: "seller-profile-1" }) },
    role: { findUnique: jest.fn().mockResolvedValue({ id: "seller-role-id" }) },
    userRole: { upsert: jest.fn().mockResolvedValue({}) },
    sellerStatusEvent: { create: jest.fn().mockResolvedValue({}) }
  };
}

describe("seller application review transaction", () => {
  beforeEach(() => jest.clearAllMocks());

  test("grants SELLER role only inside an approved application transaction", async () => {
    const tx = transactionMocks();
    tx.sellerApplication.findUnique.mockResolvedValue({ id: "application-1", applicantId: "applicant-1", status: "PENDING" });
    tx.sellerApplication.findUnique.mockImplementationOnce(async () => ({ id: "application-1", applicantId: "applicant-1", status: "PENDING" }))
      .mockImplementationOnce(async () => ({ id: "application-1", status: "APPROVED" }));
    prisma.$transaction.mockImplementation((callback) => callback(tx));

    await service.reviewSellerApplication("application-1", "admin-1", { decision: "APPROVE" });

    expect(tx.sellerProfile.create).toHaveBeenCalledWith({ data: { userId: "applicant-1", status: "ACTIVE" } });
    expect(tx.userRole.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_roleId: { userId: "applicant-1", roleId: "seller-role-id" } }
    }));
    expect(tx.sellerStatusEvent.create).toHaveBeenCalled();
  });

  test("rejection records the decision without creating seller privileges", async () => {
    const tx = transactionMocks();
    tx.sellerApplication.findUnique.mockResolvedValue({ id: "application-1", applicantId: "applicant-1", status: "PENDING" });
    prisma.$transaction.mockImplementation((callback) => callback(tx));

    await service.reviewSellerApplication("application-1", "admin-1", { decision: "REJECT", reviewNote: "Missing documents" });

    expect(tx.sellerApplication.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "application-1", status: "PENDING" },
      data: expect.objectContaining({ status: "REJECTED", reviewNote: "Missing documents", reviewedById: "admin-1" })
    }));
    expect(tx.sellerProfile.create).not.toHaveBeenCalled();
    expect(tx.userRole.upsert).not.toHaveBeenCalled();
  });

  test("refuses to review an application that is no longer pending", async () => {
    const tx = transactionMocks("APPROVED");
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    await expect(service.reviewSellerApplication("application-1", "admin-1", { decision: "APPROVE" }))
      .rejects.toMatchObject({ statusCode: 409, code: "APPLICATION_ALREADY_REVIEWED" });
    expect(tx.userRole.upsert).not.toHaveBeenCalled();
  });
});
