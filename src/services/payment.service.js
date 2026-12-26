const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const prisma = require('../config/prisma');
const AppError = require('../utils/app-error');
const providers = require('../payments/provider-registry');
const { isTransactionCurrencyEnabled, getCurrency, validateAmountPrecision } = require('../config/markets');

function existingAttemptForOrder(attempt, orderId) {
  if (attempt.orderId !== orderId) {
    throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key has already been used for a different order');
  }
  return safeAttempt(attempt);
}

function safeAttempt(attempt) {
  return {
    id: attempt.id, orderId: attempt.orderId, providerCode: attempt.providerCode,
    status: attempt.status, amount: attempt.amount, currencyCode: attempt.currencyCode,
    checkoutUrl: attempt.checkoutUrl, expiresAt: attempt.expiresAt,
    createdAt: attempt.createdAt, updatedAt: attempt.updatedAt
  };
}

async function createPaymentIntent(userId, orderId, idempotencyKey) {
  const existing = await prisma.paymentAttempt.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
  if (existing) return existingAttemptForOrder(existing, orderId);

  const provider = providers.getProvider();
  if (!provider) throw new AppError(503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'No payment provider is configured yet');

  let attempt;
  try {
    attempt = await prisma.$transaction(async tx => {
      // Serialize payment initiation for this order so two browser requests cannot create two live charges.
      const locked = await tx.$queryRaw`SELECT id FROM customer_orders WHERE id = ${orderId}::uuid AND customer_id = ${userId}::uuid FOR UPDATE`;
      if (!locked.length) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found');
      const order = await tx.customerOrder.findUnique({ where: { id: orderId } });
      if (!order || order.status !== 'PENDING_PAYMENT' || order.expiresAt <= new Date()) throw new AppError(409, 'ORDER_NOT_PAYABLE', 'Only unexpired pending-payment orders can be paid');
      const activeAttempt = await tx.paymentAttempt.findFirst({
        where: { orderId, status: { in: ['INITIATED', 'PENDING'] } },
        orderBy: { createdAt: 'desc' }
      });
      if (activeAttempt) throw new AppError(409, 'PAYMENT_ALREADY_IN_PROGRESS', 'A payment attempt is already active for this order');
      return tx.paymentAttempt.create({ data: {
        orderId: order.id, userId, providerCode: provider.code, status: 'INITIATED',
        amount: order.total, currencyCode: order.currencyCode, idempotencyKey
      } });
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    if (error.code === 'P2002') {
      const raced = await prisma.paymentAttempt.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
      if (raced) return existingAttemptForOrder(raced, orderId);
    }
    throw error;
  }

  try {
    const order = await prisma.customerOrder.findUnique({ where: { id: orderId }, select: { orderNumber: true } });
    const result = await provider.createCheckout({
      attemptId: attempt.id, orderNumber: order.orderNumber,
      amount: attempt.amount.toFixed(getCurrency(attempt.currencyCode)?.minorUnits ?? 2), currencyCode: attempt.currencyCode,
      idempotencyKey
    });
    if (!result || typeof result.providerReference !== 'string' || !result.providerReference ||
        typeof result.checkoutUrl !== 'string' || !/^https:\/\//i.test(result.checkoutUrl)) {
      throw new Error('Provider returned an invalid checkout response');
    }
    const updated = await prisma.paymentAttempt.update({ where: { id: attempt.id }, data: {
      status: 'PENDING', providerReference: result.providerReference,
      checkoutUrl: result.checkoutUrl, expiresAt: result.expiresAt || null
    } });
    return safeAttempt(updated);
  } catch (error) {
    await prisma.paymentAttempt.updateMany({ where: { id: attempt.id, status: 'INITIATED' }, data: { status: 'FAILED' } });
    throw new AppError(502, 'PAYMENT_INITIALIZATION_FAILED', 'The payment provider could not initialize this payment');
  }
}

async function listOrderPayments(userId, orderId) {
  const order = await prisma.customerOrder.findFirst({ where: { id: orderId, customerId: userId }, select: { id: true } });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found');
  const attempts = await prisma.paymentAttempt.findMany({ where: { orderId, userId }, orderBy: { createdAt: 'desc' } });
  return attempts.map(safeAttempt);
}

async function processWebhook(providerCode, rawBody, headers) {
  const provider = providers.getProvider(providerCode);
  if (!provider) throw new AppError(404, 'PAYMENT_PROVIDER_NOT_FOUND', 'Payment provider is not configured');
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) throw new AppError(400, 'INVALID_WEBHOOK_BODY', 'Webhook body must be raw JSON bytes');

  let event;
  try { event = await provider.verifyWebhook(rawBody, headers); }
  catch { throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature is invalid'); }
  if (!event || typeof event.eventId !== 'string' || typeof event.providerReference !== 'string' ||
      !['payment.succeeded', 'payment.failed', 'payment.cancelled'].includes(event.type) ||
      event.eventId.length > 180 || event.providerReference.length > 180 ||
      typeof event.amount !== 'string' || !/^\d{1,12}(?:\.\d{1,4})?$/.test(event.amount) || typeof event.currencyCode !== 'string' || !isTransactionCurrencyEnabled(event.currencyCode)) {
    throw new AppError(400, 'INVALID_PROVIDER_EVENT', 'Provider webhook event is malformed or unsupported');
  }
  let amount;
  try { amount = new Prisma.Decimal(event.amount); }
  catch { throw new AppError(400, 'INVALID_PROVIDER_EVENT', 'Provider webhook amount is invalid'); }
  if (!amount.isFinite() || amount.lte(0) || !/^[A-Z]{3}$/.test(event.currencyCode) || !validateAmountPrecision(event.amount, event.currencyCode).valid) {
    throw new AppError(400, 'INVALID_PROVIDER_EVENT', 'Provider webhook amount or currency is invalid');
  }
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

  try {
    return await prisma.$transaction(async tx => {
      await tx.paymentWebhookEvent.create({ data: { providerCode, eventId: event.eventId, payloadHash } });
      // Serialize distinct webhook events for one attempt to prevent competing terminal transitions.
      await tx.$queryRaw`SELECT id FROM payment_attempts WHERE provider_code = ${providerCode} AND provider_reference = ${event.providerReference} FOR UPDATE`;
      const attempt = await tx.paymentAttempt.findFirst({ where: { providerCode, providerReference: event.providerReference } });
      // Do not acknowledge unknown references: the provider may be retrying a callback that raced
      // the checkout API's persistence of the provider reference.
      if (!attempt) throw new AppError(404, 'PAYMENT_ATTEMPT_NOT_FOUND', 'Payment attempt is not available yet');
      if (!attempt.amount.equals(amount) || attempt.currencyCode !== event.currencyCode) {
        throw new AppError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Webhook amount or currency does not match the payment attempt');
      }
      // Success is authoritative even if an earlier failure/cancellation callback arrived first.
      // Providers can deliver callbacks out of order; ignoring a late capture would leave money
      // collected while the order remains unpaid. A success already committed is terminal.
      if (attempt.status === 'SUCCEEDED') {
        return { accepted: true, matched: true, duplicate: false, status: 'SUCCEEDED' };
      }

      if (event.type === 'payment.succeeded') {
        await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'SUCCEEDED' } });
        await tx.paymentTransaction.create({ data: {
          paymentAttemptId: attempt.id, orderId: attempt.orderId, type: 'CAPTURE',
          amount, currencyCode: attempt.currencyCode,
          externalReference: event.providerReference, idempotencyKey: `capture:${attempt.id}`
        } });
        const paid = await tx.customerOrder.updateMany({ where: { id: attempt.orderId, status: 'PENDING_PAYMENT' }, data: { status: 'PAID' } });
        if (paid.count === 1) {
          await tx.sellerOrder.updateMany({ where: { customerOrderId: attempt.orderId, status: 'PENDING_PAYMENT' }, data: { status: 'PAID' } });
          // Commission snapshots and seller credits are committed atomically with payment capture.
          const sellerOrders = await tx.sellerOrder.findMany({
            where: { customerOrderId: attempt.orderId },
            select: { id: true, sellerId: true, subtotal: true, currencyCode: true }
          });
          for (const sellerOrder of sellerOrders) {
            await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerOrder.sellerId}::uuid FOR UPDATE`;
            const rule = await tx.commissionRule.findFirst({
              where: { currencyCode: sellerOrder.currencyCode, isActive: true, effectiveFrom: { lte: new Date() } },
              orderBy: { effectiveFrom: 'desc' }
            });
            if (!rule) {
              throw new AppError(409, 'COMMISSION_RULE_MISSING', `No active commission rule is configured for ${sellerOrder.currencyCode}`);
            }
            const gross = new Prisma.Decimal(sellerOrder.subtotal);
            const minorUnits = getCurrency(sellerOrder.currencyCode)?.minorUnits ?? 2;
            const commission = gross.mul(rule.rateBps).div(10000).toDecimalPlaces(minorUnits, Prisma.Decimal.ROUND_HALF_UP);
            const net = gross.minus(commission);
            const settlement = await tx.sellerSettlement.create({ data: {
              sellerOrderId: sellerOrder.id, sellerId: sellerOrder.sellerId, commissionRuleId: rule.id,
              currencyCode: sellerOrder.currencyCode, grossAmount: gross,
              commissionAmount: commission, netAmount: net, rateBps: rule.rateBps
            } });
          }
        } else {
          const order = await tx.customerOrder.findUnique({ where: { id: attempt.orderId }, select: { status: true } });
          if (order && order.status !== 'PENDING_PAYMENT') {
            const reason = order.status === 'CANCELLED'
              ? 'Payment succeeded after the order was cancelled; refund review required'
              : 'Payment succeeded after another attempt already paid the order; duplicate charge refund review required';
            await tx.refundRequest.create({ data: {
              paymentAttemptId: attempt.id, orderId: attempt.orderId, amount,
              currencyCode: attempt.currencyCode, reason
            } });
          }
        }
        return { accepted: true, matched: true, status: 'SUCCEEDED' };
      }

      // A late failure/cancellation must never downgrade a successful capture.
      if (attempt.status === 'FAILED' || attempt.status === 'CANCELLED') {
        return { accepted: true, matched: true, duplicate: false, status: attempt.status };
      }

      const nextStatus = event.type === 'payment.failed' ? 'FAILED' : 'CANCELLED';
      await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: nextStatus } });
      return { accepted: true, matched: true, status: nextStatus };
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    if (error.code === 'P2002') {
      const priorEvent = await prisma.paymentWebhookEvent.findUnique({
        where: { providerCode_eventId: { providerCode, eventId: event.eventId } },
        select: { payloadHash: true }
      });
      if (priorEvent && priorEvent.payloadHash === payloadHash) return { accepted: true, duplicate: true };
      if (priorEvent) throw new AppError(409, 'WEBHOOK_EVENT_ID_REUSED', 'Provider reused an event ID with a different payload');
    }
    if (error.code === 'P2034') throw new AppError(409, 'PAYMENT_WEBHOOK_CONFLICT', 'Webhook processing conflicted; provider may safely retry');
    throw error;
  }
}

module.exports = { createPaymentIntent, listOrderPayments, processWebhook };
