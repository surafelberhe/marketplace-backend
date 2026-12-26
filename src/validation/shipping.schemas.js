const { z } = require('zod');
const uuid = z.string().uuid();
const address = z.object({ label: z.string().trim().min(1).max(80), recipientName: z.string().trim().min(2).max(200), phone: z.string().trim().min(5).max(30), addressLine1: z.string().trim().min(4).max(255), addressLine2: z.string().trim().max(255).nullable().optional(), city: z.string().trim().min(2).max(100), region: z.string().trim().max(100).nullable().optional(), postalCode: z.string().trim().max(30).nullable().optional(), country: z.string().trim().min(2).max(100), isDefault: z.boolean().optional() }).strict();
const patchAddress = address.partial().strict().refine(v => Object.keys(v).length > 0, 'At least one field is required');
const idParams = z.object({ addressId: uuid }).strict();
const orderParams = z.object({ orderId: uuid }).strict();
const sellerOrderParams = z.object({ sellerOrderId: uuid }).strict();
const shipmentParams = z.object({ shipmentId: uuid }).strict();
const bookCarrierShipment = z.object({
  carrierCode: z.string().trim().regex(/^[a-z0-9_-]{2,50}$/),
  idempotencyKey: z.string().trim().min(16).max(120)
}).strict();
const attachAddress = z.object({ addressId: uuid }).strict();
// Apply string constraints before refine(): Zod refinement effects do not expose string methods such as max().
const createShipment = z.object({ carrier: z.string().trim().min(2).max(100), trackingNumber: z.string().trim().min(2).max(180), trackingUrl: z.string().url().max(2048).refine(v => v.startsWith('https://'), 'Tracking URL must use HTTPS').optional(), estimatedDelivery: z.string().datetime().optional() }).strict();
const shipmentStatus = z.object({ status: z.enum(['PACKED','SHIPPED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','RETURNED','CANCELLED']), description: z.string().trim().max(500).optional(), location: z.string().trim().max(200).optional() }).strict();
module.exports = { bookCarrierShipment, address, patchAddress, idParams, orderParams, sellerOrderParams, shipmentParams, attachAddress, createShipment, shipmentStatus };
