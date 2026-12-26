# Provider adapters and market readiness

## Payment providers

`src/payments/provider-registry.js` supports multiple named adapters and an explicit default. An adapter must implement:

- `code`: stable lower-case identifier
- `createCheckout({ attemptId, orderNumber, amount, currencyCode, idempotencyKey })`
- `verifyWebhook(rawBody, headers)`: verify the provider signature against the exact raw request bytes and return a normalized event
- optional `capabilities`: country, currency, and payment-method code lists

Do not parse or trust webhook payload fields before signature verification. The application still validates event ID, provider reference, amount, currency, and payment state transitions. Provider callbacks must be idempotent. Never mark an order paid from an unsigned callback.

No live provider adapter is registered by default. Select a provider only after confirming that it accepts an Ethiopian-registered marketplace, supports the required settlement model and currencies, and has an approved merchant arrangement. A demo adapter is not a production integration.

## Shipping carriers

`src/shipping/carrier-registry.js` defines the carrier contract: `createShipment()` and `getTracking()`. Existing manual seller fulfillment remains available when no carrier adapter is registered. A future carrier webhook must authenticate the sender and deduplicate event IDs before changing shipment state.

## Seller payout providers

`src/payouts/provider-registry.js` requires `createTransfer()` and `getTransferStatus()`. Transfer creation must be idempotent using the payout request ID as the provider idempotency key. A network timeout is ambiguous: do not release the seller's reserved ledger funds merely because the request timed out. Reconcile the provider status first. No live payout execution adapter is registered by default.

The seller ledger is an accounting record, not a customer wallet, escrow account, or proof that cash is held by the platform. Real seller transfers require provider eligibility, a lawful funds flow, reconciliation, and Ethiopian legal/regulatory review.

## Markets and currencies

`src/config/markets.js` centralizes currency minor-unit metadata and market configuration. Ethiopia (`ET`) with ETB is the only enabled market in this baseline. Other entries are disabled examples for planning and must not be enabled just because metadata exists.

The Prisma monetary columns have been widened additively to Decimal(18,4), and amount validation/formatting uses currency minor-unit metadata. Only ETB is enabled for transactions in this baseline. Other market entries remain disabled until payment, tax, shipping, settlement, legal readiness, and end-to-end sandbox tests are complete.

## Live integration acceptance checklist

For each provider and market, record:

- Legal entity and country eligibility confirmed by provider
- Merchant category and marketplace model accepted
- Settlement account and settlement currency confirmed
- Fees, FX, chargebacks, refunds, reserves, and payout timing documented
- Sandbox tests for success, failure, timeout, duplicate webhook, out-of-order webhook, refund, and reconciliation
- Signed webhook secret stored outside source control
- Production monitoring and manual reconciliation owner assigned


## Product image uploads

The current upload endpoint accepts JPEG, PNG, and WebP bytes up to 5 MB at `POST /api/v1/seller/products/:productId/images` (send the image bytes as the request body and optional `X-Image-Alt-Text`). It checks file signatures, generates an opaque filename, stores files outside the source tree, and associates metadata with a product owned by the authenticated active seller. `DELETE /api/v1/seller/products/:productId/images/:imageId` removes the metadata and managed local file.

This is a **local-development storage adapter**, not a production object-storage solution. Production defaults uploads off (`MEDIA_UPLOAD_ENABLED=false`). Before enabling production uploads, implement and test a private object-storage adapter with signed uploads, object-size/content-type enforcement, malware/content scanning, image decoding/re-encoding, lifecycle cleanup, and CDN access controls. Do not expose the local uploads directory as a production writable volume.
