const prisma = require('../config/prisma');
const AppError = require('../utils/app-error');

async function listAddresses(userId) { return prisma.customerAddress.findMany({ where: { userId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] }); }
async function createAddress(userId, input) { return prisma.$transaction(async tx => { if (input.isDefault) await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } }); const count = await tx.customerAddress.count({ where: { userId } }); return tx.customerAddress.create({ data: { ...input, isDefault: input.isDefault ?? count === 0, userId } }); }); }
async function updateAddress(userId, addressId, input) { return prisma.$transaction(async tx => { const current = await tx.customerAddress.findFirst({ where: { id: addressId, userId } }); if (!current) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address was not found'); if (input.isDefault === true) await tx.customerAddress.updateMany({ where: { userId, isDefault: true, NOT: { id: addressId } }, data: { isDefault: false } }); try { return await tx.customerAddress.update({ where: { id: addressId }, data: input }); } catch (e) { if (e.code === 'P2025') throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address was not found'); throw e; } }); }
async function deleteAddress(userId, addressId) { return prisma.$transaction(async tx => { const item = await tx.customerAddress.findFirst({ where: { id: addressId, userId } }); if (!item) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address was not found'); await tx.customerAddress.delete({ where: { id: addressId } }); if (item.isDefault) { const next = await tx.customerAddress.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } }); if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } }); } return { deleted: true }; }); }
async function attachShippingAddress(userId, orderId, addressId) { return prisma.$transaction(async tx => { const address = await tx.customerAddress.findFirst({ where: { id: addressId, userId } }); if (!address) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address was not found'); const order = await tx.customerOrder.findFirst({ where: { id: orderId, customerId: userId } }); if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found'); if (order.status !== 'PENDING_PAYMENT') throw new AppError(409, 'SHIPPING_ADDRESS_LOCKED', 'Shipping address can only be assigned before payment'); if (order.shippingAddressLine1) throw new AppError(409, 'SHIPPING_ADDRESS_ALREADY_SET', 'Shipping address snapshot is already set'); const updated = await tx.customerOrder.updateMany({ where: { id: orderId, customerId: userId, status: 'PENDING_PAYMENT', shippingAddressLine1: null }, data: { shippingRecipientName: address.recipientName, shippingPhone: address.phone, shippingAddressLine1: address.addressLine1, shippingAddressLine2: address.addressLine2, shippingCity: address.city, shippingRegion: address.region, shippingPostalCode: address.postalCode, shippingCountry: address.country } }); if (updated.count !== 1) throw new AppError(409, 'SHIPPING_ADDRESS_CONFLICT', 'Order changed; reload and retry'); return tx.customerOrder.findUnique({ where: { id: orderId }, select: { id: true, shippingRecipientName: true, shippingPhone: true, shippingAddressLine1: true, shippingAddressLine2: true, shippingCity: true, shippingRegion: true, shippingPostalCode: true, shippingCountry: true } }); }, { isolationLevel: 'Serializable' }); }
const transitions = {
  CREATED: ['PACKED','SHIPPED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','CANCELLED'],
  PACKED: ['SHIPPED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','CANCELLED'],
  SHIPPED: ['IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','RETURNED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED','DELIVERY_FAILED','RETURNED'],
  DELIVERY_FAILED: ['IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','RETURNED'],
  DELIVERED: ['RETURNED'], RETURNED: [], CANCELLED: []
};
async function createShipment(userId, sellerOrderId, input) { return prisma.$transaction(async tx => { const seller = await tx.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } }); if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required'); await tx.$queryRaw`SELECT id FROM seller_orders WHERE id = ${sellerOrderId}::uuid AND seller_id = ${seller.id}::uuid FOR UPDATE`;
const order = await tx.sellerOrder.findFirst({ where: { id: sellerOrderId, sellerId: seller.id }, include: { customerOrder: { select: { status: true, shippingAddressLine1: true } } } }); if (!order) throw new AppError(404, 'SELLER_ORDER_NOT_FOUND', 'Seller order was not found'); if (order.status !== 'PAID') throw new AppError(409, 'ORDER_NOT_READY_TO_FULFILL', 'Only paid seller orders can be shipped'); if (order.fulfillmentStatus === 'COMPLETED') throw new AppError(409, 'FULFILLMENT_ALREADY_COMPLETED', 'Completed seller orders cannot receive additional shipments'); if (!order.customerOrder.shippingAddressLine1) throw new AppError(409, 'SHIPPING_ADDRESS_REQUIRED', 'Customer shipping address must be assigned before fulfillment'); const shipment = await tx.shipment.create({ data: { sellerOrderId, carrier: input.carrier, trackingNumber: input.trackingNumber, trackingUrl: input.trackingUrl, estimatedDelivery: input.estimatedDelivery ? new Date(input.estimatedDelivery) : undefined, events: { create: { status: 'CREATED', description: 'Shipment created' } } }, include: { events: true } }); await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { fulfillmentStatus: 'PROCESSING' } }); return shipment; }); }
async function updateShipmentStatus(userId, shipmentId, input) { return prisma.$transaction(async tx => { const seller = await tx.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } }); if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required'); let shipment = await tx.shipment.findFirst({ where: { id: shipmentId, sellerOrder: { sellerId: seller.id } }, include: { sellerOrder: true } }); if (!shipment) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found');
    await tx.$queryRaw`SELECT id FROM seller_orders WHERE id = ${shipment.sellerOrderId}::uuid AND seller_id = ${seller.id}::uuid FOR UPDATE`;
    shipment = await tx.shipment.findFirst({ where: { id: shipmentId, sellerOrder: { sellerId: seller.id } }, include: { sellerOrder: true } });
    if (!shipment) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found');
    if (!transitions[shipment.status].includes(input.status)) throw new AppError(409, 'INVALID_SHIPMENT_TRANSITION', `Cannot transition shipment from ${shipment.status} to ${input.status}`); const now = new Date(); const occurredAt = input.occurredAt ? new Date(input.occurredAt) : now; const updated = await tx.shipment.updateMany({ where: { id: shipmentId, status: shipment.status }, data: { status: input.status, ...(input.status === 'SHIPPED' ? { shippedAt: occurredAt } : {}), ...(input.status === 'DELIVERED' ? { deliveredAt: occurredAt } : {}) } }); if (updated.count !== 1) throw new AppError(409, 'SHIPMENT_STATE_CONFLICT', 'Shipment changed concurrently; reload and retry'); await tx.shipmentEvent.create({ data: { shipmentId, status: input.status, description: input.description, location: input.location, occurredAt } }); const all = await tx.shipment.findMany({ where: { sellerOrderId: shipment.sellerOrderId }, select: { status: true } }); const statuses = all.map(x => x.status); const fulfillmentStatus = statuses.every(x => x === 'DELIVERED' || x === 'RETURNED') ? 'COMPLETED' : statuses.every(x => ['SHIPPED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','RETURNED'].includes(x)) ? 'SHIPPED' : 'PROCESSING'; await tx.sellerOrder.update({ where: { id: shipment.sellerOrderId }, data: { fulfillmentStatus } });
    // Seller proceeds become withdrawable only after every parcel in this seller order is delivered.
    // RETURNED parcels do not release funds.
    if (statuses.length > 0 && statuses.every(status => status === 'DELIVERED')) {
      const settlement = await tx.sellerSettlement.findUnique({
        where: { sellerOrderId: shipment.sellerOrderId },
        select: { id: true, sellerId: true, netAmount: true, currencyCode: true }
      });
      if (settlement) {
        await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${settlement.sellerId}::uuid FOR UPDATE`;
        await tx.sellerLedgerEntry.upsert({
          where: { referenceKey: `sale:${settlement.id}` },
          create: {
            sellerId: settlement.sellerId, type: 'SALE_CREDIT', amount: settlement.netAmount,
            currencyCode: settlement.currencyCode, referenceKey: `sale:${settlement.id}`,
            description: `Net proceeds released after delivery for seller order ${shipment.sellerOrderId}`
          },
          update: {}
        });
      }
    }
    return tx.shipment.findUnique({ where: { id: shipmentId }, include: { events: { orderBy: { occurredAt: 'asc' } } } }); }); }
async function listCustomerShipments(userId, orderId) { const order = await prisma.customerOrder.findFirst({ where: { id: orderId, customerId: userId }, select: { id: true } }); if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found'); return prisma.shipment.findMany({ where: { sellerOrder: { customerOrderId: orderId } }, orderBy: { createdAt: 'asc' }, include: { events: { orderBy: { occurredAt: 'asc' } }, sellerOrder: { select: { id: true, seller: { select: { store: { select: { name: true } } } } } } } }); }
async function listSellerShipments(userId, sellerOrderId) { const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } }); if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required'); const order = await prisma.sellerOrder.findFirst({ where: { id: sellerOrderId, sellerId: seller.id }, select: { id: true } }); if (!order) throw new AppError(404, 'SELLER_ORDER_NOT_FOUND', 'Seller order was not found'); return prisma.shipment.findMany({ where: { sellerOrderId }, orderBy: { createdAt: 'asc' }, include: { events: { orderBy: { occurredAt: 'asc' } } } }); }


function normalizeCarrierBookingResult(result) {
  if (!result || typeof result.trackingNumber !== 'string') return null;
  const trackingNumber = result.trackingNumber.trim();
  if (!trackingNumber || trackingNumber.length > 180) return null;

  let providerShipmentId = null;
  if (result.providerShipmentId != null) {
    if (typeof result.providerShipmentId !== 'string') return null;
    providerShipmentId = result.providerShipmentId.trim();
    if (!providerShipmentId || providerShipmentId.length > 180) return null;
  }

  let trackingUrl = null;
  if (result.trackingUrl != null) {
    if (typeof result.trackingUrl !== 'string' || result.trackingUrl.length > 2048) return null;
    try {
      const parsed = new URL(result.trackingUrl);
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) return null;
      trackingUrl = parsed.toString();
    } catch (_) {
      return null;
    }
  }

  let estimatedDelivery = null;
  if (result.estimatedDelivery != null) {
    estimatedDelivery = new Date(result.estimatedDelivery);
    if (Number.isNaN(estimatedDelivery.getTime())) return null;
  }

  return { trackingNumber, providerShipmentId, trackingUrl, estimatedDelivery };
}

async function refreshSellerOrderFulfillment(tx, sellerOrderId) {
  const shipments = await tx.shipment.findMany({
    where: { sellerOrderId },
    select: { status: true, bookingStatus: true }
  });
  const active = shipments.filter(item => item.bookingStatus !== 'FAILED');
  let fulfillmentStatus = 'UNFULFILLED';
  if (active.some(item => item.bookingStatus === 'PENDING' || item.bookingStatus === 'UNKNOWN')) {
    fulfillmentStatus = 'PROCESSING';
  } else if (active.length > 0) {
    const statuses = active.map(item => item.status);
    fulfillmentStatus = statuses.every(status => status === 'DELIVERED' || status === 'RETURNED')
      ? 'COMPLETED'
      : statuses.every(status => ['SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'].includes(status))
        ? 'SHIPPED'
        : 'PROCESSING';
  }
  await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { fulfillmentStatus } });
  return fulfillmentStatus;
}

async function bookCarrierShipment(userId, sellerOrderId, input) {
  const { getCarrier } = require('../shipping/carrier-registry');
  const adapter = getCarrier(input.carrierCode);
  if (!adapter) throw new AppError(409, 'CARRIER_UNAVAILABLE', 'The selected carrier is not configured');

  // The idempotency record is committed before the external request. Never hold a DB
  // transaction open while waiting for a carrier network call.
  let shipment;
  try {
    shipment = await prisma.$transaction(async tx => {
      const seller = await tx.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
      if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
      await tx.$queryRaw`SELECT id FROM seller_orders WHERE id = ${sellerOrderId}::uuid AND seller_id = ${seller.id}::uuid FOR UPDATE`;
      const order = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, sellerId: seller.id },
        include: { customerOrder: true, items: true }
      });
      if (!order) throw new AppError(404, 'SELLER_ORDER_NOT_FOUND', 'Seller order was not found');
      if (order.status !== 'PAID') throw new AppError(409, 'ORDER_NOT_READY_TO_FULFILL', 'Only paid seller orders can be shipped');
      if (!order.customerOrder.shippingAddressLine1) throw new AppError(409, 'SHIPPING_ADDRESS_REQUIRED', 'Customer shipping address must be assigned before fulfillment');
      if (order.fulfillmentStatus === 'COMPLETED') throw new AppError(409, 'FULFILLMENT_ALREADY_COMPLETED', 'Completed seller orders cannot receive additional shipments');
      const created = await tx.shipment.create({
        data: {
          sellerOrderId, carrier: adapter.code, bookingStatus: 'PENDING',
          bookingIdempotencyKey: input.idempotencyKey,
          events: { create: { status: 'CREATED', description: 'Carrier booking requested' } }
        }
      });
      await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { fulfillmentStatus: 'PROCESSING' } });
      return { shipment: created, order };
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error.code !== 'P2002') throw error;
    const existing = await prisma.shipment.findFirst({
      where: { bookingIdempotencyKey: input.idempotencyKey, sellerOrder: { seller: { userId } } },
      include: { events: { orderBy: { occurredAt: 'asc' } } }
    });
    if (!existing || existing.sellerOrderId !== sellerOrderId || existing.carrier !== adapter.code) {
      throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key is already bound to a different shipment request');
    }
    return existing;
  }

  try {
    const destination = {
      recipientName: shipment.order.customerOrder.shippingRecipientName,
      phone: shipment.order.customerOrder.shippingPhone,
      addressLine1: shipment.order.customerOrder.shippingAddressLine1,
      addressLine2: shipment.order.customerOrder.shippingAddressLine2,
      city: shipment.order.customerOrder.shippingCity,
      region: shipment.order.customerOrder.shippingRegion,
      postalCode: shipment.order.customerOrder.shippingPostalCode,
      country: shipment.order.customerOrder.shippingCountry
    };
    const result = await adapter.createShipment({
      shipmentId: shipment.shipment.id,
      idempotencyKey: input.idempotencyKey,
      sellerOrder: shipment.order,
      destination
    });
    const normalized = normalizeCarrierBookingResult(result);
    if (!normalized) {
      const error = new Error('Carrier returned an invalid booking response');
      error.code = 'INVALID_PROVIDER_RESPONSE';
      throw error;
    }
    return await prisma.$transaction(async tx => {
      const updated = await tx.shipment.updateMany({
        where: { id: shipment.shipment.id, bookingStatus: 'PENDING' },
        data: {
          bookingStatus: 'BOOKED',
          providerShipmentId: normalized.providerShipmentId,
          trackingNumber: normalized.trackingNumber,
          trackingUrl: normalized.trackingUrl,
          estimatedDelivery: normalized.estimatedDelivery,
          bookingErrorCode: null
        }
      });
      if (updated.count !== 1) throw new AppError(409, 'CARRIER_BOOKING_STATE_CONFLICT', 'Carrier booking state changed; reconcile before proceeding');
      return tx.shipment.findUnique({ where: { id: shipment.shipment.id }, include: { events: { orderBy: { occurredAt: 'asc' } } } });
    });
  } catch (error) {
    const definitive = error && error.definitive === true;
    await prisma.$transaction(async tx => {
      const updated = await tx.shipment.updateMany({
        where: { id: shipment.shipment.id, bookingStatus: 'PENDING' },
        data: {
          bookingStatus: definitive ? 'FAILED' : 'UNKNOWN',
          bookingErrorCode: String(error && error.code || (definitive ? 'PROVIDER_REJECTED' : 'PROVIDER_OUTCOME_UNKNOWN')).slice(0, 100)
        }
      });
      if (updated.count === 1 && definitive) {
        await refreshSellerOrderFulfillment(tx, shipment.shipment.sellerOrderId);
      }
    });
    if (definitive) throw new AppError(502, 'CARRIER_BOOKING_REJECTED', 'The carrier rejected the shipment booking');
    throw new AppError(503, 'CARRIER_BOOKING_OUTCOME_UNKNOWN', 'The carrier booking outcome is unknown. Do not retry with a new key; reconcile with the carrier first.');
  }
}


async function reconcileCarrierBooking(userId, shipmentId) {
  const { getCarrier } = require('../shipping/carrier-registry');
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
  const shipment = await prisma.shipment.findFirst({
    where: { id: shipmentId, sellerOrder: { sellerId: seller.id } }
  });
  if (!shipment) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found');
  if (shipment.bookingStatus !== 'UNKNOWN' || !shipment.bookingIdempotencyKey) {
    throw new AppError(409, 'CARRIER_RECONCILIATION_NOT_REQUIRED', 'Only bookings with an unknown outcome can be reconciled');
  }
  const adapter = getCarrier(shipment.carrier);
  if (!adapter || typeof adapter.reconcileShipment !== 'function') {
    throw new AppError(409, 'CARRIER_RECONCILIATION_UNSUPPORTED', 'The carrier does not support automated booking reconciliation; contact the carrier before taking action');
  }
  const outcome = await adapter.reconcileShipment({
    idempotencyKey: shipment.bookingIdempotencyKey,
    providerShipmentId: shipment.providerShipmentId
  });
  const recovered = outcome && outcome.outcome === 'FOUND'
    ? normalizeCarrierBookingResult(outcome.shipment)
    : null;
  if (recovered) {
    await prisma.shipment.updateMany({
      where: { id: shipmentId, bookingStatus: 'UNKNOWN' },
      data: {
        bookingStatus: 'BOOKED',
        providerShipmentId: recovered.providerShipmentId || shipment.providerShipmentId,
        trackingNumber: recovered.trackingNumber,
        trackingUrl: recovered.trackingUrl,
        estimatedDelivery: recovered.estimatedDelivery,
        bookingErrorCode: null
      }
    });
  } else if (outcome && outcome.outcome === 'NOT_FOUND' && outcome.definitive === true) {
    await prisma.$transaction(async tx => {
      const updated = await tx.shipment.updateMany({
        where: { id: shipmentId, bookingStatus: 'UNKNOWN' },
        data: { bookingStatus: 'FAILED', bookingErrorCode: 'PROVIDER_CONFIRMED_NOT_CREATED' }
      });
      if (updated.count === 1) await refreshSellerOrderFulfillment(tx, shipment.sellerOrderId);
    });
  }
  // Anything other than authoritative FOUND/NOT_FOUND remains UNKNOWN. Never retry
  // a create call merely because a lookup timed out or returned an inconclusive result.
  return prisma.shipment.findUnique({ where: { id: shipmentId }, include: { events: { orderBy: { occurredAt: 'asc' } } } });
}

async function listAvailableCarriers() {
  return require('../shipping/carrier-registry').listCarriers();
}

async function syncCarrierTracking(userId, shipmentId) {
  const { getCarrier } = require('../shipping/carrier-registry');
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!seller || seller.status !== 'ACTIVE') throw new AppError(403, 'ACTIVE_SELLER_REQUIRED', 'An active seller account is required');
  const shipment = await prisma.shipment.findFirst({
    where: { id: shipmentId, sellerOrder: { sellerId: seller.id } }
  });
  if (!shipment) throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found');
  if (shipment.bookingStatus !== 'BOOKED' || !shipment.bookingIdempotencyKey || !shipment.trackingNumber) throw new AppError(409, 'CARRIER_BOOKING_NOT_CONFIRMED', 'Only confirmed carrier bookings can be synchronized');
  const adapter = getCarrier(shipment.carrier);
  if (!adapter) throw new AppError(409, 'CARRIER_UNAVAILABLE', 'The shipment carrier is not configured');
  const tracking = await adapter.getTracking({
    providerShipmentId: shipment.providerShipmentId,
    trackingNumber: shipment.trackingNumber
  });
  const allowed = ['CREATED','PACKED','SHIPPED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','RETURNED','CANCELLED'];
  if (!tracking || !allowed.includes(tracking.status)) throw new AppError(502, 'INVALID_CARRIER_TRACKING_RESPONSE', 'Carrier returned an unsupported tracking status');
  let occurredAt;
  if (tracking.occurredAt != null) {
    occurredAt = new Date(tracking.occurredAt);
    if (Number.isNaN(occurredAt.getTime())) throw new AppError(502, 'INVALID_CARRIER_TRACKING_RESPONSE', 'Carrier returned an invalid tracking event timestamp');
  }
  let updated = shipment;
  if (tracking.status !== shipment.status) {
    updated = await updateShipmentStatus(userId, shipmentId, {
      status: tracking.status,
      description: typeof tracking.description === 'string' ? tracking.description.slice(0, 500) : 'Carrier tracking update',
      location: typeof tracking.location === 'string' ? tracking.location.slice(0, 200) : undefined,
      occurredAt
    });
  }
  await prisma.shipment.updateMany({ where: { id: shipmentId }, data: { lastTrackingSyncAt: new Date() } });
  return updated;
}

module.exports = { reconcileCarrierBooking, listAvailableCarriers, bookCarrierShipment, syncCarrierTracking, listAddresses, createAddress, updateAddress, deleteAddress, attachShippingAddress, createShipment, updateShipmentStatus, listCustomerShipments, listSellerShipments };
