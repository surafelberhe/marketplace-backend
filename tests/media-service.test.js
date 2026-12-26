const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://marketplace:marketplace_dev_password@localhost:5432/marketplace?schema=public";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.APP_SECRET = "test-app-secret-that-is-long-enough-32";
process.env.MEDIA_UPLOAD_ENABLED = "true";
process.env.MEDIA_UPLOAD_DIR = path.join(os.tmpdir(), "marketplace-media-service-tests");
process.env.MEDIA_PUBLIC_BASE_URL = "http://localhost:4000";

jest.mock("../src/config/prisma", () => ({ productImage: {
  aggregate: jest.fn(), create: jest.fn(), findFirst: jest.fn(), delete: jest.fn()
} }));
jest.mock("../src/services/product.service", () => ({ getProduct: jest.fn() }));

const prisma = require("../src/config/prisma");
const productService = require("../src/services/product.service");
const mediaService = require("../src/services/media.service");

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe("product media service", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await fs.rm(process.env.MEDIA_UPLOAD_DIR, { recursive: true, force: true });
    productService.getProduct.mockResolvedValue({ id: "product-1" });
    prisma.productImage.aggregate.mockResolvedValue({ _max: { position: 0 } });
  });

  afterAll(async () => {
    await fs.rm(process.env.MEDIA_UPLOAD_DIR, { recursive: true, force: true });
  });

  test("detects valid PNG signature and rejects a declared-type mismatch", () => {
    expect(mediaService.detectImageType(png, "image/png")).toEqual({ mimeType: "image/png", extension: ".png" });
    expect(() => mediaService.detectImageType(png, "image/jpeg")).toThrow("Only valid JPEG, PNG, and WebP images are accepted");
  });

  test("rejects empty and oversized files", () => {
    expect(() => mediaService.detectImageType(Buffer.alloc(0), "image/png")).toThrow("Image must be between 1 byte and 5 MB");
    expect(() => mediaService.detectImageType(Buffer.alloc(5 * 1024 * 1024 + 1), "image/png")).toThrow("Image must be between 1 byte and 5 MB");
  });

  test("stores a randomly named image and creates product image metadata", async () => {
    prisma.productImage.create.mockImplementation(async ({ data }) => ({ id: "image-1", ...data }));
    const image = await mediaService.uploadProductImage("seller-1", "product-1", png, "image/png", "A product");
    expect(image).toMatchObject({ id: "image-1", productId: "product-1", altText: "A product", position: 1 });
    expect(image.url).toMatch(/^http:\/\/localhost:4000\/media\/[0-9a-f-]{36}\.png$/i);
    const storedName = new URL(image.url).pathname.split("/").pop();
    const stored = await fs.readFile(path.join(process.env.MEDIA_UPLOAD_DIR, storedName));
    expect(stored.equals(png)).toBe(true);
  });

  test("deletes only managed local image files", async () => {
    const filename = "123e4567-e89b-12d3-a456-426614174000.png";
    await fs.mkdir(process.env.MEDIA_UPLOAD_DIR, { recursive: true });
    await fs.writeFile(path.join(process.env.MEDIA_UPLOAD_DIR, filename), png);
    prisma.productImage.findFirst.mockResolvedValue({ id: "image-1", url: `http://localhost:4000/media/${filename}` });
    prisma.productImage.delete.mockResolvedValue({ id: "image-1" });
    await expect(mediaService.deleteProductImage("seller-1", "product-1", "image-1")).resolves.toEqual({ id: "image-1", deleted: true });
    await expect(fs.access(path.join(process.env.MEDIA_UPLOAD_DIR, filename))).rejects.toThrow();
  });
});
