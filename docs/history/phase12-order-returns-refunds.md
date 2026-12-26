# Phase 12 — Order Expiry, Returns and Refund Reconciliation

## Included

- Checkout assigns a configurable unpaid-order expiry (`ORDER_PAYMENT_TTL_MINUTES`, default 30; allowed 5–1440).
- A safe, repeatable expiry job cancels overdue pending orders and releases each inventory reservation in the same database transaction.
- Payment initiation refuses expired orders.
- A late successful payment callback after cancellation is recorded as a refund exception instead of silently marking the order paid.
- Customers can request item-level returns for delivered seller orders within a configurable return window (`RETURN_WINDOW_DAYS`, default 14; allowed 1–90).
- Admins can approve/reject returns, record receipt of returned goods, and record an externally verified refund.
- Partial return quantities are checked against all previous non-rejected return requests under a seller-order row lock.
- Refund completion writes a payment refund transaction and an append-only seller-ledger debit for the seller's net share. Commission reversal uses cumulative rounding to avoid penny drift across multiple partial returns.
- If seller proceeds have already been paid out, the debit can create a negative available balance. Future payout requests are blocked until the balance recovers.
- Exceptional refunds for late/duplicate payment captures can be recorded separately by an administrator.
- Provider webhook event IDs are checked against the payload hash. Reusing an event ID with a different payload is rejected rather than acknowledged as a duplicate.

## Order expiry operations

The database does not run background jobs by itself. Schedule the following command to run every minute using Windows Task Scheduler, cron, or your deployment scheduler:

```powershell
docker compose run --rm api npm run orders:expire
```

It is safe to run repeatedly and processes batches of up to 100 until no full batch remains. If a batch fails due to a transient serialization conflict, rerun the job. Do not run migrations or reset the database as part of the scheduled task.

Existing pending orders receive a fresh 30-minute expiry window when this additive migration is first applied. New checkouts use `ORDER_PAYMENT_TTL_MINUTES`.

Expired orders use the existing `CANCELLED` status plus `expiredAt` to distinguish expiry from customer cancellation. No new order status enum value is required.

## Customer API

- `POST /api/v1/orders/:orderId/returns`
- `GET /api/v1/orders/:orderId/returns`

Request example:

```json
{
  "sellerOrderId": "seller-order-uuid",
  "reason": "Item arrived damaged",
  "items": [
    { "orderItemId": "order-item-uuid", "quantity": 1 }
  ]
}
```

The return window is measured conservatively from the earliest parcel delivery timestamp for the seller order. All parcels must be `DELIVERED`; partial delivery and returned parcels are not eligible. This is deliberately conservative because the current schema does not allocate individual order items to parcels.

## Admin API

All routes require `ADMIN` authorization:

- `GET /api/v1/admin/returns?status=REQUESTED&page=1&limit=20`
- `PATCH /api/v1/admin/returns/:returnId/review`
- `PATCH /api/v1/admin/returns/:returnId/received`
- `POST /api/v1/admin/returns/:returnId/refund`
- `GET /api/v1/admin/returns/refund-exceptions?status=REQUESTED&page=1&limit=20`
- `POST /api/v1/admin/returns/refund-exceptions/:refundId/confirm`

Review body:

```json
{ "decision": "APPROVE", "reviewNote": "Return approved" }
```

Receipt body:

```json
{ "note": "Returned goods received and inspected" }
```

Refund body:

```json
{ "providerRefundReference": "provider-ref-123" }
```

The refund endpoint does **not** initiate a provider refund. An authorized operator must first verify in the provider's own system that the refund has actually succeeded, then submit the provider refund reference. The same applies to exceptional late-payment refunds. The reference is an opaque provider transaction identifier, not bank/card credentials.

## Financial and inventory rules

- Customer refund amount is the sum of returned item snapshot unit prices multiplied by returned quantities. The current order schema has no item-level discount, tax, or shipping allocation; these are not included.
- Refund amount cannot exceed the remaining captured amount for the customer order.
- A seller settlement snapshot must exist and the seller's delivery proceeds must already have been credited before a return refund can debit the seller ledger. Historical orders without Phase 11 settlements require manual audited reconciliation.
- Seller debit reverses the net amount after the commission share. Cumulative commission rounding is calculated across prior return refunds for that seller order.
- If a seller has already withdrawn the proceeds, the ledger can become negative. This is intentional debt carry-forward, not a reason to fabricate a payout reversal. The current payout system has no bank transfer recall capability.
- Returned inventory is **not** automatically restocked. An operator must inspect returned goods and use the existing inventory adjustment workflow to restock only sellable units.
- A seller order can have only one open return request at a time. After it is rejected or refunded, a later request may be submitted for remaining quantities.
- Return item quantities are cumulative across all non-rejected requests, preventing over-return.

## Important limitations

- No payment or payout provider is connected. Refunds are manually confirmed after external verification; this phase does not move money.
- No carrier return-label, pickup, reverse-logistics, or inspection integration.
- No automatic restocking; damaged/unsellable goods require a separate inventory decision.
- No return request support for orders captured before Phase 11 settlement snapshots unless manually reconciled.
- The current seller ledger records seller net reversals, but there is no separate platform commission-revenue ledger.
- The expiry command must be scheduled by operations. If it is not run, unpaid orders continue to reserve stock.
- PostgreSQL integration/concurrency tests and provider certification remain required before real-money production use.

## Safety notes

- Back up the database before migration.
- Apply migrations with `docker compose exec api npx prisma migrate deploy`.
- Do not use `prisma migrate reset` or delete Docker volumes.
- Keep `.env` and `.env#` out of source archives.
