jest.mock("../src/config/prisma", () => ({
  user: { count: jest.fn(), groupBy: jest.fn() },
  sellerProfile: { count: jest.fn(), groupBy: jest.fn(), findMany: jest.fn() },
  sellerApplication: { count: jest.fn() },
  product: { count: jest.fn(), groupBy: jest.fn() },
  customerOrder: { count: jest.fn(), groupBy: jest.fn(), findMany: jest.fn() },
  sellerOrder: { groupBy: jest.fn() },
  paymentAttempt: { count: jest.fn(), groupBy: jest.fn(), findMany: jest.fn() },
  refundRequest: { count: jest.fn(), groupBy: jest.fn(), findMany: jest.fn() },
  $queryRaw: jest.fn(),
}));

const prisma = require("../src/config/prisma");
const service = require("../src/services/admin-dashboard.service");
const schemas = require("../src/validation/admin-dashboard.schemas");

beforeEach(() => jest.clearAllMocks());

const authorize = require("../src/middleware/authorize");

describe("admin authorization", () => {
  test("denies dashboard access to a customer role", () => {
    const next = jest.fn();
    authorize("ADMIN")({ auth: { roles: ["CUSTOMER"] } }, {}, next);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  test("allows an administrator role", () => {
    const next = jest.fn();
    authorize("ADMIN")({ auth: { roles: ["ADMIN"] } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });
});

describe("admin dashboard validation", () => {
  test("accepts a valid bounded date range", () => {
    expect(
      schemas.dateRange.safeParse({ from: "2026-01-01", to: "2026-12-31" })
        .success,
    ).toBe(true);
  });

  test("rejects invalid calendar dates and reversed ranges", () => {
    expect(
      schemas.dateRange.safeParse({ from: "2026-02-30", to: "2026-03-01" })
        .success,
    ).toBe(false);
    expect(
      schemas.dateRange.safeParse({ from: "2026-03-02", to: "2026-03-01" })
        .success,
    ).toBe(false);
  });

  test("rejects ranges longer than 366 calendar days and unknown query fields", () => {
    expect(
      schemas.dateRange.safeParse({ from: "2024-01-01", to: "2025-01-02" })
        .success,
    ).toBe(false);
    expect(schemas.dateRange.safeParse({ currency: "ETB" }).success).toBe(
      false,
    );
  });

  test("applies pagination defaults and caps page size", () => {
    expect(schemas.ordersQuery.parse({})).toEqual({ page: 1, limit: 25 });
    expect(schemas.ordersQuery.safeParse({ limit: "101" }).success).toBe(false);
  });
});

describe("admin dashboard analytics service", () => {
  test("returns platform counts and gross paid totals by currency", async () => {
    prisma.user.groupBy.mockResolvedValue([
      { status: "ACTIVE", _count: { _all: 12 } },
    ]);
    prisma.user.count.mockResolvedValue(12);
    prisma.sellerProfile.groupBy.mockResolvedValue([
      { status: "ACTIVE", _count: { _all: 3 } },
    ]);
    prisma.sellerApplication.count.mockResolvedValue(2);
    prisma.product.groupBy.mockResolvedValue([
      { status: "ACTIVE", _count: { _all: 8 } },
    ]);
    prisma.customerOrder.groupBy
      .mockResolvedValueOnce([{ status: "PAID", _count: { _all: 4 } }])
      .mockResolvedValueOnce([
        { currencyCode: "ETB", _sum: { total: "900.00" }, _count: { _all: 4 } },
      ]);
    prisma.paymentAttempt.groupBy.mockResolvedValue([
      { status: "SUCCEEDED", _count: { _all: 5 } },
    ]);
    prisma.refundRequest.groupBy.mockResolvedValue([
      { status: "REQUESTED", _count: { _all: 1 } },
    ]);
    const result = await service.getOverview();
    expect(result.users).toEqual({ total: 12, active: 12, customers: 12 });
    expect(result.sellers).toEqual({
      total: 3,
      active: 3,
      suspended: 0,
      deactivated: 0,
      pendingApplications: 2,
    });
    expect(result.paidSales).toEqual([
      { currencyCode: "ETB", grossAmount: "900.00", paidOrderCount: 4 },
    ]);
    expect(result).toHaveProperty("generatedAt");
  });

  test("returns paid sales grouped by currency without mixing currencies", async () => {
    prisma.customerOrder.groupBy.mockResolvedValue([
      { currencyCode: "ETB", _sum: { total: "150.00" }, _count: { _all: 3 } },
      { currencyCode: "USD", _sum: { total: "20.00" }, _count: { _all: 1 } },
    ]);

    prisma.$queryRaw.mockResolvedValue([]);

    const result = await service.getSalesAnalytics({
      from: "2026-01-01",
      to: "2026-01-02",
    });

    expect(result.totals).toEqual([
      { currencyCode: "ETB", grossAmount: "150.00", paidOrderCount: 3 },
      { currencyCode: "USD", grossAmount: "20.00", paidOrderCount: 1 },
    ]);

    expect(result.daily).toEqual([]);

    expect(prisma.customerOrder.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "PAID",
          createdAt: {
            gte: new Date("2026-01-01T00:00:00.000Z"),
            lt: new Date("2026-01-03T00:00:00.000Z"),
          },
        },
      }),
    );
  });

  test("builds a UTC daily series from parameterized aggregate SQL", async () => {
    prisma.customerOrder.groupBy.mockResolvedValue([]);
    prisma.$queryRaw.mockResolvedValue([
      {
        day: "2026-01-01",
        currencyCode: "ETB",
        grossAmount: "10.50",
        paidOrderCount: 1,
      },
    ]);
    const result = await service.getSalesAnalytics({
      from: "2026-01-01",
      to: "2026-01-01",
    });
    expect(result.timezone).toBe("UTC");
    expect(result.daily).toEqual([
      {
        day: "2026-01-01",
        currencyCode: "ETB",
        grossAmount: "10.50",
        paidOrderCount: 1,
      },
    ]);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  test("ranks sellers with decimal-safe comparison and keeps currencies separate", async () => {
    prisma.sellerOrder.groupBy.mockResolvedValue([
      {
        sellerId: "seller-a",
        currencyCode: "ETB",
        _sum: { subtotal: "100000000000000000.00" },
        _count: { _all: 2 },
      },
      {
        sellerId: "seller-b",
        currencyCode: "ETB",
        _sum: { subtotal: "100000000000000000.01" },
        _count: { _all: 1 },
      },
      {
        sellerId: "seller-c",
        currencyCode: "USD",
        _sum: { subtotal: "1.00" },
        _count: { _all: 4 },
      },
    ]);
    prisma.sellerProfile.findMany.mockResolvedValue([
      { id: "seller-a", user: { id: "u-a" }, store: { name: "A" } },
      { id: "seller-b", user: { id: "u-b" }, store: { name: "B" } },
      { id: "seller-c", user: { id: "u-c" }, store: { name: "C" } },
    ]);
    const result = await service.getTopSellers({
      from: "2026-01-01",
      to: "2026-01-31",
      limit: 5,
    });
    expect(result.currencies).toHaveLength(2);
    expect(
      result.currencies.find((x) => x.currencyCode === "ETB").sellers[0]
        .sellerId,
    ).toBe("seller-b");
    expect(
      result.currencies.find((x) => x.currencyCode === "USD").sellers,
    ).toHaveLength(1);
    expect(prisma.sellerOrder.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "PAID",
          customerOrder: {
            is: {
              status: "PAID",
              createdAt: {
                gte: new Date("2026-01-01T00:00:00.000Z"),
                lt: new Date("2026-02-01T00:00:00.000Z"),
              },
            },
          },
        }),
      }),
    );
  });

  test("paginates administrator order oversight and applies status filters", async () => {
    prisma.customerOrder.findMany.mockResolvedValue([{ id: "order-1" }]);
    prisma.customerOrder.count.mockResolvedValue(31);
    const result = await service.listOrders({
      page: 2,
      limit: 10,
      status: "PAID",
    });
    expect(result.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 31,
      pages: 4,
    });
    expect(prisma.customerOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "PAID" },
        skip: 10,
        take: 10,
      }),
    );
  });

  test("rejects oversized and malformed date ranges in the service even outside HTTP validation", () => {
    try {
      service.resolveDateRange({ from: "2024-01-01", to: "2025-01-02" });
      throw new Error("Expected oversized date range to fail");
    } catch (error) {
      expect(error).toMatchObject({
        code: "DATE_RANGE_TOO_LARGE",
        statusCode: 400,
      });
    }
    try {
      service.resolveDateRange({ to: "not-a-date" });
      throw new Error("Expected malformed date range to fail");
    } catch (error) {
      expect(error).toMatchObject({
        code: "INVALID_DATE_RANGE",
        statusCode: 400,
      });
    }
  });
});
