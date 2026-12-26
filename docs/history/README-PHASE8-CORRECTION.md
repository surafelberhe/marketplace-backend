# Phase 8 corrective patch

This patch corrects two payment-integrity defects in the Phase 8 payment foundation.

## Changes

- Reusing a customer idempotency key for a different order now returns `409 IDEMPOTENCY_KEY_REUSED`, including the unique-constraint race path.
- A verified `payment.succeeded` webhook is processed even if a `FAILED` or `CANCELLED` webhook arrived first. This handles out-of-order provider callbacks.
- If a distinct payment attempt succeeds after the order is already paid, the system creates a refund-review request rather than silently retaining a second capture.
- Added regression tests for the above cases.

## Apply

Extract this archive into the existing project root and overwrite the two matching files. No Prisma schema or migration changes are required. Do not reset the database.

## Verify

```powershell
npm test -- --runInBand tests/payment-service.test.js
npm test
```

The refund behavior creates an internal review request only; it does not issue a provider refund. Provider-specific refund execution and reconciliation remain future work.
