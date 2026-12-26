const { Prisma } = require("@prisma/client");
const prisma = require("../config/prisma");
const AppError = require("../utils/app-error");
const { validateAmountPrecision } = require("../config/markets");

function slugify(value) {
  return value.normalize("NFC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 200);
}
function mapProduct(product) {
  if (!product) return product;
  const inventory = product.inventory ? {
    ...product.inventory,
    available: product.inventory.onHand - product.inventory.reserved
  } : null;
  return { ...product, inventory };
}
function mapPrismaError(error) {
  if (error.code === "P2002") return new AppError(409, "PRODUCT_CONFLICT", "SKU or product URL is already used in this store");
  if (error.code === "P2003") return new AppError(400, "INVALID_REFERENCE", "The selected category does not exist");
  return error;
}

async function getActiveStore(userId, tx = prisma) {
  const seller = await tx.sellerProfile.findUnique({
    where: { userId },
    select: { id: true, status: true, store: { select: { id: true, status: true } } }
  });
  if (!seller || seller.status !== "ACTIVE") {
    throw new AppError(403, "ACTIVE_SELLER_REQUIRED", "An active seller account is required");
  }
  if (!seller.store || seller.store.status !== "ACTIVE") {
    throw new AppError(403, "ACTIVE_STORE_REQUIRED", "An active store is required to manage products");
  }
  return seller.store;
}

async function assertActiveCategory(categoryId, tx = prisma) {
  if (!categoryId) return;
  const category = await tx.category.findFirst({ where: { id: categoryId, isActive: true }, select: { id: true } });
  if (!category) throw new AppError(400, "INVALID_CATEGORY", "The selected category is unavailable");
}

async function listCategories() {
  return prisma.category.findMany({
    where: { isActive: true }, orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true, description: true, parentId: true }
  });
}

async function createCategory(input) {
  const slug = slugify(input.name);
  if (!slug) throw new AppError(400, "INVALID_CATEGORY_NAME", "Category name must contain letters or numbers");
  try {
    if (input.parentId) {
      const parent = await prisma.category.findFirst({ where: { id: input.parentId, isActive: true }, select: { id: true } });
      if (!parent) throw new AppError(400, "INVALID_PARENT_CATEGORY", "Parent category is unavailable");
    }
    return await prisma.category.create({ data: { name: input.name, slug, description: input.description, parentId: input.parentId } });
  } catch (error) {
    if (error.code === "P2002") throw new AppError(409, "CATEGORY_SLUG_CONFLICT", "A category with this name already exists");
    throw error;
  }
}

