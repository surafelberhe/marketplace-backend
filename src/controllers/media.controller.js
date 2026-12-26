const service = require("../services/media.service");
const AppError = require("../utils/app-error");

async function uploadProductImage(req, res, next) {
  try {
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, "IMAGE_BODY_REQUIRED", "Send the image bytes as the request body");
    const altText = String(req.get("x-image-alt-text") || "").trim();
    if (altText.length > 255) throw new AppError(400, "INVALID_IMAGE_ALT_TEXT", "Image alt text must be 255 characters or fewer");
    const image = await service.uploadProductImage(
      req.auth.userId, req.params.productId, req.body, req.get("content-type"), altText
    );
    res.status(201).json({ success: true, message: "Product image uploaded", data: { image } });
  } catch (error) { next(error); }
}

async function deleteProductImage(req, res, next) {
  try {
    const result = await service.deleteProductImage(req.auth.userId, req.params.productId, req.params.imageId);
    res.json({ success: true, message: "Product image deleted", data: result });
  } catch (error) { next(error); }
}

module.exports = { uploadProductImage, deleteProductImage };
