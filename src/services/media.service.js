const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const prisma = require("../config/prisma");
const env = require("../config/env");
const AppError = require("../utils/app-error");
const productService = require("./product.service");

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIME_TYPES = Object.freeze({
  "image/jpeg": { extension: ".jpg", signature: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { extension: ".png", signature: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/webp": { extension: ".webp", signature: (b) => b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" }
});

function detectImageType(buffer, declaredType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new AppError(400, "INVALID_IMAGE_SIZE", "Image must be between 1 byte and 5 MB");
  }
  const detected = Object.entries(MIME_TYPES).find(([, config]) => config.signature(buffer));
  if (!detected || detected[0] !== declaredType) {
    throw new AppError(415, "UNSUPPORTED_IMAGE_TYPE", "Only valid JPEG, PNG, and WebP images are accepted");
  }
  return { mimeType: detected[0], extension: detected[1].extension };
}

function uploadDirectory() {
  return path.resolve(process.cwd(), env.MEDIA_UPLOAD_DIR);
}

function getManagedFilename(imageUrl) {
  let parsed;
  try { parsed = new URL(imageUrl); } catch { return null; }
  const base = new URL(env.MEDIA_PUBLIC_BASE_URL);
  if (parsed.origin !== base.origin || !parsed.pathname.startsWith("/media/")) return null;
  const filename = path.basename(parsed.pathname);
  if (!/^[0-9a-f-]{36}\.(?:jpg|png|webp)$/i.test(filename)) return null;
  return filename;
}

async function uploadProductImage(userId, productId, buffer, declaredType, altText) {
  if (env.MEDIA_UPLOAD_ENABLED !== "true") {
    throw new AppError(503, "MEDIA_UPLOAD_DISABLED", "Image uploads are not enabled in this deployment");
  }
  const product = await productService.getProduct(userId, productId);
  const detected = detectImageType(buffer, declaredType);
  const filename = `${crypto.randomUUID()}${detected.extension}`;
  const directory = uploadDirectory();
  const absolutePath = path.join(directory, filename);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(absolutePath, buffer, { flag: "wx", mode: 0o600 });
  const url = `${env.MEDIA_PUBLIC_BASE_URL.replace(/\/$/, "")}/media/${filename}`;
  try {
    const highest = await prisma.productImage.aggregate({ where: { productId: product.id }, _max: { position: true } });
    return await prisma.productImage.create({ data: {
      productId: product.id, url, altText: altText || null,
      position: (highest._max.position ?? -1) + 1
    } });
  } catch (error) {
    await fs.rm(absolutePath, { force: true }).catch(() => {});
    throw error;
  }
}

async function deleteProductImage(userId, productId, imageId) {
  const product = await productService.getProduct(userId, productId);
  const image = await prisma.productImage.findFirst({ where: { id: imageId, productId: product.id } });
  if (!image) throw new AppError(404, "PRODUCT_IMAGE_NOT_FOUND", "Product image was not found");
  await prisma.productImage.delete({ where: { id: image.id } });
  const filename = getManagedFilename(image.url);
  if (filename) {
    await fs.rm(path.join(uploadDirectory(), filename), { force: true }).catch(() => {});
  }
  return { id: image.id, deleted: true };
}

module.exports = { uploadProductImage, deleteProductImage, detectImageType, MAX_IMAGE_BYTES };
