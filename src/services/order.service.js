const { Prisma } = require("@prisma/client");
const crypto = require("crypto");
const prisma = require("../config/prisma");
const AppError = require("../utils/app-error");
const env = require("../config/env");
const { getCurrency } = require("../config/markets");

const cartInclude = {
  items: {
    orderBy: { createdAt: "asc" },
    include: {
      product: {
        select: {
          id: true, name: true, sku: true, price: true, currencyCode: true, status: true,
          store: { select: { id: true, name: true, status: true, seller: { select: { id: true, status: true } } } },
          inventory: { select: { onHand: true, reserved: true } },
          images: { orderBy: { position: "asc" }, take: 1, select: { url: true, altText: true } }
        }
      }
    }
  }
};

function shapeCart(cart) {
  const items = cart.items.map(({ product, ...item }) => ({
    id: item.id, productId: product.id, name: product.name, sku: product.sku,
    quantity: item.quantity, unitPrice: product.price.toString(), currencyCode: product.currencyCode,
    lineTotal: new Prisma.Decimal(product.price).mul(item.quantity).toFixed(getCurrency(product.currencyCode)?.minorUnits ?? 2),
    available: product.inventory ? product.inventory.onHand - product.inventory.reserved : 0,
    productStatus: product.status, store: product.store, image: product.images[0] || null
  }));
  const currencies = [...new Set(items.map(x => x.currencyCode))];
  const subtotal = items.reduce((sum, item) => sum.plus(item.lineTotal), new Prisma.Decimal(0));
  const currencyCode = currencies.length === 1 ? currencies[0] : null;
  return { id: cart.id, items, currencyCode,
    mixedCurrencies: currencies.length > 1,
    subtotal: currencyCode ? subtotal.toFixed(getCurrency(currencyCode)?.minorUnits ?? 2) : null };
}

async function getOrCreateCart(userId, tx = prisma) {
  return tx.cart.upsert({ where: { userId }, update: {}, create: { userId } });
}

async function getCart(userId) {
  const cart = await getOrCreateCart(userId);
  const full = await prisma.cart.findUnique({ where: { id: cart.id }, include: cartInclude });
  return shapeCart(full);
}

async function addCartItem(userId, productId, quantity) {
  return prisma.$transaction(async tx => {
    const product = await tx.product.findFirst({
      where: { id: productId, status: "ACTIVE", store: { status: "ACTIVE", seller: { status: "ACTIVE" } },
        OR: [{ categoryId: null }, { category: { isActive: true } }] },
      include: { inventory: true }
    });
    if (!product) throw new AppError(404, "PRODUCT_UNAVAILABLE", "Product is not available");
    const available = product.inventory ? product.inventory.onHand - product.inventory.reserved : 0;
    if (available < quantity) throw new AppError(409, "INSUFFICIENT_STOCK", "Requested quantity is not currently available");
    const cart = await getOrCreateCart(userId, tx);
    const existing = await tx.cartItem.findUnique({ where: { cartId_productId: { cartId: cart.id, productId } } });
    const nextQuantity = (existing?.quantity || 0) + quantity;
    if (nextQuantity > 100000) throw new AppError(400, "CART_QUANTITY_LIMIT", "Cart quantity exceeds the allowed limit");
    if (nextQuantity > available) throw new AppError(409, "INSUFFICIENT_STOCK", "Cart quantity exceeds currently available stock");
    await tx.cartItem.upsert({
      where: { cartId_productId: { cartId: cart.id, productId } },
      update: { quantity: nextQuantity }, create: { cartId: cart.id, productId, quantity }
    });
    return shapeCart(await tx.cart.findUnique({ where: { id: cart.id }, include: cartInclude }));
  }, { isolationLevel: "Serializable" });
}

