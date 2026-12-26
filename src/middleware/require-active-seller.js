const prisma = require("../config/prisma");
const AppError = require("../utils/app-error");

async function requireActiveSeller(req, res, next) {
  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: req.auth.userId },
      select: { id: true, status: true, store: { select: { id: true, status: true } } }
    });
    if (!seller || seller.status !== "ACTIVE") {
      throw new AppError(403, "ACTIVE_SELLER_REQUIRED", "An active, approved seller account is required");
    }
    req.seller = seller;
    return next();
  } catch (error) { return next(error); }
}
module.exports = requireActiveSeller;
