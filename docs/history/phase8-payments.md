# Phase 8 — Payment and Transaction Management

## What this patch adds
- Provider-neutral payment attempts linked to customer orders.
- Mandatory `Idempotency-Key` on payment initiation; database uniqueness is scoped to customer.
- Provider adapter contract (`createCheckout`, `verifyWebhook`) and a registry. No provider is enabled by default.
- Raw-body webhook processing, signature-verification delegation, and duplicate event inbox keyed by provider + event ID.
- Server-side amount/currency matching against the persisted order amount.
- Atomic payment success transition: payment attempt -> SUCCEEDED, immutable capture ledger row, customer order -> PAID, seller orders -> PAID.
- Late success after customer cancellation creates a refund request for manual review instead of resurrecting a cancelled order.
- Refund request foundation and append-only payment transaction model.

## Important limitation
This patch deliberately does **not** integrate a payment provider. Until an adapter is reviewed and registered during application startup, `POST /api/v1/payments/orders/:orderId/payments` returns `503 PAYMENT_PROVIDER_UNAVAILABLE`. Do not fake a successful payment or expose a development-only paid endpoint. Provider eligibility, merchant onboarding, settlement currency, webhook signing, and production credentials must be confirmed before integration.

## Endpoints
- `POST /api/v1/payments/orders/:orderId/payments` — authenticated CUSTOMER; requires `Idempotency-Key` header.
- `GET /api/v1/payments/orders/:orderId/payments` — authenticated order owner only.
- `POST /api/v1/payments/webhooks/:providerCode` — public provider callback; signature is verified by the adapter.

## Provider adapter contract
Register exactly one reviewed adapter using `registerProvider(adapter)` in `src/payments/provider-registry.js` from application startup. It must expose:

```js
{
  code: 'provider-code',
  async createCheckout({ attemptId, orderNumber, amount, currencyCode, idempotencyKey }) {
    return { providerReference: 'provider-reference', checkoutUrl: 'https://...', expiresAt: new Date() };
  },
  async verifyWebhook(rawBody, headers) {
    // Verify signature over the exact raw bytes, reject stale/replayed signatures,
    // parse and normalize to { eventId, providerReference, type, amount, currencyCode }.
  }
}
```

Allowed normalized event types: `payment.succeeded`, `payment.failed`, `payment.cancelled`. `amount` must be a decimal string and `currencyCode` an uppercase ISO-style three-letter code. Never trust a browser redirect as payment confirmation.

## Apply patch
1. Extract ZIP into the project root and merge files. Keep existing files and `.env` untouched.
2. Run:

```powershell
docker compose exec api npx prisma format
docker compose exec api npx prisma validate
docker compose exec api npx prisma generate
docker compose exec api npx prisma migrate deploy
docker compose exec api npx prisma migrate status
npm test -- --runInBand tests/payment-validation.test.js tests/payment-service.test.js
npm test
```

3. Restart API after migration/client generation.

## Accounting and operational rules
- `PaymentTransaction` is an append-only financial ledger. Application code must only INSERT; deployment DB roles should deny UPDATE/DELETE on this table.
- Refund requests are workflow records, not completed refunds. A real refund requires provider support and a verified refund webhook before a REFUND ledger entry is written.
- Seller payouts, platform commission, taxes, fees, and settlement reconciliation are not implemented here.
- Provider webhooks must be retried on transient failures. Do not acknowledge a webhook before its database transaction commits.
- The order/payment race after customer cancellation is handled by recording capture and creating a refund request. It requires operator follow-up.
- Do not store raw webhook payloads or card data. The inbox stores only SHA-256 payload hashes and event identifiers.
