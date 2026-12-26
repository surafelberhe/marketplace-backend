# Phase 10 — Admin Dashboard and Analytics

This patch adds read-only administrator dashboard and analytics APIs using the existing schema. It does not add or modify database tables and does not require a migration.

## Authorization

Every route is protected by access-token authentication and the `ADMIN` role. Customer and seller accounts must receive HTTP 403. Do not rely on frontend route guards for authorization.

## Endpoints

All endpoints are under `/api/v1/admin`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/dashboard/overview` | Platform counts and paid sales totals |
| GET | `/analytics/sales?from=YYYY-MM-DD&to=YYYY-MM-DD` | Paid order gross totals and daily series |
| GET | `/analytics/top-sellers?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=10` | Seller gross sales ranked separately per currency |
| GET | `/orders?page=1&limit=25&status=PAID` | Paginated customer orders with seller suborders |
| GET | `/payments?page=1&limit=25&status=SUCCEEDED` | Paginated payment attempts |
| GET | `/refund-requests?page=1&limit=25&status=REQUESTED` | Paginated refund request oversight |

Date ranges use UTC calendar dates, include both `from` and `to` dates, and are limited to 366 calendar days. If omitted, analytics default to the most recent 30 UTC calendar days. `limit` is capped at 100 for paginated lists and 20 for the seller leaderboard.

## Metric definitions and limitations

- `users.customers` counts accounts assigned the `CUSTOMER` role; users may also hold other roles.\n- Paid gross sales are the sum of `CustomerOrder.total` for orders whose status is `PAID`.
- Seller gross sales are the sum of `SellerOrder.subtotal` for paid seller orders whose parent customer order is also `PAID`.
- Currency totals and seller rankings are separated by currency. Never sum or rank monetary values across different currencies.
- These figures are gross order values, not net revenue, profit, commission, or seller payable balances.
- Payment attempt counts describe payment workflow records; they are not interchangeable with order counts.
- Refund request counts describe request workflow states. This phase does not execute provider refunds or calculate net sales.
- Analytics are based on order creation date, not payment capture date, because the current schema does not store a dedicated paid-at timestamp. Treat this as an explicit reporting limitation until a future accounting phase adds a reliable capture timestamp.
- The current schema has no commission, seller payout, dispute, audit-log, or product moderation workflow. This patch does not fabricate those features.

## Apply

Merge the patch into the project root. No Prisma migration or database reset is required. Run:

```powershell
npm test -- --runInBand tests/admin-dashboard.test.js
npm test
npm run test:coverage
```

Then rebuild/restart the API container if it is running:

```powershell
docker compose up -d --build api
docker compose logs --tail 100 api
```

Verify with a freshly authenticated administrator token. Do not paste access tokens into chat:

```powershell
$Headers = @{ Authorization = "Bearer $AccessToken" }
Invoke-RestMethod -Method Get -Uri "http://localhost:4000/api/v1/admin/dashboard/overview" -Headers $Headers
Invoke-RestMethod -Method Get -Uri "http://localhost:4000/api/v1/admin/analytics/sales" -Headers $Headers
```

Use a local PowerShell variable for the token. Customer and seller tokens should receive 403 for every admin endpoint.