async function updateCartItem(userId, productId, quantity) {
  return prisma.$transaction(async tx => {
    const cart = await tx.cart.findUnique({ where: { userId } });
    if (!cart) throw new AppError(404, "CART_NOT_FOUND", "Cart was not found");
    const item = await tx.cartItem.findUnique({ where: { cartId_productId: { cartId: cart.id, productId } } });
    if (!item) throw new AppError(404, "CART_ITEM_NOT_FOUND", "Cart item was not found");
    if (quantity === 0) await tx.cartItem.delete({ where: { id: item.id } });
    else {
      const product = await tx.product.findFirst({ where: { id: productId, status: "ACTIVE", store: { status: "ACTIVE", seller: { status: "ACTIVE" } } }, include: { inventory: true } });
      const available = product?.inventory ? product.inventory.onHand - product.inventory.reserved : 0;
      if (!product || quantity > available) throw new AppError(409, "INSUFFICIENT_STOCK", "Requested quantity is not currently available");
      await tx.cartItem.update({ where: { id: item.id }, data: { quantity } });
    }
    return shapeCart(await tx.cart.findUnique({ where: { id: cart.id }, include: cartInclude }));
  }, { isolationLevel: "Serializable" });
}

async function removeCartItem(userId, productId) {
  const cart = await prisma.cart.findUnique({ where: { userId } });
  if (!cart) throw new AppError(404, "CART_NOT_FOUND", "Cart was not found");
  const result = await prisma.cartItem.deleteMany({ where: { cartId: cart.id, productId } });
  if (!result.count) throw new AppError(404, "CART_ITEM_NOT_FOUND", "Cart item was not found");
  return getCart(userId);
}

