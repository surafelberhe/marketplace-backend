const { bootstrapAdmin } = require("../scripts/bootstrap-admin");

function makePrisma({ user, adminCount = 0, role = { id: "admin-role" } } = {}) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    role: { findUnique: jest.fn().mockResolvedValue(role) },
    userRole: {
      count: jest.fn().mockResolvedValue(adminCount),
      create: jest.fn().mockResolvedValue({})
    },
    user: { findUnique: jest.fn().mockResolvedValue(user) }
  };
  const prisma = {
    $transaction: jest.fn(async (callback) => callback(tx)),
    tx
  };
  return prisma;
}

const verifiedUser = {
  id: "user-1",
  email: "admin@example.test",
  status: "ACTIVE",
  emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z")
};

test("promotes an existing verified active user when no administrator exists", async () => {
  const prisma = makePrisma({ user: verifiedUser });
  const result = await bootstrapAdmin(prisma, " ADMIN@example.test ");
  expect(result).toEqual({ userId: "user-1", email: "admin@example.test" });
  expect(prisma.tx.userRole.create).toHaveBeenCalledWith({
    data: { userId: "user-1", roleId: "admin-role" }
  });
  expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
    isolationLevel: "ReadCommitted"
  });
  expect(prisma.tx.$queryRaw).toHaveBeenCalledTimes(1);
});

test("refuses to create another administrator", async () => {
  const prisma = makePrisma({ user: verifiedUser, adminCount: 1 });
  await expect(bootstrapAdmin(prisma, verifiedUser.email)).rejects.toMatchObject({
    code: "ADMIN_ALREADY_EXISTS"
  });
  expect(prisma.tx.userRole.create).not.toHaveBeenCalled();
});

test("refuses an unverified or inactive account", async () => {
  const prisma = makePrisma({ user: { ...verifiedUser, status: "PENDING_VERIFICATION", emailVerifiedAt: null } });
  await expect(bootstrapAdmin(prisma, verifiedUser.email)).rejects.toMatchObject({
    code: "ADMIN_USER_NOT_VERIFIED"
  });
  expect(prisma.tx.userRole.create).not.toHaveBeenCalled();
});

test("refuses an unknown email and a missing ADMIN role", async () => {
  const missingUserPrisma = makePrisma({ user: null });
  await expect(bootstrapAdmin(missingUserPrisma, verifiedUser.email)).rejects.toMatchObject({
    code: "ADMIN_USER_NOT_FOUND"
  });

  const missingRolePrisma = makePrisma({ user: verifiedUser, role: null });
  await expect(bootstrapAdmin(missingRolePrisma, verifiedUser.email)).rejects.toMatchObject({
    code: "ADMIN_ROLE_MISSING"
  });
});

test("rejects malformed email input", async () => {
  const prisma = makePrisma({ user: verifiedUser });
  await expect(bootstrapAdmin(prisma, "not-an-email")).rejects.toMatchObject({
    code: "INVALID_ADMIN_EMAIL"
  });
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
