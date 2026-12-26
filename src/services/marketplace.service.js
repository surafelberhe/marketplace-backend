const prisma = require("../config/prisma");
const AppError = require("../utils/app-error");

function toPublicApplication(application) {
  return application;
}
function slugify(value) {
  return value.normalize("NFC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 140);
}

async function getProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true, lastName: true, phoneNumber: true, avatarUrl: true, status: true, createdAt: true }
  });
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User profile was not found");
  return user;
}

async function updateProfile(userId, input) {
  try {
    return await prisma.user.update({
      where: { id: userId },
      data: input,
      select: { id: true, email: true, firstName: true, lastName: true, phoneNumber: true, avatarUrl: true, status: true, updatedAt: true }
    });
  } catch (error) {
    if (error.code === "P2025") throw new AppError(404, "USER_NOT_FOUND", "User profile was not found");
    throw error;
  }
}

async function submitSellerApplication(userId, input) {
  const existingSeller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (existingSeller) throw new AppError(409, "SELLER_ALREADY_ONBOARDED", "This account already has a seller profile");
  const pending = await prisma.sellerApplication.findFirst({ where: { applicantId: userId, status: "PENDING" }, select: { id: true } });
  if (pending) throw new AppError(409, "APPLICATION_ALREADY_PENDING", "You already have a pending seller application");
  try {
    return toPublicApplication(await prisma.sellerApplication.create({ data: { applicantId: userId, ...input } }));
  } catch (error) {
    if (error.code === "P2002") throw new AppError(409, "APPLICATION_ALREADY_PENDING", "You already have a pending seller application");
    throw error;
  }
}

async function listMyApplications(userId) {
  return prisma.sellerApplication.findMany({ where: { applicantId: userId }, orderBy: { createdAt: "desc" }, take: 50 });
}

async function listApplications(status = "PENDING") {
  return prisma.sellerApplication.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "asc" }, take: 100,
    include: { applicant: { select: { id: true, email: true, firstName: true, lastName: true } } }
  });
}

async function reviewSellerApplication(applicationId, adminId, input) {
  const now = new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const application = await tx.sellerApplication.findUnique({ where: { id: applicationId } });
      if (!application) throw new AppError(404, "APPLICATION_NOT_FOUND", "Seller application was not found");
      if (application.status !== "PENDING") throw new AppError(409, "APPLICATION_ALREADY_REVIEWED", "This seller application has already been reviewed");

      const claimed = await tx.sellerApplication.updateMany({
        where: { id: applicationId, status: "PENDING" },
        data: {
          status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED",
          reviewNote: input.reviewNote || null,
          reviewedById: adminId,
          reviewedAt: now
        }
      });
      if (claimed.count !== 1) throw new AppError(409, "APPLICATION_ALREADY_REVIEWED", "This seller application has already been reviewed");

      if (input.decision === "APPROVE") {
        const profile = await tx.sellerProfile.create({ data: { userId: application.applicantId, status: "ACTIVE" } });
        const sellerRole = await tx.role.findUnique({ where: { name: "SELLER" }, select: { id: true } });
        if (!sellerRole) throw new AppError(500, "SELLER_ROLE_MISSING", "System seller role is not configured");
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: application.applicantId, roleId: sellerRole.id } },
          update: {}, create: { userId: application.applicantId, roleId: sellerRole.id }
        });
        await tx.sellerStatusEvent.create({
          data: { sellerProfileId: profile.id, actorId: adminId, fromStatus: null, toStatus: "ACTIVE", reason: "Seller application approved" }
        });
      }
      return tx.sellerApplication.findUnique({ where: { id: applicationId } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error.code === "P2002") throw new AppError(409, "SELLER_PROFILE_EXISTS", "This applicant already has a seller profile");
    throw error;
  }
}

async function changeSellerStatus(sellerUserId, adminId, input) {
  return prisma.$transaction(async (tx) => {
    const seller = await tx.sellerProfile.findUnique({ where: { userId: sellerUserId } });
    if (!seller) throw new AppError(404, "SELLER_NOT_FOUND", "Seller profile was not found");
    if (seller.status === input.status) throw new AppError(409, "SELLER_STATUS_UNCHANGED", "Seller already has the requested status");
    const allowed = {
      ACTIVE: ["SUSPENDED", "DEACTIVATED"],
      SUSPENDED: ["ACTIVE", "DEACTIVATED"],
      DEACTIVATED: []
    };
    if (!allowed[seller.status].includes(input.status)) {
      throw new AppError(409, "INVALID_SELLER_STATUS_TRANSITION", `Cannot change seller status from ${seller.status} to ${input.status}`);
    }
    const updated = await tx.sellerProfile.updateMany({
      where: { id: seller.id, status: seller.status }, data: { status: input.status }
    });
    if (updated.count !== 1) throw new AppError(409, "SELLER_STATUS_CONFLICT", "Seller status changed concurrently; reload and retry");
    await tx.sellerStatusEvent.create({
      data: { sellerProfileId: seller.id, actorId: adminId, fromStatus: seller.status, toStatus: input.status, reason: input.reason }
    });
    return tx.sellerProfile.findUnique({ where: { id: seller.id }, include: { user: { select: { id: true, email: true } } } });
  }, { isolationLevel: "Serializable" });
}

async function getMyStore(sellerUserId) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: sellerUserId }, include: { store: true } });
  if (!seller || seller.status !== "ACTIVE") throw new AppError(403, "ACTIVE_SELLER_REQUIRED", "An active, approved seller account is required");
  return seller.store;
}

async function createStore(sellerUserId, input) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: sellerUserId }, select: { id: true, status: true } });
  if (!seller || seller.status !== "ACTIVE") throw new AppError(403, "ACTIVE_SELLER_REQUIRED", "An active, approved seller account is required");
  const slug = slugify(input.name);
  if (!slug) throw new AppError(400, "INVALID_STORE_NAME", "Store name must contain letters or numbers");
  try {
    return await prisma.store.create({ data: { sellerId: seller.id, name: input.name, slug, description: input.description, logoUrl: input.logoUrl } });
  } catch (error) {
    if (error.code === "P2002") throw new AppError(409, "STORE_ALREADY_EXISTS_OR_SLUG_TAKEN", "A store already exists for this seller or the store URL is taken");
    throw error;
  }
}

async function updateMyStore(sellerUserId, input) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: sellerUserId }, include: { store: true } });
  if (!seller || seller.status !== "ACTIVE") throw new AppError(403, "ACTIVE_SELLER_REQUIRED", "An active, approved seller account is required");
  if (!seller.store) throw new AppError(404, "STORE_NOT_FOUND", "Create your store before updating it");
  const data = { ...input };
  if (input.name) {
    data.slug = slugify(input.name);
    if (!data.slug) throw new AppError(400, "INVALID_STORE_NAME", "Store name must contain letters or numbers");
  }
  try {
    return await prisma.store.update({ where: { id: seller.store.id }, data });
  } catch (error) {
    if (error.code === "P2002") throw new AppError(409, "STORE_SLUG_TAKEN", "That store URL is already in use");
    throw error;
  }
}

module.exports = {
  getProfile, updateProfile, submitSellerApplication, listMyApplications,
  listApplications, reviewSellerApplication, changeSellerStatus,
  getMyStore, createStore, updateMyStore
};
