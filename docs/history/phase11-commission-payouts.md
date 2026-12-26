# Phase 11 — Commission and Seller Payout Foundation

## Included

- Currency-specific commission rules, configured by an administrator in basis points.
- Immutable seller settlement snapshots created atomically with successful payment capture.
- Seller net proceeds credited to an append-only seller ledger only after every parcel in that seller order is marked DELIVERED.
- Seller balance queries derived from ledger entries, not mutable balance columns.
- Payout requests reserve funds in the same transaction as the request.
- Idempotent payout requests; reusing a key with different payout details returns a conflict.
- Admin approval/rejection. Rejection releases the reservation.
- Database triggers reject UPDATE/DELETE against seller ledger entries and settlement snapshots.

## Commission policy

The commission base is the seller order subtotal. The current order schema has no shipping fee, tax, or discount allocation, so those are not included. Rates are configured per currency, in basis points (100 bps = 1%). The database permits only one active rule per currency. A new rule deactivates the previous rule; each settlement stores the rule ID and rate used so historical settlements do not change when rates are updated.

**Configure an active rule for every currency before accepting real payments.** A successful payment webhook that cannot find a rule for a seller-order currency fails its database transaction and returns an error so the provider can retry. This avoids silently crediting sellers without commission accounting. Configure rules before switching payment traffic to this build.

Orders captured before this migration are not backfilled: the historical commission rate cannot be inferred safely. They require an explicit, audited reconciliation process before their sellers can withdraw funds.

## Ledger semantics

All amounts are positive decimals; entry type defines direction:

- `SALE_CREDIT`, `PAYOUT_RELEASE`, `ADJUSTMENT_CREDIT`: increase available balance.
- `PAYOUT_HOLD`, `ADJUSTMENT_DEBIT`: decrease available balance.
- `PAYOUT_PAID`: reporting marker only; the funds were already deducted by the hold.

Available balance is calculated per currency. A seller's sale proceeds are not withdrawable until every parcel for the seller order is marked `DELIVERED`. Returned parcels do not release proceeds. A payout request writes a `PAYOUT_HOLD` before it can be reviewed. Rejection writes one `PAYOUT_RELEASE`. Approval leaves the hold in place.

## Payout provider limitation

No payout provider is configured or integrated in this phase. Return/refund settlement after delivery is also not automated; the platform must define and implement its return window and refund accounting before enabling automatic real-money payouts. `APPROVED` means administrative approval only. It does **not** mean funds were transferred. This patch intentionally exposes no endpoint to mark a payout successful or to fabricate provider references. Provider beneficiary onboarding, signed payout webhooks, transfer initiation, retries, and reconciliation remain required before real payouts.

`destinationRef` must be an opaque beneficiary token/reference supplied by a future provider integration. Never submit or store raw bank-card numbers, passwords, PINs, or online banking credentials.

## API

Seller routes (authenticated active seller):

- `GET /api/v1/seller/payouts/balance`
- `POST /api/v1/seller/payouts`
- `GET /api/v1/seller/payouts?page=1&limit=20`

Admin routes:

- `GET /api/v1/admin/commission-rules`
- `POST /api/v1/admin/commission-rules`
- `GET /api/v1/admin/payout-requests?status=REQUESTED&page=1&limit=20`
- `PATCH /api/v1/admin/payout-requests/:payoutId/review`

Commission rule body: `{ "currencyCode": "ETB", "rateBps": 1000 }`.

Payout request body: `{ "amount": "125.50", "currencyCode": "ETB", "idempotencyKey": "payout-key-001", "destinationRef": "provider-beneficiary-token" }`.

Payout review body: `{ "decision": "APPROVE", "reviewNote": "Reviewed and approved" }` or `REJECT`.

## Operational and security notes

- Migration is additive; it does not delete or rewrite existing order/payment data.
- Back up the database before applying any migration.
- The ledger table has a database trigger preventing row updates/deletes. Production DB permissions should also deny direct mutation.
- The application DB role should not own the ledger table or trigger function in hardened production deployments; table owners can bypass trigger protections.
- Commission configuration is a privileged financial action. Review and audit admin access.
- Automated tests are not a substitute for PostgreSQL concurrency/integration tests or a live payout provider certification.
