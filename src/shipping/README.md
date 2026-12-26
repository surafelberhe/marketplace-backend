# Carrier adapter contract

Register vetted adapters at application startup (for example from a deployment-owned registration module) using `registerCarrier(adapter)`.

An adapter must expose:
- `code`: stable lowercase identifier, 2-50 chars.
- `displayName`: safe public display name.
- `capabilities`: non-secret capability metadata.
- `createShipment({ shipmentId, idempotencyKey, sellerOrder, destination })` -> `{ providerShipmentId?, trackingNumber, trackingUrl?, estimatedDelivery?, status? }`.
- `reconcileShipment({ idempotencyKey, providerShipmentId })` (recommended) -> `{ outcome: 'FOUND', shipment: { providerShipmentId?, trackingNumber, trackingUrl?, estimatedDelivery? } }`, or `{ outcome: 'NOT_FOUND', definitive: true }` only when the provider authoritatively confirms no booking exists.
- `getTracking({ providerShipmentId, trackingNumber })` -> `{ status, description?, location?, occurredAt? }`.

`status` must be one of the marketplace ShipmentStatus values. Map provider-specific statuses inside the adapter; never pass raw provider status through to the domain service.

The adapter must:
- Use HTTPS and validate TLS.
- Keep credentials in deployment secrets, never in source, DB logs, or API responses.
- Pass the same idempotency key to the carrier on every retry.
- Set `error.definitive = true` only when the provider guarantees no booking was created (for example a documented validation rejection).
- Treat timeouts, connection resets, malformed responses, and 5xx responses as ambiguous unless provider documentation guarantees otherwise.
- Return only validated, normalized data. Do not return labels or raw provider payloads through public API responses.

No adapter is registered by default. Manual seller fulfillment remains available.

An `UNKNOWN` booking is never automatically retried. If `reconcileShipment` is unavailable, an operator must contact the carrier and resolve it manually. An inconclusive lookup remains `UNKNOWN`.