async function listPublicProducts(query) {
  const page = Number(query.page || 1), limit = Number(query.limit || 20);
  const conditions = [
    query.categoryId
      ? { categoryId: query.categoryId, category: { isActive: true } }
      : { OR: [{ categoryId: null }, { category: { isActive: true } }] }
  ];
  if (query.search) conditions.push({ OR: [
    { name: { contains: query.search, mode: "insensitive" } },
    { description: { contains: query.search, mode: "insensitive" } }
  ] });
  const where = {
    status: "ACTIVE",
    store: { status: "ACTIVE", seller: { status: "ACTIVE" } },
    AND: conditions
  };
  const [items, total] = await prisma.$transaction([
    prisma.product.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit,
      select: {
        id: true, name: true, slug: true, description: true, price: true, currencyCode: true, createdAt: true,
        images: { orderBy: { position: "asc" }, take: 1, select: { url: true, altText: true } },
        inventory: { select: { onHand: true, reserved: true } },
        category: { select: { id: true, name: true, slug: true } },
        store: { select: { name: true, slug: true } }
      }
    }),
    prisma.product.count({ where })
  ]);
  const publicItems = items.map(item => ({
    ...item,
    inventory: item.inventory ? { available: item.inventory.onHand - item.inventory.reserved } : { available: 0 }
  }));
  return { items: publicItems, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

async function getPublicProduct(productId) {
  const item = await prisma.product.findFirst({
    where: {
      id: productId, status: "ACTIVE",
      store: { status: "ACTIVE", seller: { status: "ACTIVE" } },
      AND: [{ OR: [{ categoryId: null }, { category: { isActive: true } }] }]
    },
    select: {
      id: true, name: true, slug: true, description: true, price: true, currencyCode: true, createdAt: true,
      images: { orderBy: { position: "asc" }, select: { url: true, altText: true } },
      inventory: { select: { onHand: true, reserved: true } },
      category: { select: { id: true, name: true, slug: true } },
      store: { select: { name: true, slug: true } }
    }
  });
  if (!item) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product was not found");
  return {
    ...item,
    inventory: item.inventory ? { available: item.inventory.onHand - item.inventory.reserved } : { available: 0 }
  };
}

async function listProducts(userId, query) {
  const store = await getActiveStore(userId);
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  const where = {
    storeId: store.id,
    ...(query.status ? { status: query.status } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.search ? { OR: [
      { name: { contains: query.search, mode: "insensitive" } },
      { sku: { contains: query.search, mode: "insensitive" } }
    ] } : {})
  };
  const [items, total] = await prisma.$transaction([
    prisma.product.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit,
      include: { images: { orderBy: { position: "asc" } }, inventory: true, category: { select: { id: true, name: true, slug: true } } }
    }),
    prisma.product.count({ where })
  ]);
  return { items: items.map(mapProduct), pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

async function getProduct(userId, productId) {
  const store = await getActiveStore(userId);
  const product = await prisma.product.findFirst({
    where: { id: productId, storeId: store.id },
    include: { images: { orderBy: { position: "asc" } }, inventory: true, category: { select: { id: true, name: true, slug: true } } }
  });
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product was not found");
  return mapProduct(product);
}

async function createProduct(userId, input) {
  const store = await getActiveStore(userId);
  await assertActiveCategory(input.categoryId);
  const slug = slugify(input.name);
  if (!slug) throw new AppError(400, "INVALID_PRODUCT_NAME", "Product name must contain letters or numbers");
  try {
    return await prisma.$transaction(async tx => {
      const product = await tx.product.create({
        data: {
          storeId: store.id, categoryId: input.categoryId, name: input.name, slug,
          description: input.description, sku: input.sku, price: new Prisma.Decimal(input.price),
          currencyCode: input.currencyCode,
          images: { create: input.images.map((image, position) => ({ ...image, position })) },
          inventory: { create: { onHand: input.initialStock } }
        },
        include: { images: { orderBy: { position: "asc" } }, inventory: true, category: true }
      });
      if (input.initialStock > 0) {
        await tx.inventoryMovement.create({
          data: { productId: product.id, actorId: userId, type: "INITIAL_STOCK", quantityDelta: input.initialStock, note: "Initial product stock" }
        });
      }
      return mapProduct(product);
    });
  } catch (error) { throw mapPrismaError(error); }
}

async function updateProduct(userId, productId, input) {
  const store = await getActiveStore(userId);
  await assertActiveCategory(input.categoryId);
  const data = { ...input };
  delete data.images;
  if (input.name) {
    data.slug = slugify(input.name);
    if (!data.slug) throw new AppError(400, "INVALID_PRODUCT_NAME", "Product name must contain letters or numbers");
  }
  if (input.price !== undefined) data.price = new Prisma.Decimal(input.price);
  try {
    return await prisma.$transaction(async tx => {
      const existing = await tx.product.findFirst({ where: { id: productId, storeId: store.id }, select: { id: true, currencyCode: true, price: true } });
      if (!existing) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product was not found");
      if (input.price !== undefined || input.currencyCode !== undefined) {
        const precision = validateAmountPrecision(input.price ?? existing.price.toString(), input.currencyCode ?? existing.currencyCode);
        if (!precision.valid) throw new AppError(400, "INVALID_CURRENCY_PRECISION", `Price exceeds ${precision.minorUnits ?? 0} minor-unit decimal places for ${input.currencyCode ?? existing.currencyCode}`);
      }
      if (input.images) {
        await tx.productImage.deleteMany({ where: { productId } });
        data.images = { create: input.images.map((image, position) => ({ ...image, position })) };
      }
      const updated = await tx.product.update({
        where: { id: productId }, data,
        include: { images: { orderBy: { position: "asc" } }, inventory: true, category: true }
      });
      return mapProduct(updated);
    });
  } catch (error) { throw mapPrismaError(error); }
}

async function archiveProduct(userId, productId) {
  const store = await getActiveStore(userId);
  const result = await prisma.product.updateMany({
    where: { id: productId, storeId: store.id, status: { not: "ARCHIVED" } },
    data: { status: "ARCHIVED" }
  });
  if (result.count !== 1) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product was not found");
  return { id: productId, status: "ARCHIVED" };
}

async function getInventory(userId, productId) {
  const product = await getProduct(userId, productId);
  return product.inventory;
}

async function adjustInventory(userId, productId, input) {
  const store = await getActiveStore(userId);
  try {
    return await prisma.$transaction(async tx => {
      const product = await tx.product.findFirst({
        where: { id: productId, storeId: store.id },
        include: { inventory: true }
      });
      if (!product || !product.inventory) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product inventory was not found");
      const current = product.inventory;
      const nextOnHand = current.onHand + input.quantityDelta;
      if (nextOnHand < current.reserved) {
        throw new AppError(409, "INSUFFICIENT_UNRESERVED_STOCK", "Adjustment cannot reduce stock below the reserved quantity");
      }
      const changed = await tx.inventory.updateMany({
        where: { productId, version: current.version, onHand: current.onHand, reserved: current.reserved },
        data: { onHand: nextOnHand, version: { increment: 1 } }
      });
      if (changed.count !== 1) {
        throw new AppError(409, "INVENTORY_CONFLICT", "Inventory changed concurrently; reload and retry");
      }
      await tx.inventoryMovement.create({
        data: {
          productId, actorId: userId, type: input.type,
          quantityDelta: input.quantityDelta, note: input.note
        }
      });
      const updated = await tx.inventory.findUnique({ where: { productId } });
      return { ...updated, available: updated.onHand - updated.reserved };
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) { throw mapPrismaError(error); }
}

async function listInventoryMovements(userId, productId, query) {
  const store = await getActiveStore(userId);
  const product = await prisma.product.findFirst({ where: { id: productId, storeId: store.id }, select: { id: true } });
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product was not found");
  const page = Number(query.page || 1), limit = Number(query.limit || 20);
  const [items, total] = await prisma.$transaction([
    prisma.inventoryMovement.findMany({
      where: { productId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit,
      select: { id: true, type: true, quantityDelta: true, note: true, createdAt: true, actorId: true }
    }),
    prisma.inventoryMovement.count({ where: { productId } })
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

module.exports = {
  listCategories, createCategory, listPublicProducts, getPublicProduct,
  listProducts, getProduct, createProduct, updateProduct, archiveProduct,
  getInventory, adjustInventory, listInventoryMovements
};
