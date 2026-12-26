const prisma = require("../config/prisma");
const AppError = require("../utils/app-error");

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

function resolveDateRange(input = {}) {
  const today = new Date();
  const toDate = input.to || today.toISOString().slice(0, 10);
  const toStart = new Date(`${toDate}T00:00:00.000Z`);
  if (!Number.isFinite(toStart.getTime()) || toStart.toISOString().slice(0, 10) !== toDate) {
    throw new AppError(400, "INVALID_DATE_RANGE", "Use real calendar dates in YYYY-MM-DD format");
  }
  const defaultFrom = new Date(toStart);
  defaultFrom.setUTCDate(defaultFrom.getUTCDate() - 29);
  const fromDate = input.from || defaultFrom.toISOString().slice(0, 10);
  const from = new Date(`${fromDate}T00:00:00.000Z`);
  const toExclusive = new Date(toStart.getTime() + DAY_MS);

  if (!Number.isFinite(from.getTime()) || from.toISOString().slice(0, 10) !== fromDate) {
    throw new AppError(400, "INVALID_DATE_RANGE", "Use real calendar dates in YYYY-MM-DD format");
  }
  if (from > toStart) throw new AppError(400, "INVALID_DATE_RANGE", "from must be on or before to");
  if (Math.floor((toStart - from) / DAY_MS) + 1 > MAX_RANGE_DAYS) {
    throw new AppError(400, "DATE_RANGE_TOO_LARGE", "Date range cannot exceed 366 calendar days");
  }
  return { fromDate, toDate, from, toExclusive };
}

function decimalString(value) {
  return value == null ? "0" : value.toString();
}

function compareDecimalStrings(left, right) {
  const toMinorUnits = (value) => {
    const text = String(value);
    const negative = text.startsWith("-");
    const unsigned = negative ? text.slice(1) : text;
    const [whole, fraction = ""] = unsigned.split(".");
    const amount = BigInt(`${whole || "0"}${fraction.padEnd(2, "0").slice(0, 2)}`);
    return negative ? -amount : amount;
  };
  const a = toMinorUnits(left);
  const b = toMinorUnits(right);
  return a > b ? 1 : a < b ? -1 : 0;
}

function countForStatus(rows, status) {
  return rows.find((row) => row.status === status)?._count?._all || 0;
}

function sumCounts(rows) {
  return rows.reduce((sum, row) => sum + (row._count?._all || 0), 0);
}

async function getOverview() {
  const [
    userCounts, customerUsers, sellerCounts, pendingApplications,
    productCounts, orderCounts, paidTotals, paymentCounts, refundCounts
  ] = await Promise.all([
    prisma.user.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.user.count({ where: { userRoles: { some: { role: { name: "CUSTOMER" } } } } }),
    prisma.sellerProfile.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.sellerApplication.count({ where: { status: "PENDING" } }),
    prisma.product.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.customerOrder.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.customerOrder.groupBy({
      by: ["currencyCode"],
      where: { status: "PAID" },
      _sum: { total: true },
      _count: { _all: true }
    }),
    prisma.paymentAttempt.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.refundRequest.groupBy({ by: ["status"], _count: { _all: true } })
  ]);

  return {
    generatedAt: new Date().toISOString(),
    users: {
      total: sumCounts(userCounts),
      active: countForStatus(userCounts, "ACTIVE"),
      customers: customerUsers
    },
    sellers: {
      total: sumCounts(sellerCounts),
      active: countForStatus(sellerCounts, "ACTIVE"),
      suspended: countForStatus(sellerCounts, "SUSPENDED"),
      deactivated: countForStatus(sellerCounts, "DEACTIVATED"),
      pendingApplications
    },
    products: {
      active: countForStatus(productCounts, "ACTIVE"),
      draft: countForStatus(productCounts, "DRAFT"),
      archived: countForStatus(productCounts, "ARCHIVED")
    },
    orders: {
      pendingPayment: countForStatus(orderCounts, "PENDING_PAYMENT"),
      paid: countForStatus(orderCounts, "PAID"),
      cancelled: countForStatus(orderCounts, "CANCELLED")
    },
    payments: {
      initiated: countForStatus(paymentCounts, "INITIATED"),
      pending: countForStatus(paymentCounts, "PENDING"),
      succeeded: countForStatus(paymentCounts, "SUCCEEDED"),
      failed: countForStatus(paymentCounts, "FAILED"),
      cancelled: countForStatus(paymentCounts, "CANCELLED")
    },
    refunds: {
      requested: countForStatus(refundCounts, "REQUESTED"),
      processing: countForStatus(refundCounts, "PROCESSING"),
      succeeded: countForStatus(refundCounts, "SUCCEEDED"),
      failed: countForStatus(refundCounts, "FAILED")
    },
    paidSales: paidTotals.map((row) => ({
      currencyCode: row.currencyCode,
      grossAmount: decimalString(row._sum.total),
      paidOrderCount: row._count._all
    }))
  };
}

