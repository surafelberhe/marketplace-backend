# Phase 7 — Cart, Checkout and Orders

## Scope
This phase adds customer carts, transactional checkout, inventory reservation, customer order history/cancellation, and seller-scoped order visibility. It does not integrate a payment provider or mark orders paid.

## Endpoints (all under `/api/v1`)
- `GET /cart` — get or create the authenticated customer's cart
- `POST /cart/items/:productId` — add quantity `{ "quantity": 2 }`
- `PATCH /cart/items/:productId` — replace quantity `{ "quantity": 3 }`; quantity `0` removes the item
- `DELETE /cart/items/:productId` — remove item
- `POST /orders/checkout` — atomically create a customer order and seller suborders
- `GET /orders?page=1&limit=20` — customer's orders
- `GET /orders/:orderId` — customer's own order only
- `POST /orders/:orderId/cancel` — cancel an unpaid pending order and release reservations
- `GET /seller/orders?page=1&limit=20` — seller's own suborders only

## Invariants
- Product price and currency are loaded from PostgreSQL at checkout; client-supplied totals are not accepted.
- Checkout rejects inactive products, inactive categories, paused stores, inactive sellers, insufficient stock, and mixed-currency carts.
- A checkout with several sellers creates one customer order and one seller order per seller.
- Order items store product name, SKU, quantity, unit price, line total, and currency snapshots.
- Stock is reserved using inventory version compare-and-swap within a serializable transaction. A failed item rolls back all reservations and order rows.
- The cart is cleared only after successful order creation.
- Only the owning customer can read/cancel their customer order. Seller order queries are filtered by the authenticated seller profile.
- Cancellation is allowed only while pending payment; reservation release and state transition occur in one transaction.

## Deliberate limitations
- No payment provider, payment intent, webhook, or paid status transition exists in this phase. Do not manually change order statuses in SQL.
- No shipping addresses, tax, discounts, delivery fees, refunds, partial fulfilment, or seller fulfilment state machine yet.
- A cart is not a stock reservation. Stock is reserved only at checkout.
- The first version requires one currency across the entire checkout. This avoids silently adding incompatible currency amounts.
- Retry `CHECKOUT_CONFLICT` / `INVENTORY_CONFLICT` by refreshing the cart and asking the customer to retry; do not blindly retry non-idempotent checkout calls.

## Migration
`20261204200000_cart_orders`. Apply with `prisma migrate deploy`; never reset the database.