async function checkout(userId) {
  try {
    return await prisma.$transaction(async tx => {
      const cart = await tx.cart.upsert({ where: { userId }, update: {}, create: { userId } });
      await tx.$queryRaw`SELECT id FROM carts WHERE id = ${cart.id}::uuid FOR UPDATE`;
      const rows = await tx.cartItem.findMany({
        where: { cartId: cart.id }, orderBy: { productId: "asc" },
        include: { product: { include: { inventory: true, store: { include: { seller: true } } } } }
      });
      if (!rows.length) throw new AppError(400, "EMPTY_CART", "Add products to your cart before checkout");

      const currencies = new Set();
      const grouped = new Map();
      let subtotal = new Prisma.Decimal(0);
      for (const row of rows) {
        const p = row.product;
        if (p.status !== "ACTIVE" || p.store.status !== "ACTIVE" || p.store.seller.status !== "ACTIVE" ||
            (p.categoryId && !(await tx.category.findFirst({ where: { id: p.categoryId, isActive: true }, select: { id: true } })))) {
          throw new AppError(409, "PRODUCT_UNAVAILABLE", `Product ${p.name} is no longer available`);
        }
        if (!p.inventory) throw new AppError(409, "INSUFFICIENT_STOCK", `Product ${p.name} has no inventory`);
        const inv = p.inventory;
        const available = inv.onHand - inv.reserved;
        if (available < row.quantity) throw new AppError(409, "INSUFFICIENT_STOCK", `Insufficient stock for ${p.name}`);
        currencies.add(p.currencyCode);
        const line = new Prisma.Decimal(p.price).mul(row.quantity);
        subtotal = subtotal.plus(line);
        const sellerId = p.store.seller.id;
        if (!grouped.has(sellerId)) grouped.set(sellerId, { sellerId, currencyCode: p.currencyCode, subtotal: new Prisma.Decimal(0), items: [] });
        const group = grouped.get(sellerId);
        if (group.currencyCode !== p.currencyCode) throw new AppError(409, "MIXED_CURRENCY_SELLER_ORDER", "A seller order cannot contain multiple currencies");
        group.subtotal = group.subtotal.plus(line);
        group.items.push({ row, product: p, line });
      }
      if (currencies.size !== 1) throw new AppError(409, "MIXED_CURRENCY_CART", "Checkout requires all cart items to use the same currency");
      // Reserve each SKU with optimistic compare-and-swap. Any failure rolls back every reservation and order row.
      for (const row of rows) {
        const inv = row.product.inventory;
        const changed = await tx.inventory.updateMany({
          where: { productId: row.productId, version: inv.version, onHand: inv.onHand, reserved: inv.reserved },
          data: { reserved: { increment: row.quantity }, version: { increment: 1 } }
        });
        if (changed.count !== 1) throw new AppError(409, "INVENTORY_CONFLICT", "Inventory changed during checkout; reload and retry");
      }
      const currencyCode = [...currencies][0];
      const order = await tx.customerOrder.create({
        data: {
          orderNumber: `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
          customerId: userId, currencyCode, subtotal, total: subtotal,
          expiresAt: new Date(Date.now() + env.ORDER_PAYMENT_TTL_MINUTES * 60 * 1000),
          sellerOrders: { create: [...grouped.values()].map(group => ({
            sellerId: group.sellerId, currencyCode, subtotal: group.subtotal,
            items: { create: group.items.map(({ row, product, line }) => ({
              productId: product.id, productName: product.name, sku: product.sku,
              quantity: row.quantity, unitPrice: product.price, lineTotal: line, currencyCode
            })) }
          })) }
        },
        include: {
          sellerOrders: {
            include: {
              items: true,
              seller: { include: { store: { select: { name: true, slug: true } } } }
            }
          }
        }
      });
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      return order;
    }, { isolationLevel: "Serializable", timeout: 15000 });
  } catch (error) {
    if (error.code === "P2034") throw new AppError(409, "CHECKOUT_CONFLICT", "Checkout conflicted with another transaction; reload and retry");
    throw error;
  }
}

async function listCustomerOrders(userId, page = 1, limit = 20) {
  const where = { customerId: userId };
  const [items, total] = await prisma.$transaction([
    prisma.customerOrder.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page-1)*limit, take: limit,
      include: { sellerOrders: { include: { items: true, seller: { include: { store: { select: { name: true, slug: true } } } } } } } }),
    prisma.customerOrder.count({ where })
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total/limit) } };
}

async function getCustomerOrder(userId, orderId) {
  const order = await prisma.customerOrder.findFirst({ where: { id: orderId, customerId: userId },
    include: { sellerOrders: { include: { items: true, seller: { include: { store: { select: { name: true, slug: true } } } } } } } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Order was not found");
  return order;
}

async function listSellerOrders(userId, page = 1, limit = 20) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!seller || seller.status !== "ACTIVE") throw new AppError(403, "ACTIVE_SELLER_REQUIRED", "An active seller account is required");
  const where = { sellerId: seller.id };
  const [items, total] = await prisma.$transaction([
    prisma.sellerOrder.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page-1)*limit, take: limit,
      include: { items: true, customerOrder: { select: { id: true, orderNumber: true, status: true, currencyCode: true, createdAt: true } } } }),
    prisma.sellerOrder.count({ where })
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total/limit) } };
}

async function cancelCustomerOrder(userId, orderId) {
  return prisma.$transaction(async tx => {
    const order = await tx.customerOrder.findFirst({ where: { id: orderId, customerId: userId }, include: { sellerOrders: { include: { items: true } } } });
    if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Order was not found");
    if (order.status !== "PENDING_PAYMENT") throw new AppError(409, "ORDER_NOT_CANCELLABLE", "Only unpaid pending orders can be cancelled");
    const claimed = await tx.customerOrder.updateMany({ where: { id: order.id, status: "PENDING_PAYMENT" }, data: { status: "CANCELLED" } });
    if (claimed.count !== 1) throw new AppError(409, "ORDER_STATE_CONFLICT", "Order state changed; reload and retry");
    for (const sellerOrder of order.sellerOrders) {
      await tx.sellerOrder.updateMany({ where: { id: sellerOrder.id, status: "PENDING_PAYMENT" }, data: { status: "CANCELLED" } });
      for (const item of sellerOrder.items) {
        const inv = await tx.inventory.findUnique({ where: { productId: item.productId } });
        if (!inv || inv.reserved < item.quantity) throw new AppError(500, "RESERVATION_INVARIANT_BROKEN", "Unable to safely release an inventory reservation");
        const changed = await tx.inventory.updateMany({
          where: { productId: item.productId, version: inv.version, reserved: inv.reserved },
          data: { reserved: { decrement: item.quantity }, version: { increment: 1 } }
        });
        if (changed.count !== 1) throw new AppError(409, "INVENTORY_CONFLICT", "Inventory changed while cancelling; retry");
      }
    }
    return tx.customerOrder.findUnique({ where: { id: order.id }, include: { sellerOrders: { include: { items: true } } } });
  }, { isolationLevel: "Serializable" });
}

module.exports = { getCart, addCartItem, updateCartItem, removeCartItem, checkout,
  listCustomerOrders, getCustomerOrder, cancelCustomerOrder, listSellerOrders };