async function getSalesAnalytics(input) {
  const range = resolveDateRange(input);
  const where = { status: "PAID", createdAt: { gte: range.from, lt: range.toExclusive } };
  const [totals, dailyRows] = await Promise.all([
    prisma.customerOrder.groupBy({
      by: ["currencyCode"],
      where,
      _sum: { total: true },
      _count: { _all: true }
    }),
    prisma.$queryRaw`
      SELECT
        to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
        currency_code AS "currencyCode",
        SUM(total)::text AS "grossAmount",
        COUNT(*)::int AS "paidOrderCount"
      FROM customer_orders
      WHERE status = 'PAID'
        AND created_at >= ${range.from}
        AND created_at < ${range.toExclusive}
      GROUP BY 1, 2
      ORDER BY 1 ASC, 2 ASC
    `
  ]);

  return {
    from: range.fromDate,
    to: range.toDate,
    timezone: "UTC",
    totals: totals.map((row) => ({
      currencyCode: row.currencyCode,
      grossAmount: decimalString(row._sum.total),
      paidOrderCount: row._count._all
    })),
    daily: dailyRows.map((row) => ({
      day: row.day,
      currencyCode: row.currencyCode,
      grossAmount: decimalString(row.grossAmount),
      paidOrderCount: Number(row.paidOrderCount)
    }))
  };
}

async function getTopSellers(input) {
  const range = resolveDateRange(input);
  const limit = input.limit || 10;
  const groups = await prisma.sellerOrder.groupBy({
    by: ["sellerId", "currencyCode"],
    where: {
      status: "PAID",
      customerOrder: {
        is: { status: "PAID", createdAt: { gte: range.from, lt: range.toExclusive } }
      }
    },
    _sum: { subtotal: true },
    _count: { _all: true }
  });

  if (!groups.length) return { from: range.fromDate, to: range.toDate, timezone: "UTC", currencies: [] };

  const sellerIds = [...new Set(groups.map((row) => row.sellerId))];
  const sellers = await prisma.sellerProfile.findMany({
    where: { id: { in: sellerIds } },
    select: {
      id: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      store: { select: { id: true, name: true, slug: true } }
    }
  });
  const byId = new Map(sellers.map((seller) => [seller.id, seller]));
  const buckets = new Map();
  for (const row of groups) {
    const bucket = buckets.get(row.currencyCode) || [];
    bucket.push({
      sellerId: row.sellerId,
      store: byId.get(row.sellerId)?.store || null,
      seller: byId.get(row.sellerId)?.user || null,
      grossSales: decimalString(row._sum.subtotal),
      paidSellerOrderCount: row._count._all
    });
    buckets.set(row.currencyCode, bucket);
  }

  return {
    from: range.fromDate,
    to: range.toDate,
    timezone: "UTC",
    currencies: [...buckets.entries()].map(([currencyCode, rows]) => ({
      currencyCode,
      sellers: rows.sort((a, b) => compareDecimalStrings(b.grossSales, a.grossSales)).slice(0, limit)
    }))
  };
}

async function listOrders(input) {
  const skip = (input.page - 1) * input.limit;
  const where = input.status ? { status: input.status } : {};
  const [items, total] = await Promise.all([
    prisma.customerOrder.findMany({
      where, skip, take: input.limit, orderBy: { createdAt: "desc" },
      select: {
        id: true, orderNumber: true, status: true, currencyCode: true, subtotal: true, total: true, createdAt: true,
        customer: { select: { id: true, email: true, firstName: true, lastName: true } },
        sellerOrders: {
          select: {
            id: true, status: true, fulfillmentStatus: true, currencyCode: true, subtotal: true,
            seller: { select: { id: true, user: { select: { id: true, email: true } }, store: { select: { name: true, slug: true } } } }
          }
        }
      }
    }),
    prisma.customerOrder.count({ where })
  ]);
  return { items, pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) } };
}

async function listPayments(input) {
  const skip = (input.page - 1) * input.limit;
  const where = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.providerCode ? { providerCode: input.providerCode } : {})
  };
  const [items, total] = await Promise.all([
    prisma.paymentAttempt.findMany({
      where, skip, take: input.limit, orderBy: { createdAt: "desc" },
      select: {
        id: true, providerCode: true, status: true, amount: true, currencyCode: true,
        providerReference: true, createdAt: true, updatedAt: true,
        user: { select: { id: true, email: true } },
        order: { select: { id: true, orderNumber: true, status: true, total: true, currencyCode: true } }
      }
    }),
    prisma.paymentAttempt.count({ where })
  ]);
  return { items, pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) } };
}

async function listRefundRequests(input) {
  const skip = (input.page - 1) * input.limit;
  const where = input.status ? { status: input.status } : {};
  const [items, total] = await Promise.all([
    prisma.refundRequest.findMany({
      where, skip, take: input.limit, orderBy: { createdAt: "desc" },
      select: {
        id: true, amount: true, currencyCode: true, status: true, reason: true, createdAt: true, updatedAt: true,
        order: { select: { id: true, orderNumber: true, status: true } },
        paymentAttempt: { select: { id: true, providerCode: true, status: true, providerReference: true } }
      }
    }),
    prisma.refundRequest.count({ where })
  ]);
  return { items, pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) } };
}

module.exports = { getOverview, getSalesAnalytics, getTopSellers, listOrders, listPayments, listRefundRequests, resolveDateRange, compareDecimalStrings };
