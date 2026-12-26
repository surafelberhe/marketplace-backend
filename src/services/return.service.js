const { Prisma } = require('@prisma/client');
const prisma = require('../config/prisma');
const AppError = require('../utils/app-error');
const env = require('../config/env');
const { getCurrency } = require('../config/markets');

const Decimal = Prisma.Decimal;
const money = (value) => new Decimal(value);
const activeReturnStatuses = ['REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED'];

async function createReturnRequest(customerId, orderId, input) {
  return prisma.$transaction(async (tx) => {
    const sellerOrder = await tx.sellerOrder.findFirst({
      where: { id: input.sellerOrderId, customerOrderId: orderId, customerOrder: { customerId } },
      include: {
        customerOrder: { select: { id: true, status: true, customerId: true } },
        shipments: { select: { status: true, deliveredAt: true } },
        items: true,
        settlement: true
      }
    });
    if (!sellerOrder) throw new AppError(404, 'SELLER_ORDER_NOT_FOUND', 'Seller order was not found');
    await tx.$queryRaw`SELECT id FROM seller_orders WHERE id = ${sellerOrder.id}::uuid FOR UPDATE`;

    const current = await tx.sellerOrder.findUnique({
      where: { id: sellerOrder.id },
      include: { customerOrder: { select: { status: true } }, shipments: { select: { status: true, deliveredAt: true } }, items: true, settlement: true }
    });
    if (current.customerOrder.status !== undefined && current.customerOrder.status !== 'PAID') {
      throw new AppError(409, 'ORDER_NOT_RETURNABLE', 'Only paid orders can be returned');
    }
    if (current.status !== 'PAID') throw new AppError(409, 'ORDER_NOT_RETURNABLE', 'Only paid seller orders can be returned');
    if (!current.shipments.length || current.shipments.some((shipment) => !['DELIVERED', 'RETURNED'].includes(shipment.status) || !shipment.deliveredAt)) {
      throw new AppError(409, 'ORDER_NOT_DELIVERED', 'Every parcel must have been delivered before requesting a return');
    }
    if (!current.settlement) {
      throw new AppError(409, 'SETTLEMENT_UNAVAILABLE', 'This historical order requires audited financial reconciliation before return processing');
    }
    const earliestDelivery = current.shipments.reduce((earliest, shipment) =>
      !earliest || shipment.deliveredAt < earliest ? shipment.deliveredAt : earliest, null);
    const deadline = new Date(earliestDelivery.getTime() + env.RETURN_WINDOW_DAYS * 86400000);
    if (new Date() > deadline) throw new AppError(409, 'RETURN_WINDOW_CLOSED', 'The return window has closed');

    const existing = await tx.returnRequest.findMany({
      where: { sellerOrderId: current.id, status: { in: activeReturnStatuses } },
      include: { items: true }
    });
    if (existing.some((request) => ['REQUESTED', 'APPROVED', 'RECEIVED'].includes(request.status))) {
      throw new AppError(409, 'RETURN_ALREADY_IN_PROGRESS', 'A return request is already in progress for this seller order');
    }
    const returnedByItem = new Map();
    for (const request of existing) {
      for (const item of request.items) {
        returnedByItem.set(item.orderItemId, (returnedByItem.get(item.orderItemId) || 0) + item.quantity);
      }
    }

    const orderItems = new Map(current.items.map((item) => [item.id, item]));
    const seen = new Set();
    let requestedAmount = new Decimal(0);
    const createItems = [];
    for (const requested of input.items) {
      if (seen.has(requested.orderItemId)) throw new AppError(400, 'DUPLICATE_RETURN_ITEM', 'Each order item may appear only once in a return request');
      seen.add(requested.orderItemId);
      const orderItem = orderItems.get(requested.orderItemId);
      if (!orderItem) throw new AppError(400, 'INVALID_RETURN_ITEM', 'A return item does not belong to this seller order');
      const alreadyRequested = returnedByItem.get(orderItem.id) || 0;
      if (alreadyRequested + requested.quantity > orderItem.quantity) {
        throw new AppError(409, 'RETURN_QUANTITY_EXCEEDED', 'Return quantity exceeds the unreturned quantity for an order item');
      }
      const unitPrice = money(orderItem.unitPrice);
      const amount = unitPrice.mul(requested.quantity);
      requestedAmount = requestedAmount.plus(amount);
      createItems.push({
        orderItemId: orderItem.id, quantity: requested.quantity,
        unitPrice, amount
      });
    }
    if (requestedAmount.lte(0)) throw new AppError(400, 'INVALID_RETURN_AMOUNT', 'Return amount must be positive');

    const request = await tx.returnRequest.create({
      data: {
        customerId, sellerOrderId: current.id, reason: input.reason,
        requestedAmount, currencyCode: current.currencyCode,
        items: { create: createItems },
        events: { create: { actorId: customerId, status: 'REQUESTED', note: 'Return requested by customer' } }
      },
      include: { items: true, events: true }
    });
    return request;
  }, { isolationLevel: 'Serializable', timeout: 15000 });
}

