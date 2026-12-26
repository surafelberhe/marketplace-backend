# Phase 9 — Shipping and Fulfillment

This patch adds customer address management, immutable shipping-address snapshots on pending orders, seller-scoped shipments, tracking events, and controlled shipment state transitions. Each seller order is fulfilled independently.

## Apply
Merge this ZIP into the project root. It contains the complete updated Prisma schema and a new migration. Do not reset the database. Run `docker compose exec api npx prisma format`, `validate`, `generate`, `migrate deploy`, then `migrate status`.

## API (under /api/v1)
- GET/POST `/addresses`
- PATCH/DELETE `/addresses/:addressId`
- POST `/orders/:orderId/shipping-address` body `{ "addressId": "uuid" }` (once only, while order is PENDING_PAYMENT)
- GET `/orders/:orderId/shipments` (customer owner only)
- GET `/seller/orders/:sellerOrderId/shipments`
- POST `/seller/orders/:sellerOrderId/shipments` body `{ "carrier": "Carrier", "trackingNumber": "TRACK-123", "trackingUrl": "https://...", "estimatedDelivery": "ISO-8601" }`
- PATCH `/seller/shipments/:shipmentId/status` body `{ "status": "PACKED", "description": "Packed", "location": "..." }`

## Rules
- A shipping address is copied into the customer order once; later edits to the saved address do not mutate the order snapshot.
- Seller shipments require a PAID seller order and an assigned shipping address.
- Seller ownership is checked on every seller shipment operation.
- Shipment status transitions are allow-listed; events are appended for each transition.
- Tracking is manual in this phase. No carrier API, live rate quote, label purchase, or carrier webhook integration is included.
- A seller order can have multiple tracking parcels. Item-level allocation to individual parcels is not implemented yet, so this is not full partial-fulfillment support.

## Important follow-up
The shipment event history is append-only by application convention, not protected by database permissions. Production deployment should restrict UPDATE/DELETE on `shipment_events`. Validate carrier tracking URLs against an allow-list before rendering them as clickable links in the frontend.
