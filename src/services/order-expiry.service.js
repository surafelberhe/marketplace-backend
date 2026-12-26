const prisma = require('../config/prisma');
const AppError = require('../utils/app-error');

async function expirePendingOrders({ now = new Date(), batchSize = 100 } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('now must be a valid Date');
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) throw new TypeError('batchSize must be between 1 and 500');

  const candidates = await prisma.customerOrder.findMany({
    where: { status: 'PENDING_PAYMENT', expiresAt: { lte: now } },
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    take: batchSize,
    select: { id: true }
  });

  let expired = 0;
  let skipped = 0;
  for (const candidate of candidates) {
    try {
      const didExpire = await prisma.$transaction(async (tx) => {
        // Lock order first. Payment webhook state transitions use a conditional update on this row.
        const locked = await tx.$queryRaw`SELECT id FROM customer_orders WHERE id = ${candidate.id}::uuid FOR UPDATE`;
        if (!locked.length) return false;
        const order = await tx.customerOrder.findUnique({
          where: { id: candidate.id },
          include: { sellerOrders: { include: { items: true } } }
        });
        if (!order || order.status !== 'PENDING_PAYMENT' || order.expiresAt > now) return false;

        const changed = await tx.customerOrder.updateMany({
          where: { id: order.id, status: 'PENDING_PAYMENT', expiresAt: { lte: now } },
          data: { status: 'CANCELLED', expiredAt: now }
        });
        if (changed.count !== 1) return false;

        for (const sellerOrder of order.sellerOrders) {
          await tx.sellerOrder.updateMany({
            where: { id: sellerOrder.id, status: 'PENDING_PAYMENT' },
            data: { status: 'CANCELLED' }
          });
          for (const item of sellerOrder.items) {
            const inventory = await tx.inventory.findUnique({ where: { productId: item.productId } });
            if (!inventory || inventory.reserved < item.quantity) {
              throw new AppError(500, 'RESERVATION_INVARIANT_BROKEN', 'Unable to safely release an expired order reservation');
            }
            const released = await tx.inventory.updateMany({
              where: {
                productId: item.productId,
                version: inventory.version,
                reserved: inventory.reserved,
                onHand: inventory.onHand
              },
              data: { reserved: { decrement: item.quantity }, version: { increment: 1 } }
            });
            if (released.count !== 1) {
              throw new AppError(409, 'INVENTORY_CONFLICT', 'Inventory changed while expiring the order; retry the expiry job');
            }
          }
        }
        return true;
      }, { isolationLevel: 'Serializable', timeout: 15000 });
      if (didExpire) expired += 1;
      else skipped += 1;
    } catch (error) {
      if (error.code === 'P2034') { skipped += 1; continue; }
      throw error;
    }
  }
  return { examined: candidates.length, expired, skipped, hasMore: candidates.length === batchSize };
}

module.exports = { expirePendingOrders };