async function listCustomerReturns(customerId, orderId) {
  const order = await prisma.customerOrder.findFirst({ where: { id: orderId, customerId }, select: { id: true } });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found');
  return prisma.returnRequest.findMany({
    where: { customerId, sellerOrder: { customerOrderId: orderId } },
    orderBy: { createdAt: 'desc' },
    include: { items: true, events: { orderBy: { createdAt: 'asc' } }, sellerOrder: { select: { id: true } } }
  });
}

async function listAdminReturns({ page, limit, status }) {
  const where = status ? { status } : {};
  const [items, total] = await prisma.$transaction([
    prisma.returnRequest.findMany({
      where, orderBy: { createdAt: 'asc' }, skip: (page - 1) * limit, take: limit,
      include: {
        items: { include: { orderItem: { select: { productName: true, sku: true } } } },
        sellerOrder: { select: { id: true, customerOrder: { select: { id: true, orderNumber: true } }, seller: { select: { store: { select: { name: true } } } } } },
        customer: { select: { id: true, email: true } },
        events: { orderBy: { createdAt: 'asc' } }
      }
    }),
    prisma.returnRequest.count({ where })
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

async function reviewReturnRequest(adminId, returnId, input) {
  return prisma.$transaction(async (tx) => {
    const request = await tx.returnRequest.findUnique({ where: { id: returnId } });
    if (!request) throw new AppError(404, 'RETURN_NOT_FOUND', 'Return request was not found');
    if (request.status !== 'REQUESTED') throw new AppError(409, 'RETURN_ALREADY_REVIEWED', 'Only requested returns can be reviewed');
    const next = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const changed = await tx.returnRequest.updateMany({
      where: { id: returnId, status: 'REQUESTED' },
      data: { status: next, reviewNote: input.reviewNote, reviewedById: adminId, reviewedAt: new Date() }
    });
    if (changed.count !== 1) throw new AppError(409, 'RETURN_STATE_CONFLICT', 'Return request changed; reload and retry');
    await tx.returnRequestEvent.create({ data: { returnRequestId: returnId, actorId: adminId, status: next, note: input.reviewNote } });
    return tx.returnRequest.findUnique({ where: { id: returnId }, include: { items: true, events: { orderBy: { createdAt: 'asc' } } } });
  }, { isolationLevel: 'Serializable' });
}

async function markReturnReceived(adminId, returnId, note) {
  return prisma.$transaction(async (tx) => {
    const request = await tx.returnRequest.findUnique({ where: { id: returnId } });
    if (!request) throw new AppError(404, 'RETURN_NOT_FOUND', 'Return request was not found');
    const changed = await tx.returnRequest.updateMany({
      where: { id: returnId, status: 'APPROVED' },
      data: { status: 'RECEIVED', receivedAt: new Date() }
    });
    if (changed.count !== 1) throw new AppError(409, 'RETURN_NOT_APPROVED', 'Only approved returns can be marked received');
    await tx.returnRequestEvent.create({ data: { returnRequestId: returnId, actorId: adminId, status: 'RECEIVED', note } });
    return tx.returnRequest.findUnique({ where: { id: returnId }, include: { items: true, events: { orderBy: { createdAt: 'asc' } } } });
  }, { isolationLevel: 'Serializable' });
}

async function recordVerifiedRefund(adminId, returnId, input) {
  return prisma.$transaction(async (tx) => {
    const request = await tx.returnRequest.findUnique({
      where: { id: returnId },
      include: { sellerOrder: { include: { customerOrder: true, settlement: true } }, items: true }
    });
    if (!request) throw new AppError(404, 'RETURN_NOT_FOUND', 'Return request was not found');
    if (request.status !== 'RECEIVED') throw new AppError(409, 'RETURN_NOT_RECEIVED', 'A return must be received before recording its refund');
    if (!request.sellerOrder.settlement) throw new AppError(409, 'SETTLEMENT_UNAVAILABLE', 'Seller settlement is missing; reconcile this order before refunding');

    await tx.$queryRaw`SELECT id FROM seller_orders WHERE id = ${request.sellerOrderId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${request.sellerOrder.sellerId}::uuid FOR UPDATE`;

    const capture = await tx.paymentTransaction.aggregate({
      where: { orderId: request.sellerOrder.customerOrderId, type: 'CAPTURE' },
      _sum: { amount: true }
    });
    const priorRefunds = await tx.paymentTransaction.aggregate({
      where: { orderId: request.sellerOrder.customerOrderId, type: 'REFUND' },
      _sum: { amount: true }
    });
    const capturedAmount = capture._sum.amount || new Decimal(0);
    const refundedAmount = priorRefunds._sum.amount || new Decimal(0);
    if (money(capturedAmount).minus(refundedAmount).lt(request.requestedAmount)) {
      throw new AppError(409, 'REFUND_EXCEEDS_CAPTURE', 'Refund would exceed the remaining captured amount for this order');
    }
    const attempt = await tx.paymentAttempt.findFirst({
      where: { orderId: request.sellerOrder.customerOrderId, status: 'SUCCEEDED' },
      orderBy: { createdAt: 'asc' }
    });
    if (!attempt) throw new AppError(409, 'CAPTURE_NOT_FOUND', 'A successful payment attempt is required before refunding');
    const attemptCapture = await tx.paymentTransaction.aggregate({
      where: { paymentAttemptId: attempt.id, type: 'CAPTURE' }, _sum: { amount: true }
    });
    const attemptRefunds = await tx.paymentTransaction.aggregate({
      where: { paymentAttemptId: attempt.id, type: 'REFUND' }, _sum: { amount: true }
    });
    const attemptCapturedAmount = attemptCapture._sum.amount || new Decimal(0);
    const attemptRefundedAmount = attemptRefunds._sum.amount || new Decimal(0);
    if (money(attemptCapturedAmount).minus(attemptRefundedAmount).lt(request.requestedAmount)) {
      throw new AppError(409, 'REFUND_EXCEEDS_ATTEMPT_CAPTURE', 'Refund exceeds the remaining capture on the selected payment attempt');
    }

    const settlement = request.sellerOrder.settlement;
    const previousSellerRefunds = await tx.paymentTransaction.aggregate({
      where: { type: 'REFUND', returnRequest: { is: { sellerOrderId: request.sellerOrderId } } },
      _sum: { amount: true }
    });
    const previousGrossRefund = previousSellerRefunds._sum.amount || new Decimal(0);
    const minorUnits = getCurrency(request.currencyCode)?.minorUnits ?? 2;
    const commissionBefore = money(previousGrossRefund).mul(settlement.rateBps)
      .div(10000).toDecimalPlaces(minorUnits, Prisma.Decimal.ROUND_HALF_UP);
    const commissionAfter = money(previousGrossRefund).plus(request.requestedAmount).mul(settlement.rateBps)
      .div(10000).toDecimalPlaces(minorUnits, Prisma.Decimal.ROUND_HALF_UP);
    const commissionReversal = commissionAfter.minus(commissionBefore);
    const sellerNetReversal = money(request.requestedAmount).minus(commissionReversal);
    const saleCredit = await tx.sellerLedgerEntry.findUnique({
      where: { referenceKey: `sale:${settlement.id}` },
      select: { id: true }
    });
    if (sellerNetReversal.gt(0) && !saleCredit) {
      throw new AppError(409, 'SELLER_PROCEEDS_NOT_RELEASED', 'Seller proceeds have not been released; refund requires manual financial reconciliation');
    }

    const changed = await tx.returnRequest.updateMany({
      where: { id: returnId, status: 'RECEIVED' },
      data: { status: 'REFUNDED', refundedAt: new Date(), refundReference: input.providerRefundReference }
    });
    if (changed.count !== 1) throw new AppError(409, 'RETURN_STATE_CONFLICT', 'Return state changed; reload and retry');

    await tx.paymentTransaction.create({
      data: {
        paymentAttemptId: attempt.id, orderId: request.sellerOrder.customerOrderId,
        type: 'REFUND', amount: request.requestedAmount, currencyCode: request.currencyCode,
        externalReference: input.providerRefundReference,
        idempotencyKey: `return-refund:${returnId}`, returnRequestId: returnId
      }
    });
    if (sellerNetReversal.gt(0)) {
      await tx.sellerLedgerEntry.create({
        data: {
          sellerId: request.sellerOrder.sellerId, type: 'ADJUSTMENT_DEBIT',
          amount: sellerNetReversal, currencyCode: request.currencyCode,
          referenceKey: `return-debit:${returnId}`,
          description: `Seller net proceeds reversed for refunded return ${returnId}`
        }
      });
    }
    await tx.returnRequestEvent.create({
      data: { returnRequestId: returnId, actorId: adminId, status: 'REFUNDED', note: `Externally verified refund reference: ${input.providerRefundReference}` }
    });
    return tx.returnRequest.findUnique({ where: { id: returnId }, include: { items: true, events: { orderBy: { createdAt: 'asc' } } } });
  }, { isolationLevel: 'Serializable', timeout: 15000 });
}


async function listRefundExceptions({ page, limit, status }) {
  const where = status ? { status } : {};
  const [items, total] = await prisma.$transaction([
    prisma.refundRequest.findMany({
      where, orderBy: { createdAt: 'asc' }, skip: (page - 1) * limit, take: limit,
      include: {
        order: { select: { id: true, orderNumber: true, status: true, customerId: true } },
        paymentAttempt: { select: { id: true, providerCode: true, providerReference: true, status: true, amount: true, currencyCode: true } },
        reviewer: { select: { id: true, email: true } }
      }
    }),
    prisma.refundRequest.count({ where })
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

async function recordVerifiedExceptionRefund(adminId, refundRequestId, providerRefundReference) {
  return prisma.$transaction(async (tx) => {
    const request = await tx.refundRequest.findUnique({ where: { id: refundRequestId } });
    if (!request) throw new AppError(404, 'REFUND_REQUEST_NOT_FOUND', 'Refund request was not found');
    if (!['REQUESTED', 'PROCESSING'].includes(request.status)) {
      throw new AppError(409, 'REFUND_REQUEST_NOT_OPEN', 'Only open refund requests can be completed');
    }
    await tx.$queryRaw`SELECT id FROM payment_attempts WHERE id = ${request.paymentAttemptId}::uuid FOR UPDATE`;
    const attempt = await tx.paymentAttempt.findUnique({ where: { id: request.paymentAttemptId } });
    if (!attempt || attempt.status !== 'SUCCEEDED') {
      throw new AppError(409, 'CAPTURE_NOT_FOUND', 'A successful captured payment is required before recording this refund');
    }
    const capture = await tx.paymentTransaction.aggregate({
      where: { paymentAttemptId: attempt.id, type: 'CAPTURE' }, _sum: { amount: true }
    });
    const refunds = await tx.paymentTransaction.aggregate({
      where: { paymentAttemptId: attempt.id, type: 'REFUND' }, _sum: { amount: true }
    });
    const captured = capture._sum.amount || new Decimal(0);
    const alreadyRefunded = refunds._sum.amount || new Decimal(0);
    if (money(captured).minus(alreadyRefunded).lt(request.amount)) {
      throw new AppError(409, 'REFUND_EXCEEDS_CAPTURE', 'Refund would exceed the remaining captured amount');
    }
    const changed = await tx.refundRequest.updateMany({
      where: { id: refundRequestId, status: { in: ['REQUESTED', 'PROCESSING'] } },
      data: {
        status: 'SUCCEEDED', reviewedById: adminId,
        providerRefundReference, refundedAt: new Date()
      }
    });
    if (changed.count !== 1) throw new AppError(409, 'REFUND_STATE_CONFLICT', 'Refund request changed; reload and retry');
    await tx.paymentTransaction.create({
      data: {
        paymentAttemptId: attempt.id, orderId: request.orderId, type: 'REFUND',
        amount: request.amount, currencyCode: request.currencyCode,
        externalReference: providerRefundReference,
        idempotencyKey: `exception-refund:${refundRequestId}`
      }
    });
    return tx.refundRequest.findUnique({ where: { id: refundRequestId } });
  }, { isolationLevel: 'Serializable', timeout: 15000 });
}

module.exports = {
  createReturnRequest, listCustomerReturns, listAdminReturns,
  reviewReturnRequest, markReturnReceived, recordVerifiedRefund,
  listRefundExceptions, recordVerifiedExceptionRefund
};
